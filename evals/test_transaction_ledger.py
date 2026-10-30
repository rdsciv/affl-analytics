"""Verify complete event coverage without conflating requests with completed moves."""
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
raw = {}
for file in sorted((ROOT / 'data/tx_raw').glob('2026_*.json')):
    for event in json.loads(file.read_text()).get('transactions', []):
        if event.get('id') is not None:
            raw[str(event['id'])] = event
public = json.loads((ROOT / 'site/transactions_2026.json').read_text())
events = public['events']
assert len(events) == len(raw) == len({e['id'] for e in events})
assert public['counts']['total'] == len(events)
assert sum(public['counts']['types'].values()) == len(events)
assert sum(public['counts']['statuses'].values()) == len(events)
for event in events:
    source = raw[event['id']]
    assert event['status'] == source.get('status')
    assert event['type'] == source.get('type')
    assert len(event['items']) == len(source.get('items') or [])
    assert 'memberId' not in event
assert not re.search(r'\{[0-9A-Fa-f]{8}-[0-9A-Fa-f-]{27,}\}',json.dumps(public))
executed_wire = sum(e['type'] in ('WAIVER','FREEAGENT') and e['status']=='EXECUTED' for e in events)
bundle = json.loads((ROOT / 'site/years/2026.json').read_text())
assert len(bundle['moves']) == executed_wire
assert any(e['type']=='ROSTER' for e in events)
assert any(e['status'] and e['status'].startswith('FAILED') for e in events)
assert any(e['type']=='TRADE_ACCEPT' and e['status'] is None for e in events)
print(f'PASS: all {len(events):,} ESPN event IDs, statuses and item counts preserved; {executed_wire} executed wire moves stay separate; account identifiers excluded')
