#!/usr/bin/env python3
"""Refresh only the in-progress 2026 auction holdout from read-only SQLite."""
import json
import sqlite3
from pathlib import Path
from statistics import mean

ROOT = Path(__file__).resolve().parents[1]
YEAR = 2026
LIMITS = (1, 2, 5, 10, 20, 40, 70, float("inf"))
POSITIONS = ("QB", "RB", "WR", "TE", "K", "DST")


def average(rows, field):
    return round(mean(r[field] for r in rows), 1) if rows else None


def summarize(rows, examples=False):
    scored = [r for r in rows if r["par"] is not None]
    result = {
        "n": len(scored),
        "nNominated": len(rows),
        "spend": sum(r["bid"] for r in rows),
        "meanPar": average(scored, "par"),
        "meanOverall": average(scored, "overall"),
    }
    if examples:
        result["examples"] = [
            {"name": r["name"], "year": YEAR, "par": r["par"],
             "overall": r["overall"], "bid": r["bid"], "pos": r["position"]}
            for r in sorted(scored, key=lambda r: -r["par"])[:3]
        ]
    return result


def build_block(rows, buckets, through_week):
    spend = sum(r["bid"] for r in rows)
    block = {
        "n": sum(r["par"] is not None for r in rows),
        "nNominated": len(rows),
        "nComparable": sum(r["par"] is not None and not r["is_keeper"] for r in rows),
        "spend": spend,
        "lateWorse": 0, "lateBetter": 0, "claim": "",
        "mekko": [], "scatter": [], "continuous": [],
        "status": "in_progress", "throughWeek": through_week,
    }
    lower = 0
    for index, (bucket, upper) in enumerate(zip(buckets, LIMITS)):
        purchases = [r for r in rows if lower < r["bid"] <= upper]
        lower = upper
        nominated = [r for r in purchases if not r["is_keeper"]]
        # Split all nominations first, retaining unavailable PAR in the counts/spend.
        cut = max(1, len(nominated) // 2)
        early, late = nominated[:cut], nominated[cut:]
        slices = {"early": summarize(early, index < 3),
                  "late": summarize(late, index < 3)}
        total = summarize(purchases)
        block["mekko"].append({
            "id": bucket, "n": total["n"], "nNominated": len(purchases),
            "spend": total["spend"],
            "spendShare": round(total["spend"] / spend, 3) if spend else 0,
            "meanPar": total["meanPar"], "slices": slices,
            "byPos": [dict(pos=pos, **summarize(group, index < 3))
                      for pos in POSITIONS
                      if (group := [r for r in purchases if r["position"] == pos])],
        })
        e = [r for r in early if r["par"] is not None]
        l = [r for r in late if r["par"] is not None]
        delta = mean(r["par"] for r in l) - mean(r["par"] for r in e) if e and l else None
        block["scatter"].append({"id": bucket, **slices,
                                 "delta": round(delta, 1) if delta is not None else None})
        block["lateWorse"] += int(delta is not None and delta < 0)
        block["lateBetter"] += int(delta is not None and delta > 0)
        # Existing continuous bins use floor-index slices of scored non-keepers.
        scored = [r for r in nominated if r["par"] is not None]
        points = []
        for q in range(5):
            group = scored[len(scored) * q // 5:len(scored) * (q + 1) // 5]
            if group:
                points.append({"q": q + 1, "n": len(group),
                               "meanOverall": average(group, "overall"),
                               "meanPar": average(group, "par")})
        block["continuous"].append({"id": bucket, "points": points})
    block["claim"] = (
        f"2026 in_progress through week {through_week}: later nominations in the same "
        f"cost bucket return less mean PAR in {block['lateWorse']} of {len(buckets)} buckets. "
        f"{block['n']} scored of {len(rows)} purchases; ${spend:,} spend. "
        "Partial-season PAR; excluded from pooled historical comparison"
    )
    return block


def main():
    path = ROOT / "site/draft_holdout.json"
    original = path.read_text()
    data = json.loads(original)
    expected = ["$1", "$2", "$3\u20135", "$6\u201310", "$11\u201320",
                "$21\u201340", "$41\u201370", "$71+"]
    if data["buckets"] != expected or data["bucketRule"] != " | ".join(expected):
        raise ValueError("Existing bucket definitions changed; refusing to redefine them")
    with sqlite3.connect((ROOT / "affl.db").as_uri() + "?mode=ro", uri=True) as con:
        con.row_factory = sqlite3.Row
        con.execute("PRAGMA query_only = ON")
        rows = [dict(r) for r in con.execute("""
            SELECT dp.overall, dp.bid, dp.is_keeper, v.name, v.position, v.par
            FROM fact_draft_pick dp
            LEFT JOIN v_draft_value v
              ON v.season = dp.season AND v.overall = dp.overall
            WHERE dp.season = ? AND dp.bid > 0
            ORDER BY dp.overall
        """, (YEAR,))]
        count, spend = con.execute(
            "SELECT COUNT(*), SUM(bid) FROM fact_draft_pick WHERE season=? AND bid>0",
            (YEAR,)).fetchone()
        through_week = con.execute(
            "SELECT MAX(week) FROM fact_roster_week WHERE season=?", (YEAR,)).fetchone()[0]
    if count != 192 or len(rows) != count or len({r['overall'] for r in rows}) != count:
        raise ValueError("Expected exactly 192 unique auction purchases")
    if not through_week or any(r["position"] not in POSITIONS for r in rows):
        raise ValueError("Missing scored-week or player-position evidence")
    block = build_block(rows, data["buckets"], through_week)
    assert block["spend"] == spend
    assert sum(b["nNominated"] for b in block["mekko"]) == count
    assert sum(b["n"] for b in block["mekko"]) == block["n"]
    assert sum(b["spend"] for b in block["mekko"]) == spend
    data["bySeason"][str(YEAR)] = block
    # This is a display-availability list, not the pooled historical membership.
    if block["n"] and YEAR not in data["scoredAuctionSeasons"]:
        data["scoredAuctionSeasons"].append(YEAR)
    before = json.loads(original)
    assert data["pooled"] == before["pooled"]
    for year, season in before["bySeason"].items():
        if year != str(YEAR):
            assert data["bySeason"][year] == season
    output = json.dumps(data, ensure_ascii=False, separators=(",", ":"), allow_nan=False)
    if output != original:
        path.write_text(output)
    print(f"PASS: {count} purchases; {block['n']} scored; ${spend:,} total spend")
    print(f"PASS: 2026 in_progress through week {through_week}; unavailable PAR remains null")
    print("PASS: completed seasons, pooled comparison, and bucket definitions unchanged")


if __name__ == "__main__":
    main()
