"""Refresh the drafted current season without rebuilding historical exports."""
import contextlib
import io
import json
import shutil
import sqlite3
import sys
import tempfile
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
import fetch
import process
import process_seasons
import build_db


def write(path, value):
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2) + '\n')


def update_warehouse(year, season, members, active, league, data, output):
    database = ROOT / 'affl.db'
    stamp = datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%SZ')
    with sqlite3.connect(database) as connection:
        assert connection.execute('PRAGMA integrity_check').fetchone()[0] == 'ok'
        with sqlite3.connect(str(database) + f'.before-{year}-{stamp}.bak') as backup:
            connection.backup(backup)
        historical_tables = ('dim_team', 'fact_matchup', 'fact_draft_pick', 'fact_roster_week', 'fact_transaction')
        before = {t: connection.execute(f'SELECT * FROM {t} WHERE season < ?', (year,)).fetchall() for t in historical_tables}
        old_data, old_site = build_db.DATA, build_db.SITE
        build_db.DATA, build_db.SITE = str(data), str(output)
        try:
            core = dict(season)
            core['regWeeks'] = list(range(1, league['settings']['scheduleSettings']['matchupPeriodCount'] + 1))
            build_db.load_seasons_and_teams(connection, {'members': members, 'activeOwners': active, 'seasons': {str(year): core}})
            box = json.loads((data / f'box_{year}.json').read_text())
            for pid, values in box['players'].items():
                connection.execute('INSERT INTO dim_player(player_id,name,position) VALUES (?,?,?) ON CONFLICT(player_id) DO UPDATE SET name=excluded.name,position=excluded.position', (int(pid), values[0], values[1]))
                connection.execute('INSERT OR REPLACE INTO player_season(season,player_id,nfl_team) VALUES (?,?,?)', (year, int(pid), values[2]))
            connection.execute('DELETE FROM fact_roster_week WHERE season=?', (year,))
            for week, games in box['weeks'].items():
                for game in games:
                    for side in ('home', 'away'):
                        team = game[side]
                        connection.executemany('INSERT OR REPLACE INTO fact_roster_week(season,week,team_id,player_id,slot,points,started) VALUES (?,?,?,?,?,?,?)', [(year, int(week), team['tid'], pid, slot, points, int(slot not in ('BN', 'IR'))) for pid, slot, points in team['roster']])
            build_db.load_drafts(connection, [year])
            build_db.import_matchups_season(connection, year)
            connection.execute('DELETE FROM fact_transaction WHERE season=?', (year,))
            build_db.load_transactions(connection, [year])
            connection.execute('DELETE FROM fact_trade_item WHERE trade_id IN (SELECT trade_id FROM fact_trade WHERE season=?)', (year,))
            connection.execute('DELETE FROM fact_trade WHERE season=?', (year,))
            build_db.load_trades(connection, [year])
            for rule in league['settings']['scoringSettings']['scoringItems']:
                connection.execute('INSERT OR REPLACE INTO dim_scoring(season,stat_id,stat_name,points) VALUES (?,?,?,?)', (year, rule['statId'], build_db.STAT_NAMES.get(rule['statId']), rule.get('points', 0)))
            for table in historical_tables:
                assert before[table] == connection.execute(f'SELECT * FROM {table} WHERE season < ?', (year,)).fetchall(), f'Historical change in {table}'
            assert connection.execute('PRAGMA integrity_check').fetchone()[0] == 'ok'
        finally:
            build_db.DATA, build_db.SITE = old_data, old_site


def main():
    year = int(sys.argv[1]) if len(sys.argv) > 1 else datetime.now().year
    league = fetch.get(fetch.url_for(year, ['mTeam', 'mSettings', 'mStandings', 'mMatchup', 'mDraftDetail']))
    assert league and league['seasonId'] == year
    assert league.get('draftDetail', {}).get('drafted'), 'League has not drafted'
    assert len(league['teams']) == 12, 'Review changed league membership'
    current = league['status']['currentMatchupPeriod']
    completed = min(current - 1, league['status']['finalScoringPeriod'])
    # ESPN's live ranks are not final finishes or championship credit.
    for team in league['teams']:
        team['rankCalculatedFinal'] = None
        team['rankFinal'] = None
    league['schedule'] = [g for g in league['schedule'] if g['matchupPeriodId'] <= completed]
    original = json.loads((ROOT / 'site/data.json').read_text())
    canonical = {'m01': 'm07', 'm03': 'm08', 'm20': 'm10'}
    names = {name.casefold(): canonical.get(mid, mid) for mid, name in original['members'].items()}
    owner_by_guid = {}
    for member in league['members']:
        name = ' '.join((member.get('firstName', '') + ' ' + member.get('lastName', '')).split())
        assert name.casefold() in names, 'Unreviewed ESPN member identity; review mapping first'
        owner_by_guid[member['id']] = names[name.casefold()]
    with tempfile.TemporaryDirectory(prefix='affl-refresh-') as temporary:
        stage = Path(temporary)
        data = stage / 'data'
        output = stage / 'site'
        data.mkdir()
        (output / 'years').mkdir(parents=True)
        for source in (ROOT / 'data').iterdir():
            if source.is_file() and not source.name.endswith(f'_{year}.json'):
                (data / source.name).symlink_to(source)
        write(data / f'league_{year}.json', league)
        write(data / f'settings_{year}.json', league)
        fetch.DATA = str(data)
        fetch.MAX_WEEK = completed
        fetch.fetch_draft(year)
        fetch.fetch_box_year(year)
        fetch.MAX_WEEK = current
        fetch.fetch_tx_year(year)
        transaction_path = data / f'tx_{year}.json'
        transactions = json.loads(transaction_path.read_text())
        transactions['tx'] = [t for t in transactions['tx']
                              if t['type'] not in ('WAIVER', 'FREEAGENT')
                              or t.get('status') == 'EXECUTED']
        write(transaction_path, transactions)
        pool_url = f'{fetch.BASE}/seasons/{year}/players?view=players_wl'
        request = urllib.request.Request(pool_url, headers={'Cookie': fetch.COOKIE, 'Accept': 'application/json', 'User-Agent': 'Mozilla/5.0'})
        with urllib.request.urlopen(request, timeout=60) as response:
            pool = json.load(response)
        assert isinstance(pool, list), 'ESPN player metadata unavailable'
        write(data / f'player_pool_{year}.json', pool)
        process.DATA_DIR = str(data)
        process.OUT = str(output / 'data.json')
        with contextlib.redirect_stdout(io.StringIO()):
            process.main()
        generated = json.loads((output / 'data.json').read_text())
        all_guids = set()
        for file in data.glob('league_*.json'):
            all_guids.update(m['id'] for m in process.load_season(file).get('members', []))
        transient = {guid: 'm%02d' % i for i, guid in enumerate(sorted(all_guids), 1)}
        remap = {transient[guid]: owner for guid, owner in owner_by_guid.items()}
        season = generated['seasons'][str(year)]
        for team in season['teams']:
            team['owner'] = remap[team['owner']]
            team['owners'] = [remap[o] for o in team['owners']]
            previous = [t for s in original['seasons'].values() for t in s['teams'] if canonical.get(t['owner'], t['owner']) == team['owner'] and t.get('logo')]
            if not team['logo'] and previous:
                team['logo'] = previous[-1]['logo']
        season['champion'] = season['runnerUp'] = None
        season['status'] = 'in_progress'
        season['completedThroughWeek'] = completed
        season['updatedAt'] = datetime.now(timezone.utc).isoformat()
        process_seasons.DATA = str(data)
        process_seasons.SITE = str(output)
        process_seasons.YEARS_DIR = str(output / 'years')
        info = process_seasons.process_year(year, league, season['teams'])
        bundle = json.loads((output / f'years/{year}.json').read_text())
        picks = json.loads((data / f'draft_{year}.json').read_text())['picks']
        assert not info['unnamedPicks'], f"Unresolved draft metadata: {info['unnamedPicks']}"
        assert len(picks) == 192 and all(p['bid'] > 0 for p in picks)
        assert len({p['overall'] for p in picks}) == len(picks)
        assert len(bundle['weeks']) == completed
        for week, games in bundle['weeks'].items():
            expected = {t['id'] for t in season['teams']}
            if int(week) == max(season['regWeeks']) + 1 and season['playoffTeams'] == 6:
                expected -= {t['id'] for t in season['teams'] if t.get('playoffSeed') in (1, 2)}
            actual = [game[side]['tid'] for game in games for side in ('home', 'away')]
            assert len(actual) == len(expected) and set(actual) == expected, f'Incomplete week {week}'
            for game in games:
                for side in ('home', 'away'):
                    roster = game[side]['roster']
                    assert len({p[0] for p in roster}) == len(roster)
                    actual = sum(p[2] for p in roster if p[1] not in ('BN', 'IR'))
                    assert abs(actual - game[side]['pts']) < .11, f'Lineup mismatch week {week}'
        serialized = json.dumps([season, bundle])
        assert not __import__('re').search(r'\{[0-9a-fA-F]{8}-[0-9a-fA-F-]{27,}\}', serialized)
        original['seasons'][str(year)] = season
        original['latest'] = year
        original['activeOwners'] = sorted({t['owner'] for t in season['teams']})
        manifest = json.loads((ROOT / 'site/index_years.json').read_text())
        manifest['years'] = [m for m in manifest['years'] if m['year'] != year] + [info]
        manifest['years'].sort(key=lambda m: m['year'])
        update_warehouse(year, season, original['members'], original['activeOwners'], league, data, output)
        # Save private primary evidence before publishing its derived season bundle.
        for kind in ('league', 'settings', 'draft', 'box', 'tx', 'player_pool'):
            shutil.copy2(data / f'{kind}_{year}.json', ROOT / f'data/{kind}_{year}.json')
        write(ROOT / 'site/data.json', original)
        shutil.copy2(output / f'years/{year}.json', ROOT / f'site/years/{year}.json')
        write(ROOT / 'site/index_years.json', manifest)
        print(json.dumps({'season': year, 'completedThroughWeek': completed, **info}))


if __name__ == '__main__':
    main()
