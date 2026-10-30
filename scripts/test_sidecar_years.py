"""Offline regression tests; never publish sidecars or contact ESPN."""
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import sidecar_years
import extract_moves
import extract_nfl_career
import extract_yoff
import fetch_college_stats


class SourceYearsTest(unittest.TestCase):
    def test_only_available_verified_seasons_are_selected(self):
        with tempfile.TemporaryDirectory() as directory:
            site = Path(directory)
            (site / "years").mkdir()
            seasons = {
                "2025": {"teams": [{"id": 1}]},
                "2026": {"teams": [{"id": 1}], "status": "in_progress",
                         "completedThroughWeek": 7},
                "2027": {"teams": [{"id": 1}], "status": "planning"},
                "2028": {"teams": [{"id": 1}]},
            }
            (site / "data.json").write_text(json.dumps({"seasons": seasons}))
            for year in (2025, 2026, 2027):
                (site / "years" / f"{year}.json").write_text(json.dumps({
                    "year": year, "hasRosters": True, "weeks": {"1": []}}))
            self.assertEqual(sidecar_years.available_years(site, 2018), [2025, 2026])
            self.assertEqual(sidecar_years.latest_year(site), 2026)

    def test_historical_seasons_do_not_require_weekly_rosters(self):
        with tempfile.TemporaryDirectory() as directory:
            site = Path(directory)
            (site / "years").mkdir()
            (site / "data.json").write_text(json.dumps({
                "seasons": {"2014": {"teams": [{"id": 1}]}}}))
            (site / "years/2014.json").write_text(json.dumps({"year": 2014}))
            self.assertEqual(sidecar_years.available_years(site), [2014])

    def test_merge_retains_missing_historical_players_and_weeks(self):
        old = {"1": {"2025": {"1": {"pts": 4}, "2": {"pts": 5}}},
               "2": {"2024": {"1": {"pts": 9}}}}
        new = {"1": {"2025": {"1": {"pts": 6}}, "2026": {"1": {"pts": 7}}}}
        merged = sidecar_years.merge_history(old, new)
        self.assertEqual(merged["1"]["2025"]["1"]["pts"], 6)
        self.assertEqual(merged["1"]["2025"]["2"]["pts"], 5)
        self.assertEqual(merged["2"], old["2"])
        self.assertEqual(merged["1"]["2026"]["1"]["pts"], 7)

    def test_moves_preserves_history_without_cached_league_source(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            site, data = root / "site", root / "data"
            (site / "years").mkdir(parents=True)
            data.mkdir()
            (site / "data.json").write_text(json.dumps({"seasons": {
                "2014": {"teams": [{"id": 1}]},
                "2026": {"teams": [{"id": 1}], "status": "in_progress",
                         "completedThroughWeek": 7}}}))
            for year in (2014, 2026):
                (site / "years" / f"{year}.json").write_text(json.dumps({
                    "year": year, "hasRosters": True, "weeks": {"1": []}}))
            historic = {"1": {"moves": 12}}
            (site / "moves.json").write_text(json.dumps({"2014": historic}))
            (data / "league_2026.json").write_text(json.dumps({
                "seasonId": 2026, "teams": [{"id": 1,
                    "transactionCounter": {"acquisitions": 8}}]}))
            with patch.object(extract_moves, "SITE", str(site)), patch.object(extract_moves, "DATA", str(data)):
                bag, _ = extract_moves.extract()
            self.assertEqual(bag["2014"], historic)
            self.assertEqual(bag["2026"]["1"]["moves"], 8)

    def test_yoff_refuses_partial_history_before_writing(self):
        with tempfile.TemporaryDirectory() as directory:
            site = Path(directory)
            (site / "years").mkdir()
            (site / "data.json").write_text(json.dumps({"seasons": {}}))
            target = site / "yoff.json"
            target.write_text('{"history": true}')
            with patch.object(extract_yoff, "SITE", str(site)):
                with self.assertRaises(SystemExit):
                    extract_yoff.extract()
            self.assertEqual(target.read_text(), '{"history": true}')

    def test_college_candidates_use_bundle_year(self):
        bundle = {"year": 2026, "players": [
            {"pid": 1, "name": "New Rookie", "pos": "WR"},
            {"pid": 2, "name": "Prior Rookie", "pos": "WR"}]}
        bio = {"1": {"draftYear": 2026, "draftPick": 1},
               "2": {"draftYear": 2025, "nflByYear": {"2025": "X", "2026": "X"}}}
        self.assertEqual([r["pid"] for r in fetch_college_stats.pick_rookies(bundle, bio)], ["1"])

    def test_ngs_refresh_bypasses_existing_cache(self):
        with tempfile.TemporaryDirectory() as directory:
            for kind in extract_nfl_career.NGS_KINDS:
                (Path(directory) / f"ngs_{kind}.csv.gz").write_bytes(b"x" * 1001)
            with patch.object(extract_nfl_career, "NGS_DIR", directory), patch.object(extract_nfl_career.urllib.request, "urlretrieve") as retrieve:
                extract_nfl_career.ensure_ngs()
                self.assertEqual(retrieve.call_count, 0)
                extract_nfl_career.ensure_ngs(refresh=True)
                self.assertEqual(retrieve.call_count, 3)

    def test_nfl_extractor_reads_available_2026_csv(self):
        with tempfile.TemporaryDirectory() as directory:
            (Path(directory) / "stats_player_week_2026.csv").write_text(
                "player_id,season,week,season_type,fantasy_points,receiving_yards\n"
                "gsis-1,2026,7,REG,8.5,85\n")
            with patch.object(extract_nfl_career, "DATA", directory):
                nfl, years = extract_nfl_career.extract_weekly(
                    {"gsis-1": 1}, {1: {"name": "Receiver", "pos": "WR",
                     "gsis": "gsis-1", "hs": ""}}, {}, {})
            self.assertEqual(years, [2026])
            self.assertEqual(nfl["1"]["2026"]["7"]["pts"], 8.5)


if __name__ == "__main__":
    unittest.main()
