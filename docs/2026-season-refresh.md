# 2026 season refresh

The ESPN draft is verified complete. The current-season export is generated with:

```bash
python3 scripts/refresh_current_season.py 2026
python3 evals/test_current_season.py
```

The updater reads private credentials from the existing ignored configuration. It fetches ESPN league, draft, player metadata, lineups and transactions, verifies 12 reviewed identities and 192 positive auction prices, and reconciles every completed team-week's starter points to its ESPN score. The current scoring period is excluded from completed-game metrics. No champion or final finish is assigned during the season.

The warehouse is backed up before a targeted current-season import. Historical matchup, team, auction, roster and transaction rows are compared before commit. Existing historical season exports are preserved. Public output contains no ESPN account GUIDs or authentication cookies.

The current-season return values are season-to-date. Historical career sidecars and NFL advanced-stat feeds keep their existing coverage; this refresh does not claim to refresh those feeds.
