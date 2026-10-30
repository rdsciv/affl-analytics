# 2026 season refresh

## Full website refresh

```bash
python3 scripts/refresh_full_site.py 2026
python3 evals/test_full_2026_site.py
```

This refresh includes the ESPN season, current NFL weekly statistics and player identities, play-by-play aggregates, expected points and touchdowns, draft PAR, custody PAR, Roto and skill radar, NFL/NGS player logs, Savant, projections, waiver outcomes, transaction activity, career starts and franchise totals, Elo, milestones, positional weekly trends, and the independent Roto category pillars. Current injuries, depth charts, player overviews and rookie college context are refreshed from their configured sources.

The 2026 season-to-date Wrapped is available, with champion and final-finish fields unset. Completed historical recaps remain available.

Only ESPN `EXECUTED` waiver/free-agent events count as acquisitions. Failed, canceled and pending claims remain in the waiver-activity source and never receive acquired-player production credit.

The complete Front Office ledger is exported by `scripts/export_transaction_ledger.py` to `site/transactions_2026.json`. It retains all ESPN event IDs, event types, statuses, player actions, lineup-slot changes, dates, bids and exact related-event references across every 2026 scoring-period bucket. Account identifiers are excluded. Unknown statuses and missing player lists remain explicitly unknown. `evals/test_transaction_ledger.py` reconciles every public event to its private source and checks that executed acquisitions remain separate.

Verified source boundaries on October 29, 2026: ESPN completed results and NFL statistics through Week 7; Week 8 ESPN projections and transaction status are available. All 84 completed team-week starter totals reconcile to ESPN. All nonzero skill-player starts join to NFL weekly statistics.

Spotrac returned no usable 2026 cap rows across its 32 team pages. Current-year cap values remain unavailable. The explicitly labeled 2025-only imported scheme/compare panels retain their source year; they are not relabeled as 2026 evidence.

## Core season refresh

The ESPN draft is verified complete. The current-season export is generated with:

```bash
python3 scripts/refresh_current_season.py 2026
python3 evals/test_current_season.py
```

The updater reads private credentials from the existing ignored configuration. It fetches ESPN league, draft, player metadata, lineups and transactions, verifies 12 reviewed identities and 192 positive auction prices, and reconciles every completed team-week's starter points to its ESPN score. The current scoring period is excluded from completed-game metrics. No champion or final finish is assigned during the season.

The warehouse is backed up before a targeted current-season import. Historical matchup, team, auction, roster and transaction rows are compared before commit. Existing historical season exports are preserved. Public output contains no ESPN account GUIDs or authentication cookies.

The core-only command does not rebuild the independent advanced and career projections. Use the full website command for a complete refresh.
