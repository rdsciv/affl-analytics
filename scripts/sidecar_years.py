"""Discover published AFFL evidence, not calendar years or planning membership."""
import json
from pathlib import Path


def available_years(site, first=2014):
    site = Path(site)
    seasons = json.loads((site / "data.json").read_text())["seasons"]
    years = []
    for key, season in seasons.items():
        year = int(key)
        path = site / "years" / f"{year}.json"
        if year < first or not path.is_file() or not season.get("teams"):
            continue
        status = season.get("status")
        if status not in (None, "in_progress", "completed"):
            continue
        if status == "in_progress" and not season.get("completedThroughWeek"):
            continue
        bundle = json.loads(path.read_text())
        if bundle.get("year") != year:
            raise ValueError(f"Season mismatch in {path}")
        if year >= 2018 and not (bundle.get("hasRosters") and bundle.get("weeks")):
            continue
        years.append(year)
    return sorted(years)


def latest_year(site):
    return max(available_years(site, 2018))


def merge_history(existing, fresh):
    """Retain evidence absent from the current cache; fresh leaves take priority."""
    merged = dict(existing)
    for key, value in fresh.items():
        if isinstance(value, dict) and isinstance(merged.get(key), dict):
            value = merge_history(merged[key], value)
        merged[key] = value
    return merged
