"""Check all independent website projections contain real 2026 data."""
import json
import sqlite3
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SITE = ROOT / 'site'


def load(name):
    return json.loads((SITE / name).read_text())


data = load('data.json')
season = data['seasons']['2026']
bundle = load('years/2026.json')
completed = season['completedThroughWeek']
assert 1 <= completed <= 17
assert not season['champion'] and all(t['finalRank'] is None for t in season['teams'])
for key in ('power', 'luckFG', 'luckWeighted', 'scoreWeek', 'draftValue', 'roto', 'custody', 'receivingUsage', 'awards', 'playerWeekNfl', 'playerSeasonXfp', 'skillRadar', 'afflFantasy'):
    assert bundle.get(key), f'Missing current-season metric: {key}'
assert len(bundle['skillRadar']['teams']) == 12
transactions = json.loads((ROOT / 'data/tx_2026.json').read_text())['tx']
executed = [t for t in transactions if t['type'] in ('WAIVER','FREEAGENT')]
assert all(t.get('status') == 'EXECUTED' for t in executed)
assert len(bundle['moves']) == len(executed)
holdout = load('draft_holdout.json')['bySeason']['2026']
assert holdout['nNominated'] == 192 and holdout['spend'] == 2396
assert len(holdout['mekko']) == 8 and holdout['status'] == 'in_progress'
assert all(value is None for value in bundle['trophies'].values())
for name in ('proj.json','waivers.json','moves.json','pos_by_week.json'):
    assert load(name).get('2026'), f'Missing 2026 in {name}'
for name in ('nfl_weeks.json','ngs.json'):
    assert sum(bool(v.get('2026')) for v in load(name).values() if isinstance(v,dict)) > 100, name
assert 2026 in load('savant/meta.json')['seasons']
assert len(load('savant/season_2026.json')) > 400
pillars = load('pillars/boxscores/2026.json')
assert len(pillars['weeks']) == completed
assert any(s['year']==2026 for s in load('pillars/league.json')['seasons'])
for week, game_list in pillars['weeks'].items():
    expected = {t['id'] for t in season['teams']}
    if int(week) == max(season['regWeeks']) + 1 and season['playoffTeams'] == 6:
        expected -= {t['id'] for t in season['teams'] if t.get('playoffSeed') in (1, 2)}
    assert {game[side]['teamId'] for game in game_list for side in ('home', 'away')} == expected
    assert len(game_list) * 2 == len(expected)
    for game in game_list:
        for side in ('home','away'):
            team = game[side]
            assert team['ownerId'].startswith('m')
            assert abs(sum(p['pt'] for p in team['starters'])-team['total']) < .11
for name in ('history.json','history-franchises.json'):
    franchises = load(name)['franchises']
    assert any(f['owner']=='m22' and 2026 in f['years'] for f in franchises)
career = load('affl_career_starts.json')['players']
expected_starts = sum(1 for games in bundle['weeks'].values() for game in games
                      for side in ('home', 'away') for _, slot, _ in game[side]['roster']
                      if slot not in ('BN', 'IR'))
assert sum(p.get('bySeason',{}).get('2026',{}).get('starts',0) for p in career.values()) == expected_starts
with sqlite3.connect(f'file:{ROOT / "affl.db"}?mode=ro',uri=True) as con:
    assert con.execute('PRAGMA integrity_check').fetchone()[0] == 'ok'
    missing = con.execute("SELECT COUNT(*) FROM fact_roster_week r JOIN dim_player p USING(player_id) LEFT JOIN fact_nfl_week n ON n.season=r.season AND n.week=r.week AND n.gsis_id=p.gsis_id WHERE r.season=2026 AND r.started=1 AND p.position IN ('QB','RB','WR','TE') AND r.points<>0 AND n.gsis_id IS NULL").fetchone()[0]
    assert missing == 0, f'{missing} nonzero skill starts lack NFL data'
print('PASS: current-season metrics, NFL/NGS, projections, waivers, career starts, History, Savant and Roto pillars; all starter joins and score totals reconcile')
