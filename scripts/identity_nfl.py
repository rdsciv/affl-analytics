"""nflverse inputs for the identity wheel pages.

Everything here is a recorded count or a published nflverse / Next Gen Stats value. Weekly rows
hold numerators and denominators, so any share is summed first and divided last.
The advanced counts (MORE) follow PlayerProfiler's published definitions wherever open data records
the same thing. Nothing is copied from PlayerProfiler.
Needs duckdb (play-by-play is parquet). Downloads are cached in data/nflverse_cache (git-ignored).
"""
import csv, gzip, re, sys, unicodedata, urllib.request
from collections import Counter, defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CACHE = ROOT / "data" / "nflverse_cache"
URL = "https://github.com/nflverse/nflverse-data/releases/download"
SKILL = ("QB", "RB", "WR", "TE")
REFRESHED = set()

# weekly fields, in file order. t* is the player's whole NFL team that week.
FIELDS = ("snaps tsnaps tgt ttgt air tair rec recyd rectd yac car tcar ruyd rutd att cmp payd patd int sacks "
          "epa_pa epa_ru epa_re db dbs cars tgts rzt trzt rzc trzc rzq cp cpn").split()

# season counts behind the advanced stats, by position. A count that is zero is left out of the file.
_CATCH = "xr xc bt btt drp ptg cat catt ftgt"      # runs of 10+, catches of 20+, broken tackles and the touches they were counted on, drops and their targets, catchable targets, those caught, targets charted
MORE = {
    "QB": "pair da dc rza rzcm xr xp prs pdb iw fatt".split(),      # air yards, throws of 20+ air yards and completions, red zone throws and completions, runs of 10+, completions of 20+, pressures and their dropbacks, interception-worthy throws and throws charted
    "RB": f"trb stf brk cap yco pcar {_CATCH}".split(),             # his team's backs' carries and targets, runs of no gain, runs of 15+, yards with each run capped at 10, yards after contact and their carries
    "WR": f"tryd trtd dt dr tint cn cnr {_CATCH}".split(),          # his team's receiving yards and touchdowns, targets of 20+ air yards and catches, interceptions on his targets, contested targets and catches
}
MORE["TE"] = MORE["WR"]
CHARTED, CONTESTED = 2022, 2023     # FTN's first season here, and the first with today's idea of a contested target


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
    advanced(season, out, c, pfr_to_gsis, tgt, run)
    return out


def advanced(season, out, c, pfr_to_gsis, tgt, run):
    """Add the MORE counts to every player-week in out."""
    team = defaultdict(lambda: defaultdict(float))
    for (_, week), g in out.items():
        t, r = team[(g["team"], week)], g["raw"]
        t["tryd"] += g["recyd"]; t["trtd"] += g["rectd"]
        if r and r["position"] in ("RB", "FB"):
            t["trb"] += g["car"] + g["tgt"]
    for (_, week), g in out.items():
        g.update({k: 0.0 for keys in MORE.values() for k in keys})
        g.update({k: team[(g["team"], week)][k] for k in ("tryd", "trtd", "trb")})
        g["pair"] = num(g["raw"], "passing_air_yards") if g["raw"] else 0.0

    def add(who, cols, source="p"):
        names = ", ".join(f"coalesce({q}, 0) {k}" if q.startswith("sum(") else f"count(*) filter ({q}) {k}" for k, q in cols.items())
        for gsis, week, *vals in c.execute(f"select {who} g, w, {names} from {source} where {who} is not null group by 1,2").fetchall():
            if (gsis, week) in out:
                for key, v in zip(cols, vals):
                    out[(gsis, week)][key] += float(v)
    throw = "pass_attempt=1 and coalesce(sack,0)=0"
    add("receiver_player_id", {"dt": f"{tgt} and air_yards>=20", "dr": f"{tgt} and air_yards>=20 and complete_pass=1", "xc": f"{tgt} and complete_pass=1 and yards_gained>=20",
                               "tint": f"{tgt} and interception=1"})
    add("rusher_player_id", {"stf": f"{run} and yards_gained<=0", "brk": f"{run} and yards_gained>=15", "xr": f"{run} and yards_gained>=10",
                             "cap": f"sum(least(yards_gained,10)) filter ({run})"})
    add("passer_player_id", {"da": f"{throw} and air_yards>=20", "dc": f"{throw} and air_yards>=20 and complete_pass=1", "rza": f"{throw} and yardline_100<=20",
                             "rzcm": f"{throw} and yardline_100<=20 and complete_pass=1", "xp": f"{throw} and complete_pass=1 and yards_gained>=20"})
    if season >= CHARTED:
        c.execute(f"""create view f as select p.*, x.is_catchable_ball ok, x.is_contested_ball fight, x.is_interception_worthy risky from p
            join (select * from read_csv_auto('{fetch("ftn_charting", f"ftn_charting_{season}.csv")}')) x on x.nflverse_game_id=p.game_id and x.nflverse_play_id=p.play_id""")
        add("receiver_player_id", {"ftgt": tgt, "cat": f"{tgt} and ok", "catt": f"{tgt} and ok and complete_pass=1",
                                   **({"cn": f"{tgt} and fight", "cnr": f"{tgt} and fight and complete_pass=1"} if season >= CONTESTED else {})}, "f")
        add("passer_player_id", {"fatt": throw, "iw": f"{throw} and risky"}, "f")

    # Pro Football Reference's charting. Each count comes with the touches, targets, carries or dropbacks of the weeks it covers.
    for kind, fill in (
        ("rush", lambda g, r: (("bt", num(r, "rushing_broken_tackles")), ("btt", g["car"]), ("yco", num(r, "rushing_yards_after_contact")), ("pcar", num(r, "carries")))),
        ("rec", lambda g, r: (("bt", num(r, "receiving_broken_tackles")), ("btt", g["rec"]), ("drp", num(r, "receiving_drop")), ("ptg", g["tgt"]))),
        ("pass", lambda g, r: (("prs", num(r, "times_pressured")), ("pdb", g["db"]))),
    ):
        for r in table("pfr_advstats", f"advstats_week_{kind}_{season}.csv"):
            g = out.get((pfr_to_gsis.get(r["pfr_player_id"]), int(r["week"])))
            if r["game_type"] == "REG" and g:
                for key, v in fill(g, r):
                    g[key] += v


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
    for r in table("espn_data", "qbr_season_level.csv"):
        if r["season_type"] == "Regular" and r["game_week"] == "Season Total" and r["qualified"] == "TRUE":
            out[(r["gsis_id"], int(r["season"]))]["qbr"] = round(float(r["qbr_total"]), 1)
    return out


def inches(text):
    feet, _, rest = (text or "").partition("-")
    return 12 * int(feet) + int(rest) if rest.isdigit() else None


def athletes(people):
    """gsis -> [height, weight, 40, vertical, broad jump, 3-cone, shuttle, draft year, round, pick, born, PlayerProfiler page].

    Size and drills are the combine's, or the pro day's where Pro Football Reference lists those instead.
    PlayerProfiler names its pages after the player, so a name two skill players share gets no link.
    """
    pfr = {r["pfr_id"]: r for r in table("combine", "combine.csv") if r["pfr_id"]}
    bio = {r["gsis_id"]: r for r in bios()}
    def slug(name):
        name = unicodedata.normalize("NFKD", name).encode("ascii", "ignore").decode().lower()
        return re.sub(r"[ -]+", "-", re.sub(r"[^a-z -]", "", re.sub(r" (jr\.?|sr\.?|ii|iii|iv|v)$", "", name))).strip("-")
    shared = Counter(slug(r["display_name"]) for r in bio.values() if r["position"] in (*SKILL, "FB") and int(r["last_season"] or 0) >= 2006)
    out = {}
    for g in people:
        b = bio.get(g)
        if not b:
            continue
        d = pfr.get(b["pfr_id"], {}); val = lambda k: round(float(d[k]), 2) if d.get(k) not in (None, "", "NA") else None
        whole = lambda x: int(float(x)) if x not in (None, "", "NA") else None
        page = slug(b["display_name"])
        out[g] = [inches(d.get("ht")) or whole(b["height"]), whole(d.get("wt")) or whole(b["weight"]), val("forty"), val("vertical"), val("broad_jump"), val("cone"), val("shuttle"),
                  whole(b["draft_year"]), whole(b["draft_round"]), whole(b["draft_pick"]), b["birth_date"] or "", page if shared[page] < 2 else ""]
    return out
