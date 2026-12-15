"""Refresh current-season sources and every dependent AFFL website projection."""
import contextlib
import io
import json
import sqlite3
import subprocess
import sys
import tempfile
from concurrent.futures import ThreadPoolExecutor
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
import affl_xfp
import build_db
import compute_eight
import compute_roto
import compute_xtd
import contracts
import export_site
import fetch
import pbp_agg
import process


def run(*arguments):
    subprocess.run([sys.executable, *arguments], cwd=ROOT, check=True)


def current_raw_sources(year):
    league = json.loads((ROOT / f'data/league_{year}.json').read_text())
    current = league['status']['currentMatchupPeriod']
    box_root, tx_root = ROOT / f'data/box_raw/{year}', ROOT / 'data/tx_raw'
    box_root.mkdir(parents=True, exist_ok=True)
    tx_root.mkdir(parents=True, exist_ok=True)
    def capture(week):
        box = fetch.get(fetch.url_for(year,['mMatchup','mMatchupScore'],f'&scoringPeriodId={week}'))
        (box_root / f'w{week}.json').write_text(json.dumps(box))
        tx = fetch.get(fetch.url_for(year,['mTransactions2'],f'&scoringPeriodId={week}'))
        (tx_root / f'{year}_mTransactions2_w{week:02d}.json').write_text(json.dumps(tx))
    with ThreadPoolExecutor(max_workers=4) as pool:
        list(pool.map(capture,range(1,current+1)))
    preseason = fetch.get(fetch.url_for(year,['mTransactions2'],'&scoringPeriodId=0'))
    (tx_root / f'{year}_mTransactions2_w00.json').write_text(json.dumps(preseason))
    def capture_future(week):
        source = fetch.get(fetch.url_for(year,['mTransactions2'],f'&scoringPeriodId={week}'))
        (tx_root / f'{year}_mTransactions2_w{week:02d}.json').write_text(json.dumps(source))
    with ThreadPoolExecutor(max_workers=4) as pool:
        list(pool.map(capture_future,range(current+1,league['status']['finalScoringPeriod']+1)))
    return tx_root


def career_projection(year):
    current = json.loads((ROOT / 'site/data.json').read_text())
    names = {name.casefold(): contracts.OWNER_OF.get(mid, mid) for mid, name in current['members'].items()}
    load = process.load_season
    latest_names = {}
    for source in sorted((ROOT / 'data').glob('league_*.json')):
        for member in load(source).get('members', []):
            latest_names[member['id']] = ' '.join((member.get('firstName', '') + ' ' + member.get('lastName', '')).split()).casefold()
    reviewed = {guid: names[name] for guid, name in latest_names.items()}

    def canonical_source(path):
        league = load(path)
        mapping = {}
        for member in league.get('members', []):
            name = ' '.join((member.get('firstName', '') + ' ' + member.get('lastName', '')).split())
            mapping[member['id']] = reviewed[member['id']]
        league['members'] = [{'id': mid, 'firstName': name, 'lastName': ''} for mid, name in current['members'].items()]
        for team in league.get('teams', []):
            team['owners'] = [mapping[o] for o in team.get('owners', [])]
            if league['seasonId'] == year:
                team['playoffSeed'] = None
        return league

    process.load_season = canonical_source
    with tempfile.TemporaryDirectory() as temporary:
        process.OUT = str(Path(temporary) / 'data.json')
        try:
            with contextlib.redirect_stdout(io.StringIO()):
                process.main()
            generated = json.loads(Path(process.OUT).read_text())
        finally:
            process.load_season = load
            process.OUT = str(ROOT / 'site/data.json')
    for key in ('franchises', 'h2h', 'timeline'):
        current[key] = generated[key]
    active = {t['owner']: t for t in current['seasons'][str(year)]['teams']}
    for franchise in current['franchises']:
        franchise['active'] = franchise['owner'] in active
        if franchise['active']:
            franchise['currentName'] = active[franchise['owner']]['name']
    (ROOT / 'site/data.json').write_text(json.dumps(current, ensure_ascii=False, indent=2) + '\n')


def advanced_warehouse(year):
    con = sqlite3.connect(ROOT / 'affl.db')
    con.row_factory = sqlite3.Row
    con.executescript((ROOT / 'scripts/advanced_views.sql').read_text())
    with con:
        build_db.upsert_roster_players(con, year)
        build_db.fix_huntley_gsis(con)
        build_db.load_nfl_weeks(con, [year])
        build_db.load_player_season_points(con, [year])
        contracts.apply_owners(con)
        path, status = compute_xtd.ensure_pbp(year)
        if path is None:
            raise RuntimeError(status)
        aggregates = pbp_agg.aggregate_pbp(path)
        assert aggregates, 'No current-season play-by-play aggregates'
        columns = list(aggregates[0])
        con.execute('DELETE FROM fact_pbp_agg WHERE season=?', (year,))
        con.executemany(f"INSERT INTO fact_pbp_agg ({','.join(columns)}) VALUES ({','.join('?' for _ in columns)})", [tuple(r[k] for k in columns) for r in aggregates])
        pbp = {(r['gsis_id'], r['week']): r for r in aggregates}
        rules = affl_xfp.rules_from_rows(con.execute('SELECT stat_id,points FROM dim_scoring WHERE season=?', (year,)))
        grouped = defaultdict(list)
        for row in con.execute('SELECT n.*,p.player_id FROM fact_nfl_week n JOIN dim_player p ON p.gsis_id=n.gsis_id WHERE n.season=? AND p.position IN (\'QB\',\'RB\',\'WR\',\'TE\',\'FB\')', (year,)):
            box = dict(row)
            opportunity = pbp.get((row['gsis_id'], row['week']))
            fp, xfp, fpoe = affl_xfp.week_xfp(box, opportunity, rules, 'FRACTIONAL')
            grouped[row['player_id']].append((box, opportunity, fp, xfp, fpoe))
        starts = {(r[0], r[1]): r[2] for r in con.execute('SELECT player_id,week,MAX(points) FROM fact_roster_week WHERE season=? AND started=1 GROUP BY player_id,week', (year,))}
        con.execute('DELETE FROM fact_player_xfp WHERE season=?', (year,))
        for pid, weeks in grouped.items():
            fp = sum(w[2] for w in weeks)
            valid = [w for w in weeks if w[1] is not None]
            xfp = sum(w[3] for w in valid) if valid else None
            started = [w for w in weeks if (pid, w[0]['week']) in starts]
            started_valid = [w for w in started if w[1] is not None]
            st_fp = sum(starts[(pid,w[0]['week'])] for w in started)
            st_xfp = sum(w[3] for w in started_valid) if started_valid else None
            def mean(key):
                values = [w[0][key] for w in weeks if w[0][key] is not None]
                return sum(values)/len(values) if values else None
            def opportunity_sum(*keys):
                return sum(sum(w[1].get(k) or 0 for k in keys) for w in valid) if valid else None
            xtd = opportunity_sum('pass_xtd','rush_xtd','rec_xtd')
            touchdowns = sum(sum(w[0][k] or 0 for k in ('pass_tds','rush_tds','rec_tds')) for w in weeks)
            targets = sum(w[0]['targets'] or 0 for w in weeks)
            carries = sum(w[0]['carries'] or 0 for w in weeks)
            values = (year,pid,len(weeks),fp,xfp,fp-xfp if xfp is not None else None,fp/len(weeks),xfp/len(weeks) if xfp is not None else None,len(started),st_fp,st_xfp,st_fp-st_xfp if st_xfp is not None else None,mean('wopr'),mean('target_share'),mean('air_yards_share'),opportunity_sum('rz_pass','rz_rush','rz_tgt'),opportunity_sum('gl_pass','gl_rush','gl_tgt'),xtd,touchdowns-xtd if xtd is not None else None,targets,carries,targets+carries)
            con.execute(f"INSERT INTO fact_player_xfp VALUES ({','.join('?' for _ in values)})", values)
            con.execute('INSERT OR REPLACE INTO fact_player_season_points(season,player_id,total_points,is_computed) VALUES (?,?,?,1)', (year,pid,round(fp,1)))
        contracts.load_player_week_par(con, year)
        compute_roto.compute_all(con, [year])
        assert con.execute('PRAGMA integrity_check').fetchone()[0] == 'ok'
    export_site.export_year(con, year)
    bundle_path = ROOT / f'site/years/{year}.json'
    bundle = json.loads(bundle_path.read_text())
    export_site.patch_player_pbp(con, bundle, year)
    bundle['skillRadar'] = export_site.skill_radar_payload(con, year)
    bundle['afflFantasy'] = export_site.affl_fantasy_payload(con, year)
    bundle['trophies'] = {k: None for k in bundle['trophies']}
    bundle['seasonStatus'] = 'in_progress'
    bundle_path.write_text(json.dumps(bundle, ensure_ascii=False) + '\n')
    export_site.write_roto_career(con)
    compute_eight.write_miles(con)
    # Enrich current-season bios without clearing previously reviewed sidecars.
    bio_path = ROOT / 'site/player_bio.json'
    bio = json.loads(bio_path.read_text())
    for pid, row in build_db.iter_roster_by_espn(year):
        if pid not in grouped:
            continue
        record = bio.setdefault(str(pid), {})
        record.setdefault('birth', row.get('birth_date') or None)
        record.setdefault('college', row.get('college') or None)
        record.setdefault('nflByYear', {})[str(year)] = row.get('team')
        if row.get('age'):
            record.setdefault('ageByYear', {})[str(year)] = float(row['age'])
        if row.get('draft_number'):
            pick = int(float(row['draft_number']))
            record['draftPick'] = pick
            record['draftRound'] = compute_eight._draft_round(pick)
            record['draftTeam'] = row.get('draft_club') or None
            entry = row.get('entry_year') or row.get('rookie_year')
            record['draftYear'] = int(float(entry)) if entry else None
    bio_path.write_text(json.dumps(bio, ensure_ascii=False) + '\n')
    manifest_path = ROOT / 'site/index_years.json'
    manifest = json.loads(manifest_path.read_text())
    for entry in manifest['years']:
        if entry['year'] == year:
            entry['tx'] = len(bundle['moves'])
            entry['kb'] = round(bundle_path.stat().st_size / 1024, 1)
    manifest_path.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + '\n')
    con.close()
    print(f'Advanced metrics: {len(grouped)} NFL player seasons; {len(aggregates)} play-by-play player weeks')


def main():
    year = int(sys.argv[1]) if len(sys.argv) > 1 else 2026
    print(fetch.fetch_nflverse(year), flush=True)
    run('scripts/refresh_current_season.py', str(year))
    career_projection(year)
    advanced_warehouse(year)
    current_raw_sources(year)
    run('scripts/export_transaction_ledger.py')
    run('scripts/extract_nfl_career.py', '--refresh-ngs')
    for script in ('export_savant.py', 'scripts/extract_yoff.py', 'scripts/extract_moves.py', 'scripts/compute_milestones_elo.py', 'scripts/compute_team_activity.py', 'scripts/refresh_current_pillars.py', 'scripts/refresh_derived_sidecars.py', 'scripts/extract_division_records.py', 'scripts/refresh_draft_holdout.py', 'scripts/extract_espn_proj.py', 'scripts/extract_waivers.py', 'scripts/fetch_player_overview.py', 'scripts/fetch_injuries.py', 'scripts/fetch_college_stats.py'):
        run(script)
    import os
    subprocess.run([sys.executable,'scripts/build_activity.py'],cwd=ROOT,check=True,env={**os.environ,'AFFL_TX_RAW':str(ROOT/'data/tx_raw')})
    run('evals/test_current_season.py')
    run('evals/test_transaction_ledger.py')


if __name__ == '__main__':
    main()
