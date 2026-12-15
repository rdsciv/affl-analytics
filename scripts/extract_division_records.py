"""Build career division records and playoff byes for the AFFL History Book."""
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SITE = ROOT / 'site'
NAME_ALIASES = {'christopher zweifel': 'chris zweifel'}


def owner_key(name):
    name = re.sub(r'\s+', ' ', name).strip().casefold()
    return NAME_ALIASES.get(name, name)


def main():
    history = json.loads((SITE / 'history-franchises.json').read_text())
    by_name = {owner_key(f['ownerName']): f['owner'] for f in history['franchises']}
    if len(by_name) != len(history['franchises']):
        raise ValueError('History franchise owner names are not unique')

    stats = {}
    seasons = sorted((ROOT / 'data').glob('league_*.json'))
    for path in seasons:
        league = json.loads(path.read_text())
        year = league['seasonId']
        playoff_count = league.get('settings', {}).get('scheduleSettings', {}).get('playoffTeamCount', 0)
        members = {m['id']: owner_key(' '.join((m.get('firstName', '') + ' ' + m.get('lastName', '')).split()))
                   for m in league.get('members', [])}
        for team in league.get('teams', []):
            owners = team.get('owners', [])
            name = members.get(owners[0]) if owners else None
            if name not in by_name:
                raise ValueError(f'No canonical franchise for {year} owner')
            owner = by_name[name]
            record = team.get('record', {}).get('division', {})
            row = stats.setdefault(owner, {
                'owner': owner,
                'ownerName': next(f['ownerName'] for f in history['franchises'] if f['owner'] == owner),
                'divisionWins': 0, 'divisionLosses': 0, 'divisionTies': 0,
                'playoffByes': 0, 'byeYears': [],
            })
            row['divisionWins'] += record.get('wins', 0)
            row['divisionLosses'] += record.get('losses', 0)
            row['divisionTies'] += record.get('ties', 0)
            if playoff_count == 6 and team.get('playoffSeed') in (1, 2):
                row['playoffByes'] += 1
                row['byeYears'].append(year)

    missing = set(by_name.values()) - set(stats)
    if missing:
        raise ValueError(f'History franchises missing from ESPN archive: {sorted(missing)}')
    output = {
        'throughYear': max(json.loads(p.read_text())['seasonId'] for p in seasons),
        'note': 'BYEs count seeds 1–2 in six-team playoffs. The 2026 regular season is complete through Week 14; Fat Cats and Feelers earned the first-round byes.',
        'franchises': sorted(stats.values(), key=lambda f: f['ownerName'].casefold()),
    }
    (SITE / 'division_records.json').write_text(json.dumps(output, ensure_ascii=False, indent=2) + '\n')
    print(f"Wrote {len(output['franchises'])} franchise records through {output['throughYear']}")


if __name__ == '__main__':
    main()
