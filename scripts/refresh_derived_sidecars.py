"""Incrementally publish current-year sidecars without rebuilding historical facts."""
import argparse
import copy
import json
import shutil
import sqlite3
import tempfile
from pathlib import Path
from sidecar_years import latest_year

ROOT = Path(__file__).resolve().parents[1]
FILES = ("history.json", "history-franchises.json", "history-ledger.json",
         "affl_career_starts.json", "career_affl_starters.json",
         "pos_by_week.json", "player_index.json")
HONORS = ("champion", "runnerUp", "third", "sacko", "pointTitle")
SLOTS = ("QB", "RB", "WR", "TE", "FLEX", "K", "DST")
CAREER = ("ownerName", "currentName", "seasons", "wins", "losses", "ties",
          "pf", "pa", "winPct", "active")
AWARD_DEFAULTS = {"titles": 0, "runnerUps": 0, "playoffs": 0,
                  "bestFinish": None, "lastSacko": None, "championships": 0,
                  "seconds": 0, "thirds": 0, "pointTitles": 0,
                  "sackos": 0, "combinedTitles": 0, "finishes": {}}


def load(path):
    return json.loads(path.read_text())


def sync_franchises(existing, data, season, year):
    teams = {t["owner"]: t for t in season["teams"]}
    by_owner = {f["owner"]: f for f in existing}
    for source in data["franchises"]:
        owner = source["owner"]
        target = by_owner.get(owner)
        if target is None:
            target = {"owner": owner, **copy.deepcopy(AWARD_DEFAULTS)}
            existing.append(target)
            by_owner[owner] = target
        for key in CAREER:
            if key in source:
                target[key] = copy.deepcopy(source[key])
        target["years"] = sorted(set(target.get("years", [])) | set(source.get("years", [])))
        target["status"] = "current" if source.get("active") else "historic"
        current_pf = source.get("pfBySeason", {}).get(str(year))
        if current_pf is not None:
            target.setdefault("pfBySeason", {})[str(year)] = current_pf
        if owner in teams:
            target["logo"] = teams[owner].get("logo") or target.get("logo", "")
    return existing


def regular_season_point_title(data, season, completed):
    reg_weeks = [int(week) for week in season.get("regWeeks", [])]
    if not reg_weeks or max(reg_weeks) > completed:
        return None
    teams = [team for team in season["teams"] if team.get("pf") is not None]
    if not teams:
        return None
    top_pf = max(float(team["pf"]) for team in teams)
    leaders = [team for team in teams if round(float(team["pf"]), 2) == round(top_pf, 2)]
    if len(leaders) != 1:
        raise ValueError("The regular-season point title is tied; history data expects one winner")
    team = leaders[0]
    owner = team["owner"]
    franchise = next((f for f in data["franchises"] if f["owner"] == owner), {})
    wins, losses, ties = (int(team.get(key) or 0) for key in ("wins", "losses", "ties"))
    record = f"{wins}-{losses}" + (f"-{ties}" if ties else "")
    return {
        "kind": "pointTitle",
        "teamId": team["id"],
        "owner": owner,
        "seasonName": team.get("name") or "",
        "currentName": franchise.get("currentName") or team.get("name") or "",
        "ownerName": data.get("members", {}).get(owner) or franchise.get("ownerName") or "",
        "record": record,
        "pf": round(top_pf, 2),
        "finalRank": team.get("finalRank"),
        "logo": team.get("logo") or "",
    }


def update_point_title_counts(document, old_owner, new_owner):
    if old_owner == new_owner:
        return
    franchises = {f["owner"]: f for f in document["franchises"]}
    for owner, delta in ((old_owner, -1), (new_owner, 1)):
        if owner is None:
            continue
        franchise = franchises[owner]
        for key in ("pointTitles", "combinedTitles"):
            franchise[key] = max(0, int(franchise.get(key) or 0) + delta)


def update_playoff_counts(document, old_field, new_field):
    old_owners = {team["owner"] for team in old_field}
    new_owners = {team["owner"] for team in new_field}
    franchises = {f["owner"]: f for f in document["franchises"]}
    for owner in old_owners ^ new_owners:
        franchise = franchises[owner]
        delta = 1 if owner in new_owners else -1
        franchise["playoffs"] = max(0, int(franchise.get("playoffs") or 0) + delta)


def regular_season_postseason(data, season, completed, league):
    reg_weeks = [int(week) for week in season.get('regWeeks', [])]
    if not reg_weeks or max(reg_weeks) > completed:
        return [], []
    if not league:
        raise ValueError('Missing ESPN league settings for completed regular season')
    schedule = ((league.get('settings') or {}).get('scheduleSettings') or {})
    divisions = schedule.get('divisions') or []
    playoff_count = int(schedule.get('playoffTeamCount') or season.get('playoffTeams') or 0)
    if not divisions or not playoff_count:
        raise ValueError('Missing ESPN division or playoff settings')
    division_names = {int(item['id']): item['name'] for item in divisions}
    raw_teams = {int(team['id']): team for team in league.get('teams', [])}
    playoff_field = []
    for team in season['teams']:
        seed = team.get('playoffSeed')
        if seed is None or int(seed) > playoff_count:
            continue
        raw = raw_teams.get(int(team['id']))
        if raw is None or raw.get('divisionId') is None:
            raise ValueError('Missing ESPN division for team {}'.format(team['id']))
        division_id = int(raw['divisionId'])
        if division_id not in division_names:
            raise ValueError(f'Unknown ESPN division id: {division_id}')
        wins, losses, ties = (int(team.get(key) or 0) for key in ('wins', 'losses', 'ties'))
        record = '{}-{}'.format(wins, losses) + ('-{}'.format(ties) if ties else '')
        owner = team['owner']
        playoff_field.append({
            'seed': int(seed), 'teamId': team['id'], 'owner': owner,
            'teamName': team.get('name') or '',
            'ownerName': data.get('members', {}).get(owner) or '',
            'record': record, 'pf': round(float(team.get('pf') or 0), 2),
            'divisionId': division_id, 'divisionName': division_names[division_id],
            'logo': team.get('logo') or '', 'bye': int(seed) <= 2,
        })
    playoff_field.sort(key=lambda team: team['seed'])
    if len(playoff_field) != playoff_count:
        raise ValueError('ESPN playoff seed count does not match playoff settings')
    division_titles = [{key: team[key] for key in
        ('divisionId', 'divisionName', 'teamId', 'owner', 'teamName', 'ownerName', 'record', 'pf', 'seed', 'logo')}
        for team in playoff_field if team['seed'] <= len(divisions)]
    division_titles.sort(key=lambda team: team['divisionId'])
    if len(division_titles) != len(divisions) or len({team['divisionId'] for team in division_titles}) != len(divisions):
        raise ValueError('ESPN top seeds do not identify one winner per division')
    return playoff_field, division_titles

def update_player(record, year, old, current):
    record["starts"] = record.get("starts", 0) - old.get("starts", 0) + current.get("starts", 0)
    record["stPts"] = round(record.get("stPts", 0) - old.get("stPts", 0) + current.get("stPts", 0), 2)
    if current:
        record.setdefault("bySeason", {})[str(year)] = current
    elif "bySeason" in record:
        record["bySeason"].pop(str(year), None)


def build(root, year, con):
    site = Path(root) / "site"
    data = load(site / "data.json")
    season = data["seasons"][str(year)]
    completed = season.get("completedThroughWeek", 0)
    if season.get("status") != "in_progress" or not completed:
        raise ValueError("Requires a verified in-progress season with completed weeks")
    if season.get("champion") is not None or any(t.get("finalRank") is not None for t in season["teams"]):
        raise ValueError("In-progress season contains final honors")
    league_path = Path(root) / 'data' / f'league_{year}.json'
    league = load(league_path) if league_path.exists() else None
    playoff_field, division_titles = regular_season_postseason(data, season, completed, league)
    output = {name: load(site / name) for name in FILES}
    before = copy.deepcopy(output)
    roster = con.execute(
        "SELECT week,team_id,player_id,slot,points,started FROM fact_roster_week "
        "WHERE season=? AND week<=? ORDER BY week,team_id,player_id", (year, completed)).fetchall()
    starts, slot_totals = {}, {}
    team_week_points = {}
    for week, tid, pid, slot, points, started in roster:
        if not started:
            continue
        if points is None:
            raise ValueError(f"Missing starter points: {year}/{week}/{pid}")
        layer = "DST" if slot in ("D/ST", "D-ST", "DST") else slot
        if layer not in SLOTS:
            raise ValueError(f"Unknown starter slot: {slot}")
        rec = starts.setdefault(str(pid), {"starts": 0, "stPts": 0.0})
        rec["starts"] += 1
        rec["stPts"] += points
        slots = slot_totals.setdefault((tid, week), dict.fromkeys(SLOTS, 0.0))
        slots[layer] += points
        team_week_points[(tid, week)] = team_week_points.get((tid, week), 0) + points
    matchups = con.execute(
        "SELECT team_id,week,points FROM fact_matchup WHERE season=? AND week<=?",
        (year, completed)).fetchall()
    if not starts or not matchups or len(matchups) != len(team_week_points):
        raise ValueError("Incomplete current-season starter/matchup coverage")
    for tid, week, points in matchups:
        if (tid, week) not in team_week_points or abs(team_week_points[(tid, week)] - points) > .11:
            raise ValueError(f"Starter-score mismatch: {year}/{week}/{tid}")
    for rec in starts.values():
        rec["stPts"] = round(rec["stPts"], 2)

    competitive = {f["owner"] for f in data["franchises"] if f.get("seasons", 0) > 0}
    for name in ("history.json", "history-franchises.json"):
        document = output[name]
        sync_franchises(document["franchises"], data, season, year)
        document.setdefault("members", {}).update(data.get("members", {}))
        document["newFranchises"] = [f for f in document.get("newFranchises", [])
            if f.get("owner") not in competitive
            and not (f.get("id") == "new-gabagooners" and "m22" in competitive)]
    history = output["history.json"]
    entry = next((copy.deepcopy(y) for y in history["years"] if y["year"] == year), {})
    old_point_owner = (entry.get("pointTitle") or {}).get("owner")
    old_playoff_field = entry.get("playoffField") or []
    point_title = regular_season_point_title(data, season, completed)
    new_point_owner = (point_title or {}).get("owner")
    entry.update({"year": year, "status": "in_progress", "completedThroughWeek": completed,
                  "teamCount": len(season["teams"]), "totalPts": season.get("totalPts"),
                  **{honor: None for honor in HONORS if honor != "pointTitle"},
                  "pointTitle": point_title, "playoffField": playoff_field,
                  "divisionTitles": division_titles})
    for name in ("history.json", "history-franchises.json"):
        update_point_title_counts(output[name], old_point_owner, new_point_owner)
        update_playoff_counts(output[name], old_playoff_field, playoff_field)
    history["years"] = [y for y in history["years"] if y["year"] != year] + [entry]
    history["years"].sort(key=lambda y: y["year"])
    history["lastYear"] = max(y["year"] for y in history["years"])
    for name in ("history.json", "history-ledger.json"):
        output[name]["h2h"] = copy.deepcopy(data["h2h"])

    full = output["affl_career_starts.json"]
    lean = output["career_affl_starters.json"]
    if "note" in lean:
        lean["note"] = lean["note"].replace("(no bySeason)", "(current-year bySeason only)")
    old_full = before["affl_career_starts.json"]["players"]
    pids = set(starts) | {pid for pid, p in old_full.items() if str(year) in p.get("bySeason", {})}
    for pid in sorted(pids):
        old = old_full.get(pid, {}).get("bySeason", {}).get(str(year), {})
        current = starts.get(pid, {})
        update_player(full["players"].setdefault(pid, {}), year, old, current)
        lean_record = lean["players"].setdefault(pid, {})
        lean_old = lean_record.get("bySeason", {}).get(str(year), old)
        update_player(lean_record, year, lean_old, current)
    full["seasons"] = sorted(set(full.get("seasons", [])) | {year})

    teams = {}
    for tid, week in sorted(slot_totals):
        team = teams.setdefault(str(tid), {"weeks": [], "slots": {s: [] for s in SLOTS}})
        team["weeks"].append(week)
        for slot in SLOTS:
            team["slots"][slot].append(round(slot_totals[(tid, week)][slot], 2))
    output["pos_by_week.json"][str(year)] = {
        "slots": list(SLOTS), "grain": "started points by lineup slot; current completed roster weeks only",
        "teams": teams}
    metadata = {str(pid): (name, pos) for pid, name, pos in con.execute(
        "SELECT player_id,name,position FROM dim_player")}
    for pid in sorted({str(row[2]) for row in roster}):
        record = output["player_index.json"].setdefault(pid, {})
        record["years"] = sorted(set(record.get("years", [])) | {year})
        name, pos = metadata[pid]
        if name:
            record["name"] = name
        if pos:
            record["pos"] = pos
    verify_history(before, output, year)
    return output


def verify_history(before, after, year):
    key = str(year)
    for name in ("history.json", "history-franchises.json", "history-ledger.json"):
        for field in ("records", "timeline"):
            if before[name].get(field) != after[name].get(field):
                raise ValueError(f"Historical {field} changed in {name}")
        old_franchises = before[name].get("franchises", [])
        new_franchises = {f["owner"]: f for f in after[name].get("franchises", [])}
        old_entry = next((y for y in before["history.json"]["years"] if y["year"] == year), {})
        new_entry = next((y for y in after["history.json"]["years"] if y["year"] == year), {})
        old_point_owner = (old_entry.get("pointTitle") or {}).get("owner")
        new_point_owner = (new_entry.get("pointTitle") or {}).get("owner")
        old_playoff_owners = {t["owner"] for t in old_entry.get("playoffField") or []}
        new_playoff_owners = {t["owner"] for t in new_entry.get("playoffField") or []}
        for old in old_franchises:
            fresh = new_franchises[old["owner"]]
            for field in AWARD_DEFAULTS:
                expected = old.get(field)
                if field == "playoffs":
                    delta = int(old["owner"] in new_playoff_owners) - int(old["owner"] in old_playoff_owners)
                    if delta:
                        expected = int(expected or 0) + delta
                if field in ("pointTitles", "combinedTitles"):
                    delta = int(new_point_owner == old["owner"]) - int(old_point_owner == old["owner"])
                    if delta:
                        expected = int(expected or 0) + delta
                if expected != fresh.get(field):
                    raise ValueError(f"Completed honor changed: {field}/{old['owner']}")
            if {k: v for k, v in fresh.get("pfBySeason", {}).items() if k != key} != {
                    k: v for k, v in old.get("pfBySeason", {}).items() if k != key}:
                raise ValueError("Historical franchise PF changed")
    old_years = [y for y in before["history.json"]["years"] if y["year"] != year]
    if old_years != [y for y in after["history.json"]["years"] if y["year"] != year]:
        raise ValueError("Completed year entries changed")
    for name in ("affl_career_starts.json", "career_affl_starters.json"):
        for pid, old in before[name]["players"].items():
            fresh = after[name]["players"][pid]
            for field, value in old.items():
                if field in ("starts", "stPts"):
                    continue
                if field == "bySeason":
                    value = {k: v for k, v in value.items() if k != key}
                    new = {k: v for k, v in fresh.get(field, {}).items() if k != key}
                else:
                    new = fresh.get(field)
                if value != new:
                    raise ValueError(f"Historical career leaf changed: {name}/{pid}/{field}")
    if {k: v for k, v in before["pos_by_week.json"].items() if k != key} != {
            k: v for k, v in after["pos_by_week.json"].items() if k != key}:
        raise ValueError("Historical slot series changed")
    for pid, old in before["player_index.json"].items():
        fresh = after["player_index.json"][pid]
        if not set(old.get("years", [])).issubset(fresh.get("years", [])):
            raise ValueError("Historical player years removed")
        for field, value in old.items():
            if field not in ("years", "name", "pos") and fresh.get(field) != value:
                raise ValueError(f"Player index extra changed: {pid}/{field}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("year", type=int, nargs="?", default=latest_year(ROOT / "site"))
    args = parser.parse_args()
    site = ROOT / "site"
    sources = {site / name: (site / name).read_bytes() for name in (*FILES, "data.json")}
    with sqlite3.connect(f"file:{ROOT / 'affl.db'}?mode=ro", uri=True) as con:
        con.execute("BEGIN")
        output = build(ROOT, args.year, con)
    with tempfile.TemporaryDirectory(prefix="affl-derived-stage-") as directory:
        stage = Path(directory)
        for name, value in output.items():
            (stage / name).write_text(json.dumps(value, ensure_ascii=False, separators=(",", ":")) + "\n")
        for path, content in sources.items():
            if path.read_bytes() != content:
                raise RuntimeError(f"Source changed during refresh: {path}; retry")
        backup = Path(tempfile.mkdtemp(prefix=f"affl-derived-before-{args.year}-"))
        for name in FILES:
            shutil.copy2(site / name, backup / name)
        for name in FILES:
            shutil.copyfile(stage / name, site / name)
    print(json.dumps({"year": args.year, "files": list(output), "backup": str(backup),
                      "historicalLeavesPreserved": True,
                      "careerPlayers": len(output["affl_career_starts.json"]["players"]),
                      "slotTeams": len(output["pos_by_week.json"][str(args.year)]["teams"])}))


if __name__ == "__main__":
    main()
