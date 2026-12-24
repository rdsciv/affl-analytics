#!/usr/bin/env python3
"""Build site/identity-wheel/identity.json: how each AFFL team scores and builds, by position.

Reads site/data.json and site/years/<season>.json (lineups, benches, draft, trades), plus
nflverse (scripts/identity_nfl.py) for weekly ranks and NFL usage. Seasons 2018 on, where weekly rosters exist.

usage: python3 scripts/build_identity_wheel.py [--refresh]
"""
import json, math
from collections import defaultdict
from pathlib import Path

import identity_nfl as nfl

ROOT = Path(__file__).resolve().parent.parent
SITE = ROOT / "site"
OUT = SITE / "identity-wheel" / "identity.json"
FIRST = 2018
BOOM = {"QB": 25, "RB": 20, "WR": 15, "TE": 10, "DST": 12, "K": 12}   # this many points or more
BUST = {"QB": 12, "RB": 5, "WR": 5, "TE": 3, "DST": 3, "K": 5}        # fewer than this
UNIT = {"QB": 1, "RB": 2, "WR": 2, "TE": 1, "DST": 1, "K": 1}         # starting spots before the flex
SKILL = ("QB", "RB", "WR", "TE")
BENCH = ("BN", "IR")
SAME_OWNER = {"m01": "m07", "m03": "m08", "m20": "m10"}               # canonical owners, see START-HERE.md


def nfl_points(row, season):
    """AFFL scoring (no points per catch). Yardage paid in whole steps in 2018, by the yard since."""
    n = lambda *keys: sum(float(row[k] or 0) for k in keys)
    yards = lambda key, step: math.floor(n(key) / step) if season == 2018 else n(key) / step
    return (yards("passing_yards", 25) + 4 * n("passing_tds") - 2 * n("passing_interceptions")
            + yards("rushing_yards", 10) + yards("receiving_yards", 10)
            + 6 * n("rushing_tds", "receiving_tds", "special_teams_tds", "fumble_recovery_tds")
            + 2 * n("passing_2pt_conversions", "rushing_2pt_conversions", "receiving_2pt_conversions")
            - 2 * n("fumbles_lost_total"))


def usage_rates(pos, g, pts, season):
    """What share of his NFL team's work a starter got that week, as (metric, hits, chances)."""
    if pos == "QB":
        yards = math.floor(g["ruyd"] / 10) if season == 2018 else g["ruyd"] / 10
        return (("comp", g["cmp"], g["att"]), ("success", g["dbs"], g["db"]), ("legs", yards + 6 * g["rutd"], pts if pts > 0 else 0),
                ("redzone", g["rzq"] + g["rzc"], g["trzq"] + g["trzc"]))
    if pos == "RB":
        return (("snaps", g["snaps"], g["tsnaps"]), ("carries", g["car"], g["tcar"]), ("targets", g["tgt"], g["ttgt"]),
                ("redzone", g["rzt"] + g["rzc"], g["trzt"] + g["trzc"]))
    return (("snaps", g["snaps"], g["tsnaps"]), ("targets", g["tgt"], g["ttgt"]), ("air", g["air"], g["tair"]), ("redzone", g["rzt"], g["trzt"]))


def main():
    league = json.loads((SITE / "data.json").read_text())
    seasons = sorted(int(y) for y in league["seasons"] if int(y) >= FIRST)
    years = {y: json.loads((SITE / "years" / f"{y}.json").read_text()) for y in seasons}
    people_nfl = nfl.bios()
    gsis = {r["espn_id"]: r["gsis_id"] for r in people_nfl if r["espn_id"]}
    pfr = {r["pfr_id"]: r["gsis_id"] for r in people_nfl if r["pfr_id"]}
    for year in years.values():
        for r in year["playerWeekNfl"]["rows"]:
            gsis[str(r["player_id"])] = r["gsis_id"]

    totals = defaultdict(lambda: [0.0, 0.0])    # (owner, season, metric) -> [hits, chances]
    people = defaultdict(lambda: [0.0, 0.0])    # (owner, season, metric, player) -> [hits, chances]
    names, teams, lineups, throughs, checked, off = {}, [], defaultdict(set), {}, 0, 0

    for season, year in years.items():
        owner = {t["id"]: SAME_OWNER.get(t["owner"], t["owner"]) for t in league["seasons"][str(season)]["teams"]}
        meta = year["pmeta"]
        pos_of = lambda pid: meta[str(pid)][1]
        drafted = {(p["tid"], p["pid"]) for p in year["draft"]["board"]}
        traded = {(s["tid"], g["pid"]) for t in year["trades"] for s in t["sides"] for g in s["got"]}
        throughs[season] = max(map(int, year["weeks"]))

        def add(tid, metric, hits, chances, pid=None):
            key = (owner[tid], season, metric)
            totals[key][0] += hits; totals[key][1] += chances
            if pid is not None:
                person(tid, metric, hits, chances, pid)

        def person(tid, metric, hits, chances, pid):
            row = people[(owner[tid], season, metric, pid)]
            row[0] += hits; row[1] += chances
            names[pid] = [meta[str(pid)][0], pos_of(pid), str(pid)]

        # every NFL player's points by week and position; players on AFFL rosters use ESPN's own score
        week_scores = defaultdict(dict)
        usage = nfl.weekly(season, pfr)
        for (player, week), g in usage.items():
            if g["raw"] and g["pos"] in SKILL:
                week_scores[week][player] = (g["pos"], nfl_points(g["raw"], season))

        for week, games in year["weeks"].items():
            week = int(week)
            sides = [g[s] for g in games for s in ("home", "away") if g.get(s)]
            scores = week_scores[week]
            for side in sides:
                for pid, slot, pts in side["roster"]:
                    pos, key = pos_of(pid), gsis.get(str(pid))
                    if pos in SKILL and key:
                        if key in scores and slot not in BENCH and season > 2018:
                            checked += 1; off += abs(scores[key][1] - pts) > 0.15
                        if key in scores or pts:
                            scores[key] = (pos, pts)
            cut = {p: sorted((s for q, s in scores.values() if q == p), reverse=True)[11] for p in SKILL}

            units = {}
            for side in sides:
                tid = side["tid"]; lineups[(owner[tid], season)].add(week)
                starters = defaultdict(list); bench = defaultdict(list)
                for pid, slot, pts in side["roster"]:
                    slot = {"D/ST": "DST"}.get(slot, slot)
                    if slot == "BN":
                        bench[pos_of(pid)].append((pts, pid))
                    elif slot != "IR":
                        starters[slot if slot in UNIT else pos_of(pid)].append((pts, pid))
                total = sum(p for rows in starters.values() for p, _ in rows)
                unit = {}
                for pos, spots in UNIT.items():
                    rows = sorted(starters[pos], reverse=True)
                    unit[pos] = rows[:spots]
                    if rows[spots:]:
                        unit["FLEX"] = rows[spots:]
                    for pts, pid in rows:
                        add(tid, f"ppg_{pos}", pts, 1)
                        add(tid, f"boom_{pos}", pts >= BOOM[pos], 1, pid)
                        add(tid, f"bust_{pos}", pts < BUST[pos], 1, pid)
                        if pos in SKILL:
                            add(tid, f"top_{pos}", pts >= cut[pos] and pts > 0, 1, pid)
                            add(tid, f"drafted_{pos}", (tid, pid) in drafted, 1, pid)
                        else:
                            add(tid, f"stream_{pos}", (tid, pid) not in drafted and (tid, pid) not in traded, 1, pid)
                    if pos in SKILL:
                        for pts, pid in rows:
                            g = usage.get((gsis.get(str(pid)), week))
                            if g:
                                for metric, hits, chances in usage_rates(pos, g, pts, season):
                                    if chances > 0:
                                        add(tid, f"{metric}_{pos}", hits, chances, pid)
                        add(tid, f"share_{pos}", sum(p for p, _ in rows), total)
                        for pts, pid in rows:
                            person(tid, f"share_{pos}", pts, 1, pid)
                        # start or sit: the same number of starters, picked with hindsight
                        best = sorted(rows + bench[pos], reverse=True)[:len(rows)]
                        add(tid, f"calls_{pos}", sum(p for p, _ in rows), sum(p for p, _ in best))
                        missed = [b for b in best if b not in rows]
                        sat = sorted(r for r in rows if r not in best)
                        for (pts, pid), (low, _) in zip(missed, sat):
                            if pts > low:
                                person(tid, f"calls_{pos}", pts - low, 1, pid)
                for pts, pid in unit.get("FLEX", []):
                    pos = pos_of(pid)
                    add(tid, "ppg_FLEX", pts, 1)
                    add(tid, "rbflex_FLEX", pos == "RB", 1, pid)
                    add(tid, "wrflex_FLEX", pos == "WR", 1, pid)
                    add(tid, "ten_FLEX", pts >= 10, 1, pid)
                units[tid] = unit

            for game in games:
                if not (game.get("home") and game.get("away")):
                    continue
                home, away = game["home"], game["away"]
                for pos in (*UNIT, "FLEX"):
                    mine, theirs = (units[s["tid"]].get(pos, []) for s in (home, away))
                    a, b = (round(sum(p for p, _ in rows), 2) for rows in (mine, theirs))
                    for side, rows, won in ((home, mine, a > b), (away, theirs, b > a)):
                        add(side["tid"], f"edge_{pos}", won, 1)
                        for _, pid in rows:
                            person(side["tid"], f"edge_{pos}", won, 1, pid)
                    if a != b and home["pts"] != away["pts"]:
                        winner, loser = (home, away) if a > b else (away, home)
                        add(winner["tid"], f"decides_{pos}", winner["pts"] > loser["pts"], 1)

        spent = defaultdict(float)
        for pick in year["draft"]["board"]:
            spent[pick["tid"]] += pick["bid"]
        for tid in owner:
            for pos in SKILL:
                add(tid, f"spend_{pos}", 0, spent[tid])
        for pick in year["draft"]["board"]:
            pos = pos_of(pick["pid"]) if str(pick["pid"]) in meta else pick["pos"]
            if pos in SKILL:
                meta.setdefault(str(pick["pid"]), [pick["name"], pos])
                totals[(owner[pick["tid"]], season, f"spend_{pos}")][0] += pick["bid"]
                person(pick["tid"], f"spend_{pos}", pick["bid"], 1, pick["pid"])

        for t in league["seasons"][str(season)]["teams"]:
            teams.append([season, owner[t["id"]], league["members"][t["owner"]], t["name"], t["wins"], t["losses"], t["ties"]])

    tidy = lambda x: int(x) if float(x).is_integer() else round(x, 1)
    index = {pid: i for i, pid in enumerate(names)}
    out = {
        "through": throughs, "boom": BOOM, "bust": BUST,
        "teams": sorted(teams, key=lambda r: (r[0], r[3])),
        "rates": [[o, s, m, tidy(h), tidy(n)] for (o, s, m), (h, n) in sorted(totals.items()) if n],
        "names": list(names.values()),
        "people": [[o, s, m, index[p], tidy(h), tidy(n)] for (o, s, m, p), (h, n) in people.items() if round(h, 1) > 0],
    }
    OUT.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"{OUT.relative_to(ROOT)}: {OUT.stat().st_size // 1024} KB, {len(out['rates'])} rates, {len(out['people'])} player rows")
    print(f"score check against ESPN, {FIRST + 1} on: {checked - off} of {checked} starts match")


if __name__ == "__main__":
    main()
