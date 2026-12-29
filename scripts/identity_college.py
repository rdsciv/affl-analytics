#!/usr/bin/env python3
"""College dominator and breakout age for the identity wheel's player profiles.

Writes scripts/identity_college.json: gsis -> [dominator %, season, breakout age or null].
Both follow PlayerProfiler's published definitions, counted here from cfbfastR's open play data:
  dominator     his share of team yards and touchdowns, averaged: receiving for receivers and tight
                ends, all rushing and receiving for backs. Best season, over the games he played.
  breakout age  his age on September 1 of the first season that share reached 20% (backs and tight
                ends 15%).
The play data misses the odd game or play. Shares hold up because the team misses them too.
College seasons do not change, so run this once a year, after the draft. It downloads about 850 MB.

usage: python3 scripts/identity_college.py
"""
import json
import re
import unicodedata
import urllib.request
from collections import Counter, defaultdict
from datetime import date
from pathlib import Path

import identity_nfl as nfl

URL = "https://raw.githubusercontent.com/sportsdataverse/cfbfastR-data/main"
CACHE = nfl.CACHE / "college"
FIRST = 2009
FLOOR = {"WR": 20, "RB": 15, "TE": 15}
ALIAS = {"southerncalifornia": "usc", "mississippi": "olemiss", "miamifl": "miami", "northcarolinastate": "ncstate", "louisianastate": "lsu",
         "texaschristian": "tcu", "brighamyoung": "byu", "southernmethodist": "smu", "centralflorida": "ucf", "texassanantonio": "utsa", "texaselpaso": "utep",
         "alabamabirmingham": "uab", "nevadalasvegas": "unlv", "massachusetts": "umass", "connecticut": "uconn", "pitt": "pittsburgh",
         "louisianalafayette": "louisiana", "louisianamonroe": "ulmonroe", "appalachianstate": "appstate", "southernmississippi": "southernmiss",
         "californiaberkeley": "california", "middletennesseestate": "middletennessee", "floridainternational": "fiu"}


def plain(name):
    name = unicodedata.normalize("NFKD", name or "").encode("ascii", "ignore").decode().lower()
    name = re.sub(r"[^a-z ]", "", name.replace("-", " "))
    return re.sub(r" ", "", re.sub(r"\b(jr|sr|ii|iii|iv|v)\b", "", name))


def school(name):
    key = plain(re.sub(r"University of |,? University", "", name))
    return ALIAS.get(key, key)


def fetch(path):
    file = CACHE / path.replace("/", "_")
    if not file.exists():
        CACHE.mkdir(parents=True, exist_ok=True)
        urllib.request.urlretrieve(f"{URL}/{path}", file)
    return file


def plays(db, season):
    """(team, game, player, receiving yards, receiving touchdown, rushing yards, rushing touchdown), summed by game or by play."""
    if season <= 2022:
        file = fetch(f"{'pbp' if season <= 2021 else 'cfb/pbp'}/parquet/play_by_play_{season}.parquet")
        return db.execute(f"""with p as (select "start.pos_team.name" team, game_id::varchar g, receiver_player_name w, rusher_player_name r, coalesce(yds_receiving,0) yr,
                coalesce(yds_rushed,0) yu, (pass_td)::int tr, (rush_td)::int tu from read_parquet('{file}'))
            select team, g, w, sum(yr), sum(tr), 0, 0 from p where w is not null group by 1,2,3
            union all select team, g, r, 0, 0, sum(yu), sum(tu) from p where r is not null group by 1,2,3""").fetchall()
    rows = db.execute(f"""select team, game_id::varchar, reception_player_id, reception_player, reception_yds, completion_player_id, completion_player, completion_yds,
            rush_player_id, rush_player, rush_yds, touchdown_player_id, incompletion_player_id, yards_to_goal from read_parquet('{fetch(f"player_stats/parquet/player_stats_{season}.parquet")}')
            where coalesce(reception_player_id, completion_player_id, rush_player_id, incompletion_player_id) is not null""").fetchall()
    thrown = Counter((r[0], pid) for r in rows for pid in (r[5], r[12]) if pid)
    out = []
    for team, game, to, to_name, yards, by, by_name, by_yards, back, back_name, run, scorer, _, to_go in rows:
        if to or by:
            if to and by and thrown[(team, to)] > thrown[(team, by)]:      # some scoring passes list thrower and catcher the wrong way round
                to, to_name = by, by_name
            gain = yards if yards is not None else by_yards or 0
            if to:       # a gain of every yard left is a touchdown, which some 2025 plays do not say
                out.append((team, game, to_name, gain, int(bool(scorer) or 0 < gain == to_go), 0, 0))
        elif back:
            out.append((team, game, back_name, 0, 0, run or 0, int(scorer == back or 0 < (run or 0) == to_go)))
    return out


def main():
    import duckdb
    db = duckdb.connect()
    want = defaultdict(list)
    for r in nfl.bios():
        pos = {"FB": "RB"}.get(r["position"], r["position"])
        if pos in FLOOR and r["rookie_season"] and int(r["rookie_season"]) > FIRST + 2 and int(r["last_season"] or 0) >= 2018:
            person = (r["gsis_id"], pos, int(r["rookie_season"]), frozenset(school(c.strip()) for c in (r["college_name"] or "").split(";")), r["birth_date"])
            for key in {plain(r["display_name"]), *(plain(f"{r[first]} {r['last_name']}") for first in ("first_name", "football_name", "common_first_name") if r[first])}:
                want[key].append(person)
    found, covered, last = defaultdict(list), defaultdict(set), date.today().year - 1
    for season in range(FIRST, last + 1):
        game_total, player, names = defaultdict(lambda: [0, 0, 0, 0]), defaultdict(lambda: defaultdict(lambda: [0, 0, 0, 0])), defaultdict(set)
        for team, game, who, *line in plays(db, season):
            names[team].add(game)
            for box in (game_total[(team, game)], player[(team, plain(who))][game]):
                for i, x in enumerate(line):
                    box[i] += float(x)
        full = {team for team, games in names.items() if len(games) >= (5 if season == 2020 else 8)}     # the rest are smaller schools, seen only against big ones
        for team in full:
            covered[school(team)].add(season)
        for (team, who), games in player.items():
            for gsis, pos, rookie, schools, _ in want.get(who, ()):
                if school(team) not in schools or not rookie - 7 <= season < rookie or team not in full or 2 * len(games) < len(names[team]):
                    continue
                mine = [sum(g[i] for g in games.values()) for i in range(4)]
                team_line = [sum(game_total[(team, g)][i] for g in games) for i in range(4)]
                if pos == "RB":
                    mine, team_line = [mine[0] + mine[2], mine[1] + mine[3]], [team_line[0] + team_line[2], team_line[1] + team_line[3]]
                if team_line[0] > 0 and team_line[1] > 0:
                    found[gsis].append((season, 50 * (mine[0] / team_line[0] + mine[1] / team_line[1])))
        print(season, len(names), "teams,", sum(1 for rows in found.values() if rows[-1][0] == season), "future NFL players")
    out, everyone = {}, {p for people in want.values() for p in people}
    for gsis, pos, rookie, schools, born in everyone:
        if found[gsis]:
            season, share = max(found[gsis], key=lambda x: x[1])
            whole = all(s in covered[c] for c in schools for s in range(max(FIRST, rookie - 5), rookie) if s != 2020)      # no breakout age if a college is missing
            broke = next((s for s, x in sorted(found[gsis]) if x >= FLOOR[pos]), None) if whole else None
            age = round((date(broke, 9, 1) - date.fromisoformat(born)).days / 365.25, 1) if broke and born else None
            out[gsis] = [round(share, 1), season, age]
    path = nfl.ROOT / "scripts" / "identity_college.json"
    path.write_text("{\n" + ",\n".join(f"{json.dumps(k)}:{json.dumps(v)}" for k, v in sorted(out.items())) + "\n}\n")
    print(len(out), "of", len(everyone), "players")


if __name__ == "__main__":
    main()
