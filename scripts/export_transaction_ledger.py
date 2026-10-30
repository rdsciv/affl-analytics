"""Export every retained 2026 ESPN transaction event, including unsuccessful claims."""
import json
import re
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def build(year=2026):
    data = json.loads((ROOT / 'site/data.json').read_text())
    teams = {t['id']: t for t in data['seasons'][str(year)]['teams']}
    bundle = json.loads((ROOT / f'site/years/{year}.json').read_text())
    names = {int(pid): p[0] for pid, p in bundle['pmeta'].items()}
    for player in json.loads((ROOT / f'data/player_pool_{year}.json').read_text()):
        names.setdefault(player['id'], player.get('fullName') or f"#{player['id']}")
    events = {}
    files = sorted((ROOT / 'data/tx_raw').glob(f'{year}_mTransactions2_w*.json'))
    if not files:
        raise ValueError('Raw ESPN transaction evidence is unavailable')
    for path in files:
        source = json.loads(path.read_text())
        if source.get('seasonId') != year:
            raise ValueError(f'Wrong source season: {path.name}')
        for event in source.get('transactions', []):
            if event.get('id') is not None:
                events[str(event['id'])] = event
    def items(raw):
        output = []
        for item in raw:
            pid = item.get('playerId')
            output.append({'playerId': pid, 'player': names.get(pid, f'#{pid}') if pid is not None else None,
                           'action': item.get('type'), 'fromTeamId': item.get('fromTeamId'),
                           'toTeamId': item.get('toTeamId'), 'fromSlot': item.get('fromLineupSlotId'),
                           'toSlot': item.get('toLineupSlotId'), 'amount': item.get('amount'),
                           'overallPick': item.get('overallPickNumber') or None})
        return output
    rows = []
    for event_id, event in events.items():
        related = events.get(str(event.get('relatedTransactionId')))
        rows.append({'id': event_id, 'type': event.get('type'), 'status': event.get('status'),
                     'teamId': event.get('teamId'), 'week': event.get('scoringPeriodId'),
                     'date': event.get('proposedDate'), 'processedDate': event.get('processDate'),
                     'bid': event.get('bidAmount'), 'relatedId': str(event['relatedTransactionId']) if event.get('relatedTransactionId') is not None else None,
                     'items': items(event.get('items') or []),
                     'relatedItems': items(related.get('items') or []) if related and not event.get('items') else []})
    rows.sort(key=lambda row: (row['date'] or 0, row['id']), reverse=True)
    result = {'season': year, 'generatedAt': datetime.now(timezone.utc).isoformat(),
              'source': 'ESPN mTransactions2; deduplicated by transaction ID across requested scoring periods',
              'note': 'Includes lineup changes, draft picks, proposals, decisions, and all claim statuses. Only EXECUTED acquisitions count as completed roster moves. Missing statuses and event items remain missing; related proposal items are labeled separately.',
              'counts': {'total': len(rows), 'types': dict(Counter(r['type'] for r in rows)),
                         'statuses': dict(Counter(r['status'] or 'NOT_SUPPLIED' for r in rows))},
              'teams': [{'id': t['id'], 'name': t['name']} for t in teams.values()], 'events': rows}
    assert len(rows) == len({r['id'] for r in rows})
    assert not re.search(r'\{[0-9A-Fa-f]{8}-[0-9A-Fa-f-]{27,}\}', json.dumps(result))
    return result


def main():
    result = build()
    (ROOT / 'site/transactions_2026.json').write_text(json.dumps(result, ensure_ascii=False) + '\n')
    print(json.dumps(result['counts']))


if __name__ == '__main__':
    main()
