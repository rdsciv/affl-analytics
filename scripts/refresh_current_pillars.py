"""Export current-season category boxscores for Roto and Teams."""
import json
import sqlite3
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def main():
    year = int(sys.argv[1]) if len(sys.argv) > 1 else 2026
    data = json.loads((ROOT / 'site/data.json').read_text())
    season = data['seasons'][str(year)]
    bundle = json.loads((ROOT / f'site/years/{year}.json').read_text())
    teams = {t['id']: t for t in season['teams']}
    con = sqlite3.connect(f'file:{ROOT / "affl.db"}?mode=ro', uri=True)
    con.row_factory = sqlite3.Row
    stats = {(r['player_id'], r['week']): dict(r) for r in con.execute('SELECT n.*,p.player_id FROM fact_nfl_week n JOIN dim_player p ON p.gsis_id=n.gsis_id WHERE n.season=?', (year,))}
    categories = {'att':'attempts','cmp':'completions','py':'pass_yards','ptd':'pass_tds','car':'carries','ry':'rush_yards','rtd':'rush_tds','rec':'receptions','recy':'rec_yards','retd':'rec_tds'}
    weeks = {}
    for week, games in bundle['weeks'].items():
        out = []
        for game in games:
            record = {'mp':int(week),'tier':game['tier'],'winner':'HOME' if game['home']['pts'] > game['away']['pts'] else 'AWAY' if game['home']['pts'] < game['away']['pts'] else 'TIE'}
            for side in ('home','away'):
                source = game[side]
                team = teams[source['tid']]
                starters, bench = [], []
                for pid, slot, points in source['roster']:
                    meta = bundle['pmeta'].get(str(pid), [f'#{pid}','?',''])
                    player = {'id':pid,'n':meta[0],'p':meta[1],'tm':meta[2],'pt':points,'s':slot,'l':''}
                    nfl = stats.get((pid,int(week)))
                    if nfl:
                        player['st'] = {key:nfl[field] for key,field in categories.items()}
                    (bench if slot in ('BN','IR') else starters).append(player)
                record[side] = {'teamId':team['id'],'ownerId':team['owner'],'teamName':team['name'],'abbrev':team['abbrev'],'total':source['pts'],'benchTotal':round(sum(p['pt'] for p in bench),2),'starters':starters,'bench':bench}
            out.append(record)
        weeks[week] = out
    path = ROOT / f'site/pillars/boxscores/{year}.json'
    path.write_text(json.dumps({'year':year,'weeks':weeks},ensure_ascii=False) + '\n')
    path = ROOT / 'site/pillars/league.json'
    league = json.loads(path.read_text())
    canonical = {'m01':'m07','m03':'m08','m20':'m10'}
    names = {name.casefold():canonical.get(mid,mid) for mid,name in data['members'].items()}
    latest = {}
    for source in sorted((ROOT / 'data').glob('league_*.json')):
        raw = json.loads(source.read_text())
        if isinstance(raw,list): raw=raw[0]
        for member in raw.get('members',[]):
            latest[member['id']] = ' '.join((member.get('firstName','')+' '+member.get('lastName','')).split()).casefold()
    ids = {guid:names[name] for guid,name in latest.items()}
    def scrub(value):
        if isinstance(value,str): return ids.get(value,value)
        if isinstance(value,list): return [scrub(item) for item in value]
        if isinstance(value,dict): return {ids.get(key,key):scrub(item) for key,item in value.items()}
        return value
    league = scrub(league)
    previous_seasons = {str(s['year']):s for s in league['seasons']}
    league['seasons'] = previous_seasons
    season_teams = []
    for team in teams.values():
        row = {'teamId':team['id'],'ownerId':team['owner'],'teamName':team['name'],'abbrev':team['abbrev'],'logo':team['logo'],'wins':team['wins'],'losses':team['losses'],'ties':team['ties'],'pf':team['pf'],'pa':team['pa'],'weeks':len(weeks),'ppg':team['avgPts'],'regWins':team['wins'],'regLosses':team['losses'],'regTies':team['ties'],'finalRank':None,'madePlayoffs':None,'powerWins':team['allplayW'],'powerLosses':team['allplayL'],'powerPct':team['allplayW']/max(1,team['allplayW']+team['allplayL']),'regPowerPct':team['allplayW']/max(1,team['allplayW']+team['allplayL'])}
        season_teams.append(row)
    league['seasons'][str(year)] = {'year':year,'nTeams':12,'regWeeks':len(weeks),'draftType':'auction','startingSlots':bundle['slots'],'avgScore':round(sum(t['pf'] for t in teams.values())/(12*len(weeks)),2),'teams':season_teams,'champion':None,'runnerUp':None,'third':None,'sacko':None,'regSeasonChamp':None,'status':'in_progress'}
    meta = league['meta']
    meta['seasons'] = sorted(int(y) for y in league['seasons'])
    meta['lastSeason'],meta['nSeasons'] = year,len(meta['seasons'])
    owners = {owner['id']:owner for owner in league['owners']}
    for team in teams.values():
        owner = owners.setdefault(team['owner'],{'id':team['owner'],'name':data['members'][team['owner']],'teamNames':[],'seasonsPlayed':[],'seasons':[]})
        owner['seasonsPlayed'] = sorted(set(owner.get('seasonsPlayed',[])+[year]))
        owner['nSeasons'] = len(owner['seasonsPlayed'])
        owner['seasons'] = [s for s in owner.get('seasons',[]) if s.get('year')!=year]+[{'year':year,**next(t for t in season_teams if t['teamId']==team['id'])}]
    league['owners'] = list(owners.values())
    meta['nOwners'] = len(owners)
    league['seasons'] = sorted(league['seasons'].values(),key=lambda s:s['year'])
    path.write_text(json.dumps(league,ensure_ascii=False)+'\n')
    print(f'Category pillars: {len(weeks)} weeks, {sum(len(g) for g in weeks.values())} games, 12 teams')


if __name__ == '__main__':
    main()
