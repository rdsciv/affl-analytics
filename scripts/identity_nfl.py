"""nflverse inputs for the identity wheel pages.

Everything here is a recorded count or a published nflverse / Next Gen Stats value. Weekly rows
hold numerators and denominators, so any share is summed first and divided last.
Needs duckdb (play-by-play is parquet). Downloads are cached in data/nflverse_cache (git-ignored).
"""
import csv, gzip, sys, urllib.request
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CACHE = ROOT / "data" / "nflverse_cache"
URL = "https://github.com/nflverse/nflverse-data/releases/download"
SKILL = ("QB", "RB", "WR", "TE")
REFRESHED = set()

# weekly fields, in file order. t* is the player's whole NFL team that week.
FIELDS = ("snaps tsnaps tgt ttgt air tair rec recyd rectd yac car tcar ruyd rutd att cmp payd patd int sacks "
          "epa_pa epa_ru epa_re db dbs cars tgts rzt trzt rzc trzc rzq cp cpn").split()


def fetch(release, name):
    """Cached download. --refresh pulls this run's files again once."""
    path = CACHE / name
    if not path.exists() or ("--refresh" in sys.argv and name not in REFRESHED):
        CACHE.mkdir(parents=True, exist_ok=True)
        urllib.request.urlretrieve(f"{URL}/{release}/{name}", path)
        REFRESHED.add(name)
    return path


def table(release, name):
    path = fetch(release, name)
    with (gzip.open(path, "rt", encoding="utf-8") if name.endswith(".gz") else path.open(encoding="utf-8")) as f:
        return list(csv.DictReader(f))


def num(row, key):
    return float(row[key] or 0) if row.get(key) not in (None, "", "NA") else 0.0


def bios():
    return table("players", "players.csv")


def weekly(season, pfr_to_gsis):
    """(gsis, week) -> dict of FIELDS plus pos, team, opp and the raw stats row under 'raw'."""
    import duckdb
    out, team_tot = {}, defaultdict(lambda: defaultdict(float))
    for r in table("stats_player", f"stats_player_week_{season}.csv"):
        if r["season_type"] != "REG":
            continue
        week = int(r["week"]); t = team_tot[(r["team"], week)]
        for key, col in (("ttgt", "targets"), ("tair", "receiving_air_yards"), ("tcar", "carries")):
            t[key] += num(r, col)
        g = {f: 0.0 for f in FIELDS}
        for key, col in (("tgt", "targets"), ("air", "receiving_air_yards"), ("rec", "receptions"), ("recyd", "receiving_yards"),
                         ("rectd", "receiving_tds"), ("yac", "receiving_yards_after_catch"), ("car", "carries"), ("ruyd", "rushing_yards"),
                         ("rutd", "rushing_tds"), ("att", "attempts"), ("cmp", "completions"), ("payd", "passing_yards"), ("patd", "passing_tds"),
                         ("int", "passing_interceptions"), ("sacks", "sacks_suffered"), ("epa_pa", "passing_epa"), ("epa_ru", "rushing_epa"), ("epa_re", "receiving_epa")):
            g[key] = num(r, col)
        g.update(pos={"FB": "RB"}.get(r["position"], r["position"]), team=r["team"], opp=r["opponent_team"], raw=r)
        out[(r["player_id"], week)] = g

    snaps = [r for r in table("snap_counts", f"snap_counts_{season}.csv") if r["game_type"] == "REG"]
    full = defaultdict(float)
    for r in snaps:   # team offensive snaps: the busiest player's count over his recorded share
        if num(r, "offense_pct"):
            key = (r["team"], int(r["week"])); full[key] = max(full[key], num(r, "offense_snaps"))
    for r in snaps:
        gsis, week = pfr_to_gsis.get(r["pfr_player_id"]), int(r["week"])
        if gsis and num(r, "offense_snaps"):
            g = out.get((gsis, week))
            if g is None:
                pos = {"FB": "RB"}.get(r["position"], r["position"])
                if pos not in SKILL:
                    continue
                g = out[(gsis, week)] = {**{f: 0.0 for f in FIELDS}, "pos": pos, "team": r["team"], "opp": r["opponent"], "raw": None}
            g["snaps"], g["tsnaps"] = num(r, "offense_snaps"), full[(r["team"], week)]

    c = duckdb.connect()
    c.execute(f"""create view p as select *, week::int w from read_parquet('{fetch("pbp", f"play_by_play_{season}.parquet")}')
        where season_type='REG' and play_type in ('pass','run') and coalesce(two_point_attempt,0)=0""")
    tgt = "pass_attempt=1 and coalesce(sack,0)=0 and receiver_player_id is not null"
    run = "rush_attempt=1 and rusher_player_id is not null"
    for who, cols in (
        ("receiver_player_id", {"tgts": f"{tgt} and success=1", "rzt": f"{tgt} and yardline_100<=20"}),
        ("rusher_player_id", {"cars": f"{run} and success=1", "rzc": f"{run} and yardline_100<=20"}),
        ("coalesce(passer_player_id, case when qb_scramble=1 then rusher_player_id end)", {"db": "qb_dropback=1", "dbs": "qb_dropback=1 and success=1",
            "rzq": "yardline_100<=20 and qb_dropback=1 and coalesce(qb_scramble,0)=0", "cpn": "cpoe is not null"}),
    ):
        names = ", ".join(f"count(*) filter ({q}) {k}" for k, q in cols.items()) + (", coalesce(sum(cpoe),0) cp" if "cpn" in cols else "")
        for gsis, week, *vals in c.execute(f"select {who} g, w, {names} from p where {who} is not null group by 1,2").fetchall():
            if (gsis, week) in out:
                out[(gsis, week)].update(zip([*cols, *(["cp"] if "cpn" in cols else [])], map(float, vals)))
    for team, week, a, b in c.execute(f"""select posteam, w, count(*) filter ({tgt} and yardline_100<=20),
            count(*) filter (({run} and yardline_100<=20) ) from p group by 1,2""").fetchall():
        team_tot[(team, week)].update(trzt=float(a), trzc=float(b))
    for team, week, q in c.execute("select posteam, w, count(*) filter (yardline_100<=20 and qb_dropback=1 and coalesce(qb_scramble,0)=0) from p group by 1,2").fetchall():
        team_tot[(team, week)]["trzq"] = float(q)
    for (_, week), g in out.items():
        t = team_tot[(g["team"], week)]
        for key in ("ttgt", "tair", "tcar", "trzt", "trzc", "trzq"):
            g[key] = t[key]
    return out


NGS = {
    "passing": {"ttt": "avg_time_to_throw", "agg": "aggressiveness", "cpoe": "completion_percentage_above_expectation"},
    "rushing": {"box": "percent_attempts_gte_eight_defenders", "ryoe": "rush_yards_over_expected_per_att"},
    "receiving": {"sep": "avg_separation", "cush": "avg_cushion", "yacoe": "avg_yac_above_expectation"},
}


def tracking():
    """(gsis, season) -> season-long Next Gen Stats values, for players past the NFL's own minimums."""
    out = defaultdict(dict)
    for kind, cols in NGS.items():
        for r in table("nextgen_stats", f"ngs_{kind}.csv.gz"):
            if r["season_type"] == "REG" and int(r["week"]) == 0:
                for key, col in cols.items():
                    if r[col] not in ("", "NA"):
                        out[(r["player_gsis_id"], int(r["season"]))][key] = round(float(r[col]), 2)
    return out
