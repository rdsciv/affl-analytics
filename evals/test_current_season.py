"""Release checks for the live 2026 season and historical preservation."""
import json
import re
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
data = json.loads((ROOT / 'site/data.json').read_text())
baseline = json.loads(subprocess.check_output(['git', 'show', 'origin/main:site/data.json'], cwd=ROOT))
for year, season in baseline['seasons'].items():
    if int(year) < 2026:
        assert data['seasons'][year] == season, f'Historical season changed: {year}'
season = data['seasons']['2026']
bundle = json.loads((ROOT / 'site/years/2026.json').read_text())
assert season['champion'] is None and season['runnerUp'] is None
assert len(season['teams']) == 12
assert len({t['owner'] for t in season['teams']}) == 12
assert not {'m01', 'm03', 'm20'} & {t['owner'] for t in season['teams']}
assert data['latest'] == 2026
assert len(bundle['draft']['board']) == 192
for week, games in bundle['weeks'].items():
    assert int(week) <= season['completedThroughWeek']
    expected = {t['id'] for t in season['teams']}
    if int(week) == max(season['regWeeks']) + 1 and season['playoffTeams'] == 6:
        expected -= {t['id'] for t in season['teams'] if t.get('playoffSeed') in (1, 2)}
    teams = []
    for game in games:
        for side in ('home', 'away'):
            team = game[side]
            teams.append(team['tid'])
            points = sum(p[2] for p in team['roster'] if p[1] not in ('BN', 'IR'))
            assert abs(points - team['pts']) < .11
    assert len(teams) == len(expected) and set(teams) == expected
assert not re.search(r'\{[0-9a-fA-F]{8}-[0-9a-fA-F-]{27,}\}', json.dumps([data, bundle]))
print(f"PASS: 12 identities, 192 auction picks, {len(bundle['weeks'])} completed weeks; all historical season exports unchanged; starter scores match ESPN; no account GUIDs")
