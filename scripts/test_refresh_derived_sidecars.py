"""Offline fixtures for incremental derived sidecars and historical preservation."""
import copy
import json
import sqlite3
import tempfile
import unittest
from pathlib import Path

import refresh_derived_sidecars as refresh


class DerivedSidecarsTest(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory()
        self.addCleanup(self.temporary.cleanup)
        self.root = Path(self.temporary.name)
        site = self.root / "site"
        site.mkdir()
        historical = {"owner": "m18", "wins": 100, "pf": 2000,
                      "years": [2025], "seasons": 1, "finishes": {"2025": 1},
                      "titles": 1, "championships": 1, "combinedTitles": 2,
                      "pfBySeason": {"2025": 2000}, "reviewed": "keep"}
        history = {"franchises": [historical], "years": [
            {"year": 2025, "champion": {"owner": "m18"}}],
            "members": {}, "newFranchises": [{"id": "new-gabagooners", "seasons": 0}],
            "records": {"highestPf": [{"year": 2025, "pf": 2000}]},
            "timeline": [{"year": 2025, "owner": "m18"}], "h2h": [], "lastYear": 2025}
        full = {"seasons": [2025], "players": {"1": {
            "starts": 5, "stPts": 100.5, "reviewed": True,
            "bySeason": {"2025": {"starts": 5, "stPts": 100.5, "extra": 7}}}}}
        inputs = {
            "data.json": {"seasons": {"2026": {"year": 2026, "status": "in_progress",
                "completedThroughWeek": 1, "champion": None, "runnerUp": None,
                "totalPts": 9.5, "teams": [{"id": 7, "owner": "m18", "logo": "logos/a.png", "finalRank": None},
                    {"id": 13, "owner": "m22", "finalRank": None}]}},
                "franchises": [dict(historical, wins=101, pf=2009.5, years=[2025, 2026],
                    seasons=2, currentName="Feelers", active=True, pfBySeason={"2025": 999, "2026": 9.5}),
                    {"owner": "m22", "wins": 0, "pf": 0, "years": [2026],
                     "seasons": 1, "currentName": "Gabagooners", "active": True}],
                "members": {"m22": "New Owner"}, "h2h": [{"a": "m18", "b": "m22", "aW": 1, "bW": 0}]},
            "history.json": history,
            "history-franchises.json": {k: copy.deepcopy(history[k]) for k in ("franchises", "members", "newFranchises")},
            "history-ledger.json": {k: copy.deepcopy(history[k]) for k in ("records", "timeline", "h2h")},
            "affl_career_starts.json": full,
            "career_affl_starters.json": {"players": {"1": {"starts": 5, "stPts": 100.5, "extra": "keep"}}},
            "pos_by_week.json": {"2025": {"teams": {"7": {"reviewed": True}}}},
            "player_index.json": {"1": {"name": "Old Name", "years": [2025], "cap": [1], "custom": 2}},
        }
        self.before = copy.deepcopy(inputs)
        for name, value in inputs.items():
            (site / name).write_text(json.dumps(value))
        self.con = sqlite3.connect(":memory:")
        self.addCleanup(self.con.close)
        self.con.executescript("""
            CREATE TABLE fact_roster_week(season,week,team_id,player_id,slot,points,started);
            CREATE TABLE fact_matchup(season,week,team_id,points);
            CREATE TABLE dim_player(player_id,name,position);
            INSERT INTO fact_roster_week VALUES(2026,1,7,1,'FLEX',9.5,1);
            INSERT INTO fact_roster_week VALUES(2026,1,7,2,'BN',30,0);
            INSERT INTO fact_matchup VALUES(2026,1,7,9.5);
            INSERT INTO dim_player VALUES(1,'Updated Name','WR');
            INSERT INTO dim_player VALUES(2,'Bench Player','RB');
        """)

    def test_current_refresh_preserves_completed_history_and_extras(self):
        output = refresh.build(self.root, 2026, self.con)
        history = output["history.json"]
        self.assertEqual(history["years"][0], self.before["history.json"]["years"][0])
        current = history["years"][-1]
        for key in refresh.HONORS:
            self.assertIsNone(current[key])
        self.assertEqual(current["status"], "in_progress")
        franchise = history["franchises"][0]
        self.assertEqual(franchise["finishes"], {"2025": 1})
        self.assertEqual(franchise["titles"], 1)
        self.assertEqual(franchise["wins"], 101)
        self.assertEqual(franchise["pfBySeason"]["2025"], 2000)
        self.assertEqual(franchise["reviewed"], "keep")
        self.assertEqual(history["newFranchises"], [])
        self.assertEqual(history["franchises"][-1]["owner"], "m22")
        self.assertIsNone(history["franchises"][-1]["bestFinish"])
        self.assertEqual(output["history-ledger.json"]["records"], self.before["history-ledger.json"]["records"])
        player = output["affl_career_starts.json"]["players"]["1"]
        self.assertEqual(player["bySeason"]["2025"], self.before["affl_career_starts.json"]["players"]["1"]["bySeason"]["2025"])
        self.assertEqual((player["starts"], player["stPts"]), (6, 110.0))
        self.assertEqual(output["career_affl_starters.json"]["players"]["1"]["stPts"], 110.0)
        self.assertEqual(output["pos_by_week.json"]["2025"], self.before["pos_by_week.json"]["2025"])
        slots = output["pos_by_week.json"]["2026"]["teams"]["7"]["slots"]
        self.assertEqual(slots["FLEX"], [9.5])
        self.assertEqual(slots["WR"], [0.0])
        self.assertEqual(output["player_index.json"]["1"]["cap"], [1])
        self.assertEqual(output["player_index.json"]["1"]["years"], [2025, 2026])
        self.assertEqual(output["player_index.json"]["1"]["name"], "Updated Name")
        self.assertEqual(output["player_index.json"]["2"]["years"], [2026])

    def test_rerun_is_idempotent_and_replaces_current_contribution(self):
        first = refresh.build(self.root, 2026, self.con)
        for name, value in first.items():
            (self.root / "site" / name).write_text(json.dumps(value))
        self.assertEqual(refresh.build(self.root, 2026, self.con), first)
        self.con.execute("UPDATE fact_roster_week SET points=10.5 WHERE started=1")
        self.con.execute("UPDATE fact_matchup SET points=10.5")
        updated = refresh.build(self.root, 2026, self.con)
        self.assertEqual(updated["affl_career_starts.json"]["players"]["1"]["stPts"], 111.0)
        self.assertEqual(updated["career_affl_starters.json"]["players"]["1"]["stPts"], 111.0)

    def test_mismatch_refuses_to_publish(self):
        self.con.execute("UPDATE fact_matchup SET points=99")
        with self.assertRaises(ValueError):
            refresh.build(self.root, 2026, self.con)
        for name, value in self.before.items():
            self.assertEqual(json.loads((self.root / "site" / name).read_text()), value)


if __name__ == "__main__":
    unittest.main()
