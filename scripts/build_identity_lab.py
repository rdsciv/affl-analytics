#!/usr/bin/env python3
"""Build the data behind the Season, Rivalry, Players, Lab and Finder views of site/identity-wheel.

teams.json         every team-week since 2014: score, opponent, best possible lineup, points by spot
players.json       every AFFL roster week since 2018, and who each player is
playoffs.json      every winners bracket since 2014, round by round, and what is still to play
                   (playoff rounds ran two weeks in 2014-2016; both files keep the round and say so)
draft.json         every auction pick since 2018, its points, and what that price usually buys
nfl/<season>.json  every NFL quarterback, back, receiver and tight end, week by week (nflverse), with the
                   season counts behind the advanced stats
lineups.json       NFL counts from every start an AFFL team made since 2018, by season and position
athletes.json      size, combine drills, draft slot and college production of everyone in those files

usage: python3 scripts/build_identity_lab.py [--refresh]     (run build_identity_wheel.py too)
"""
import hashlib
import json
import math
import re
import sqlite3
import sys
from collections import Counter, defaultdict

import identity_nfl as nfl
from build_identity_wheel import FIRST, ROOT, SAME_OWNER, SITE, SKILL, UNIT, nfl_points

OUT = SITE / "identity-wheel"
SPOTS = ("QB", "RB", "WR", "TE", "FLEX", "DST", "K")
CLUB = {"WSH": "WAS", "OAK": "LV", "LAR": "LA", "FA": ""}      # ESPN names to nflverse names
TIER = {"NONE": 0, "WINNERS_BRACKET": 1}     # everything else is a consolation game

# The season files file a two-week playoff round (2014-2016) under one week number, as one doubled score,
# and leave the 2014-2017 brackets unlabelled. ESPN's own record has both: (season, week, team id) ->
# (bracket, first NFL week, points in each week).
EARLY = {(s, m, t): (tier, first, pts) for s, m, t, tier, first, pts in json.loads((ROOT / "scripts" / "identity_early_playoffs.json").read_text())["rows"]}


HOW = {"Drafted": 0, "Traded in": 1, "Waiver": 2, "FA": 2}    # latest way the team got him


def acquisitions(season, year):
    """(week, player, team) -> 0 drafted, 1 traded for, 2 picked up.

    The league database holds this week by week. A season it does not have yet is rebuilt from the
    draft, the trades and the weekly rosters; on 2018-2025 that agrees on 99.8% of starts. Waiver
    claims and free agents cannot be told apart that way, so both count as picked up.
    """
    db = sqlite3.connect(f"file:{ROOT / 'affl_datalab.db'}?mode=ro&immutable=1", uri=True)
    known = db.execute("select week, player_id, team_id, acquisition from fact_player_week_par where season=?", (season,)).fetchall()
    db.close()
    if known:
        return {(w, p, t): HOW[a] for w, p, t, a in known}
    drafted = {(p["tid"], p["pid"]) for p in year["draft"]["board"]}
    deals = defaultdict(list)
    for trade in year["trades"]:
        for side in trade["sides"]:
            for got in side["got"]:
                deals[(side["tid"], got["pid"])].append(trade["wk"])
    held, played = defaultdict(list), defaultdict(set)
    for week, games in year["weeks"].items():
        for side in (g[s] for g in games for s in ("home", "away") if g.get(s)):
            played[side["tid"]].add(int(week))
            for pid, _, _ in side["roster"]:
                held[(side["tid"], pid)].append(int(week))
    out = {}
    for (tid, pid), weeks in held.items():
        calendar, last, how = sorted(played[tid]), None, None
        for week in sorted(weeks):
            i = calendar.index(week)
            if any((last or 0) < wk <= week for wk in deals[(tid, pid)]):
                how = 1
            elif last is None:
                how = 0 if i == 0 and (tid, pid) in drafted else 2
            elif calendar[i - 1] != last:      # gone for a week, then back
                how = 2
            out[(week, pid, tid)] = how
            last = week
    return out


ROUNDS = {1: "Final", 2: "Semifinals", 3: "Quarterfinals"}
PULL = 0.8      # how far a gap in season scoring moves the odds, fitted on every game from Week 8 on since 2014


def brackets(league, years):
    """Replay each winners bracket from the seeds: a loss puts a team out, a week without a game is a bye."""
    out = {}
    for season, year in sorted(years.items()):
        info = league["seasons"][str(season)]
        owner = {t["id"]: SAME_OWNER.get(t["owner"], t["owner"]) for t in info["teams"]}
        seed = {owner[t["id"]]: t["playoffSeed"] for t in info["teams"]}
        size = info.get("playoffTeams") or 4
        alive = {o for o, n in seed.items() if n <= size}
        total = 2 if size <= 4 else 3
        half = lambda o: 0 if seed[o] in (1, 4, 5, 8) else 1      # side of the bracket; ESPN does not reseed
        rounds, third = [], None
        weeks = sorted(int(w) for w in year["weeks"] if int(w) > year["regWeeks"])
        for i, week in enumerate(weeks[:total]):
            games, out_now, before = [], set(), set(alive)
            for g in year["weeks"][str(week)]:
                if not (g.get("home") and g.get("away")):
                    continue
                a, b = sorted(((owner[g[s]["tid"]], g[s]["pts"]) for s in ("home", "away")), key=lambda x: seed[x[0]])
                if a[0] in before and b[0] in before:
                    assert a[1] != b[1], f"{season} week {week}: level playoff score"
                    won = a if a[1] > b[1] else b
                    out_now.add(b[0] if won is a else a[0])
                    games.append([a[0], a[1], b[0], b[1], won[0]])
                elif i == total - 1 and rounds and {a[0], b[0]} == {x for m in rounds[-1]["games"] for x in (m[0], m[2]) if x != m[4]}:
                    third = [a[0], a[1], b[0], b[1], a[0] if a[1] > b[1] else b[0]]
            alive -= out_now
            played = {x for m in games for x in (m[0], m[2])}
            early = [EARLY[season, week, g["home"]["tid"]] for g in year["weeks"][str(week)] if (season, week, g["home"]["tid"]) in EARLY]
            long = {"week": early[0][1], "weeks": len(early[0][2])} if early and len(early[0][2]) > 1 else {"week": week}
            rounds.append({**long, "name": ROUNDS[total - i], "games": sorted(games, key=lambda m: (half(m[0]), seed[m[0]])), "bye": sorted(before - played, key=seed.get)})
        entry = {"size": size, "seeds": sorted(([o, n, next(t["finalRank"] for t in info["teams"] if owner[t["id"]] == o)] for o, n in seed.items()), key=lambda r: r[1]), "rounds": rounds, "third": third}
        if len(alive) == 1:
            champ = next(iter(alive))
            assert info["champion"] is None or champ == next(r[0] for r in entry["seeds"] if r[2] == 1), f"{season}: champion does not match"
        else:
            scores = defaultdict(list)
            for games in year["weeks"].values():
                for g in games:
                    for s in ("home", "away"):
                        if g.get(s):
                            scores[owner[g[s]["tid"]]].append(g[s]["pts"])
            mean = {o: sum(v) / len(v) for o, v in scores.items()}
            every = [x for v in scores.values() for x in v]; mid = sum(every) / len(every)
            spread = (sum((x - mid) ** 2 for x in every) / len(every)) ** 0.5
            beat = lambda a, b: 1 / (1 + math.exp(-PULL * (mean[a] - mean[b]) / spread))
            sides = [sorted((o for o in alive if half(o) == h), key=seed.get) for h in (0, 1)]
            left = total - len(rounds)
            if left == 2 and all(len(x) == 2 for x in sides):
                entry["next"] = {"week": weeks[-1] + 1, "name": ROUNDS[2], "games": [[a, b, round(beat(a, b), 3)] for a, b in sides]}
                reach = {o: beat(o, next(x for x in side if x != o)) for side in sides for o in side}
                entry["title"] = [[o, round(reach[o] * sum(reach[x] * beat(o, x) for x in sides[1 - half(o)]), 3)] for o in sorted(alive, key=seed.get)]
            elif left == 1:
                a, b = sorted(alive, key=seed.get)
                entry["next"] = {"week": weeks[-1] + 1, "name": ROUNDS[1], "games": [[a, b, round(beat(a, b), 3)]]}
                entry["title"] = [[a, round(beat(a, b), 3)], [b, round(beat(b, a), 3)]]
        out[season] = entry
    return out


DEMAND = {"QB": 12, "RB": 36, "WR": 36, "TE": 12, "K": 12, "DST": 12}    # the league's own replacement ranks


def going_rate(picks):
    """position -> function of price giving the points a week above replacement that price has bought.

    A weighted average of every pick at the position since 2018, nearby prices counting most
    (a bell curve on the ratio between prices). Picks who finished below replacement count as zero.
    """
    by = defaultdict(list)
    for p in picks:
        by[p["pos"]].append((math.log(p["bid"]), p["above"] / p["weeks"]))

    def rate(pos, bid):
        near = [(math.exp(-((x - math.log(bid)) / 0.35) ** 2 / 2), y) for x, y in by[pos]]
        return sum(w * y for w, y in near) / sum(w for w, _ in near)
    return rate


def tidy(x, digits=1):
    x = round(x, digits)
    return int(x) if float(x).is_integer() else x


def best_lineup(entries):
    """Highest-scoring legal lineup, the site's Lineup IQ rule. entries: (points, pid, position)."""
    by = defaultdict(list)
    for e in sorted(entries, key=lambda e: -e[0]):
        by[e[2]].append(e)
    picked = [e for pos, n in UNIT.items() for e in by[pos][:n]]
    spare = [e for pos in ("RB", "WR", "TE") for e in by[pos][UNIT[pos]:UNIT[pos] + 1] if e[0] > 0]
    return picked + ([max(spare, key=lambda e: e[0])] if spare else [])


def write(name, data):
    path = OUT / name
    path.parent.mkdir(exist_ok=True)
    path.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"{path.relative_to(ROOT)}: {path.stat().st_size // 1024} KB")


def stamp():
    """Tag the page's scripts with a hash of its code and data, so a browser never mixes old and new files."""
    files = sorted(f for f in OUT.rglob("*") if f.suffix in (".js", ".json"))
    version = hashlib.sha1(b"".join(f.read_bytes() for f in files)).hexdigest()[:8]
    page = OUT / "index.html"
    page.write_text(re.sub(r"\.js\?v=\w+", f".js?v={version}", page.read_text()))


def main():
    if "--stamp" in sys.argv:       # after editing only the page's code
        return stamp()
    league = json.loads((SITE / "data.json").read_text())
    years = {int(y): json.loads((SITE / "years" / f"{y}.json").read_text()) for y in league["seasons"]}
    bios = nfl.bios()
    bio = {r["gsis_id"]: r for r in bios}
    pfr = {r["pfr_id"]: r["gsis_id"] for r in bios if r["pfr_id"]}
    gsis = {r["espn_id"]: r["gsis_id"] for r in bios if r["espn_id"]}
    for y in years.values():
        for r in (y.get("playerWeekNfl") or {}).get("rows", []):
            gsis[str(r["player_id"])] = r["gsis_id"]
    tracking = nfl.tracking()

    team_rows, doubles, roster_rows, players, order, tricks, picks, skilled, lineups = [], [], [], {}, {}, {}, [], {}, defaultdict(Counter)

    def index_of(key):
        return order.setdefault(key, len(order))

    for season, year in sorted(years.items()):
        owner = {t["id"]: SAME_OWNER.get(t["owner"], t["owner"]) for t in league["seasons"][str(season)]["teams"]}
        official = {t["id"]: t["wins"] for t in league["seasons"][str(season)]["teams"]}
        outright = Counter(a["tid"] for w, games in year["weeks"].items() if int(w) <= year["regWeeks"] for g in games
                           if g.get("home") and g.get("away") for a, b in ((g["home"], g["away"]), (g["away"], g["home"])) if a["pts"] > b["pts"])
        meta = year["pmeta"]
        usage = nfl.weekly(season, pfr) if season >= FIRST else {}
        how = acquisitions(season, year) if season >= FIRST else {}
        club = {}
        for (g, _), row in usage.items():
            club.setdefault(g, Counter())[row["team"]] += 1
        totals = defaultdict(lambda: defaultdict(float))
        scored = {}
        for week, games in sorted(year["weeks"].items(), key=lambda kv: int(kv[0])):
            week = int(week)
            for game in games:
                for mine, theirs in (("home", "away"), ("away", "home")):
                    side, foe = game.get(mine), game.get(theirs)
                    if not side:
                        continue
                    me, them = owner[side["tid"]], owner[foe["tid"]] if foe else None
                    result = None
                    if foe:
                        gap = side["pts"] - foe["pts"]
                        won = gap > 0 or (gap == 0 and official[side["tid"]] > outright[side["tid"]])
                        result = 1 if won else 0     # level scores: ESPN's tiebreak shows only in its season record
                    label, nfl_week, parts = EARLY.get((season, week, side["tid"]), (game["tier"], week, [side["pts"]]))
                    assert abs(sum(parts) - side["pts"]) < 0.06, f"{season} week {week}: the weeks of a round do not add up"
                    row = [season, nfl_week, TIER.get(label, 2), me, them, side["pts"], foe["pts"] if foe else None, result]
                    if len(parts) > 1:
                        doubles.append([season, nfl_week, me, *parts])
                    if side["roster"]:
                        pos_of = lambda pid: meta[str(pid)][1]
                        best = best_lineup([(pts, pid, pos_of(pid)) for pid, _, pts in side["roster"]])
                        ideal = {pid for _, pid, _ in best}
                        spots, starters = defaultdict(float), defaultdict(list)
                        for pid, slot, pts in side["roster"]:
                            slot = {"D/ST": "DST"}.get(slot, slot); pos = pos_of(pid); started = slot not in ("BN", "IR")
                            g = gsis.get(str(pid)); u = usage.get((g, week))
                            nfl_team = u["team"] if u else (club[g].most_common(1)[0][0] if g in club else meta[str(pid)][2])
                            nfl_team = CLUB.get(nfl_team, nfl_team)
                            who = index_of(str(pid))
                            players[who] = [str(pid), meta[str(pid)][0], pos, g if g in bio else ""]
                            if pos in SKILL:
                                scored[(g, week)] = pts
                            roster_rows.append([who, season, week, me, 1 if started else 2 if slot == "IR" else 0, tidy(pts, 2), int(pid in ideal), them, nfl_team, how.get((week, pid, side["tid"]), 2)])
                            if started and pos in SKILL and season >= FIRST:
                                line = lineups[(season, me, pos)]; line["starts"] += 1; line["pts"] += pts
                                if u:       # none on a bye
                                    line["games"] += u["snaps"] > 0 or u["tgt"] + u["car"] + u["att"] > 0
                                    line.update({k: u[k] for k in (*nfl.FIELDS, *nfl.MORE[pos])})
                            if started:
                                starters[slot if slot in UNIT else pos].append(pts)
                                if u and week <= year["regWeeks"]:
                                    for key in ("payd", "patd", "cmp", "att", "ruyd", "rutd", "car", "recyd", "rectd", "rec"):
                                        totals[me][key] += u[key]
                        for pos, pts in starters.items():
                            pts.sort(reverse=True)
                            spots[pos] += sum(pts[:UNIT[pos]]); spots["FLEX"] += sum(pts[UNIT[pos]:])
                        row += [tidy(sum(p for p, _, _ in best), 2), *(tidy(spots[s], 2) for s in SPOTS)]
                    team_rows.append(row)
        if season < FIRST:
            continue
        tricks[season] = {me: {k: tidy(v) for k, v in t.items()} for me, t in totals.items()}

        # auction: all his points in the weeks the AFFL played, whoever had him. Kickers and D/STs are
        # only scored while on an AFFL roster, so theirs are roster points.
        kept = defaultdict(float)
        whole, seen = defaultdict(float), {}
        for w, s, week, me, status, pts, _, _, _, got in roster_rows:
            if s == season:
                seen[(w, week)] = pts
                if status == 1 and got == 0:
                    kept[(players[w][0], me)] += pts
        for (w, week), pts in seen.items():
            whole[players[w][0]] += pts
        last = max(int(w) for w in year["weeks"])
        season_points = defaultdict(lambda: defaultdict(float))
        for (g, w), u in usage.items():
            if w <= last and u["pos"] in SKILL:
                season_points[u["pos"]][g] += scored[(g, w)] if (g, w) in scored else nfl_points(u["raw"], season) if u["raw"] else 0
        for who in players.values():
            if who[2] not in SKILL and who[0] in whole:
                season_points[who[2]][who[0]] = whole[who[0]]
        spare = {pos: sorted(v.values(), reverse=True)[DEMAND[pos] - 1] for pos, v in season_points.items()}
        for p in year["draft"]["board"]:
            g = gsis.get(str(p["pid"]))
            if p["pos"] in SKILL:
                pts = sum(scored[(g, w)] if (g, w) in scored else nfl_points(u["raw"], season) if u["raw"] else 0
                          for (k, w), u in usage.items() if k == g and w <= last)
            else:
                pts = whole[str(p["pid"])]
            picks.append({"season": season, "owner": owner[p["tid"]], "pid": str(p["pid"]), "name": meta.get(str(p["pid"]), [p["name"]])[0], "pos": p["pos"], "club": CLUB.get(p["nfl"], p["nfl"]) or "",
                          "order": p["overall"], "bid": p["bid"], "pts": pts, "above": max(0, pts - spare[p["pos"]]), "weeks": last, "kept": kept[(str(p["pid"]), owner[p["tid"]])]})

        # NFL file: anyone at a skill position who touched the ball, plus every rostered player
        rostered = {players[r[0]][3] for r in roster_rows if r[1] == season}
        listed = {v[3]: v[2] for v in players.values()}
        by_player = defaultdict(list)
        for (g, week), u in usage.items():
            by_player[g].append((week, u))
        rows, who = [], []
        for g, weeks in by_player.items():
            pos = listed.get(g) or weeks[0][1]["pos"]
            if pos not in SKILL or not (g in rostered or sum(u["tgt"] + u["car"] + u["att"] for _, u in weeks) >= 5):
                continue
            i = len(who)
            who.append([g, bio.get(g, {}).get("display_name") or weeks[0][1]["raw"]["player_display_name"], pos, Counter(u["team"] for _, u in weeks).most_common(1)[0][0], tracking.get((g, season), {})])
            more = {k: tidy(sum(u[k] for _, u in weeks)) for k in nfl.MORE[pos]}
            who[-1].append({k: v for k, v in more.items() if v})
            for week, u in sorted(weeks, key=lambda w: w[0]):
                pts = scored.get((g, week))
                if pts is None:
                    pts = nfl_points(u["raw"], season) if u["raw"] else 0
                vals = [i, week, u["opp"], tidy(pts, 1)] + [tidy(u.get(f, 0), 2) for f in nfl.FIELDS]
                rows.append(vals)
        skilled.update((w[0], w[2]) for w in who)
        write(f"nfl/{season}.json", {"fields": ["who", "week", "opp", "pts", *nfl.FIELDS], "players": who, "rows": rows})

    cols = {pos: ["season", "owner", "starts", "games", "pts", *nfl.FIELDS, *nfl.MORE[pos]] for pos in SKILL}
    write("lineups.json", {pos: {"cols": cols[pos], "rows": [[season, me, *(tidy(line[k], 2) for k in cols[pos][2:])] for (season, me, p), line in sorted(lineups.items()) if p == pos]} for pos in SKILL})

    college = json.loads((ROOT / "scripts" / "identity_college.json").read_text())      # built once a year by identity_college.py
    write("athletes.json", {g: [skilled[g], *row, *college.get(g, [None, None, None])] for g, row in sorted(nfl.athletes(skilled).items())})

    rate = going_rate(picks)
    top = {pos: max(p["bid"] for p in picks if p["pos"] == pos) for pos in {p["pos"] for p in picks}}
    write("draft.json", {"weeks": {p["season"]: p["weeks"] for p in picks},
                         "rate": {pos: [round(rate(pos, b), 3) for b in range(1, high + 1)] for pos, high in sorted(top.items())},
                         "rows": [[p["season"], p["owner"], p["pid"], p["name"], p["pos"], p["club"], p["order"], p["bid"], tidy(p["pts"]), tidy(p["above"]),
                                   tidy(rate(p["pos"], p["bid"]) * p["weeks"]), tidy(p["kept"])] for p in picks]})

    write("playoffs.json", brackets(league, years))

    cards = []
    for i in range(len(order)):
        pid, name, pos, g = players[i]
        b = bio.get(g, {})
        cards.append([pid, name, pos, g, (b.get("college_name") or "").split(";")[0].strip(), b.get("headshot") or "", b.get("pfr_id") or "", b.get("birth_date") or ""])
    write("players.json", {"players": cards, "rows": roster_rows})
    write("teams.json", {"regWeeks": {y: d["regWeeks"] for y, d in years.items()}, "spots": SPOTS, "rows": team_rows, "doubles": doubles, "stats": tricks,
                         "names": sorted({(t["owner"], league["members"][t["owner"]]) for s in league["seasons"].values() for t in s["teams"] if t["owner"] not in SAME_OWNER}),
                         "teams": [[int(y), SAME_OWNER.get(t["owner"], t["owner"]), t["name"], t["finalRank"]] for y, s in league["seasons"].items() for t in s["teams"]]})
    stamp()


if __name__ == "__main__":
    main()
