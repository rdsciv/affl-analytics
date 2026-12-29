const STAMP = new URL(document.currentScript.src).search;   // same version as the page, so data and code always match
/* Season, Rivalry, Players, Lab and Finder pages, and the player profile. Loads after wheel.js. */
const SPOTS = ['QB', 'RB', 'WR', 'TE', 'FLEX', 'DST', 'K'];
const TONE = { QB: 'af-g1', RB: 'af-g2', WR: 'af-g3', TE: 'af-g4', FLEX: 'af-g1', DST: 'af-g2', K: 'af-g3' };
const BENCH = 0, STARTED = 1;

/* ---------- data, loaded when a page first needs it ---------- */
const files = new Map();
function need(name) {
  const hit = files.get(name);
  if (hit) return hit.data;
  const entry = { data: null }; files.set(name, entry);
  fetch(name + '.json' + STAMP).then((response) => { if (!response.ok) throw new Error(name + ' ' + response.status); return response.json(); })
    .then((data) => { entry.data = (SHAPE[name.split('/')[0]] || ((x) => x))(data); })
    .catch((error) => { console.error(error); entry.data = { failed: true }; })
    .then(() => { redraw(); if (profile.pid) drawProfile(); });
  return null;
}
const SHAPE = {
  teams: (raw) => {
    const rows = raw.rows.map(([season, week, tier, owner, opp, pts, opts, won, best, ...spots]) => ({ season, week, tier, owner, opp, pts, opts, won, best, spots: spots.length ? Object.fromEntries(raw.spots.map((spot, i) => [spot, spots[i]])) : null, reg: week <= raw.regWeeks[season] }));
    const byWeek = new Map(); rows.forEach((row) => { const key = row.season + '|' + row.week; if (!byWeek.has(key)) byWeek.set(key, []); byWeek.get(key).push(row); });
    rows.forEach((row) => { const field = byWeek.get(row.season + '|' + row.week); row.beat = field.filter((other) => other.pts < row.pts).length; row.field = field.length - 1; });
    /* a playoff round ran two weeks in 2014-2016. rows keeps one row a game, with the round's score; weeks has one row a week, each pointing at its game */
    const halves = new Map(raw.doubles.map(([season, week, owner, ...pts]) => [season + '|' + week + '|' + owner, pts])); const half = (row, owner) => halves.get(row.season + '|' + row.week + '|' + owner);
    rows.forEach((row) => { row.game = row; row.split = half(row, row.owner) || null; });
    const weeks = rows.flatMap((row) => (row.split ? row.split.map((pts, i) => ({ ...row, week: row.week + i, pts, opts: half(row, row.opp)[i] })) : row));
    const last = new Map(); raw.teams.forEach(([season, owner, name]) => { const old = last.get(owner); if (!old || season >= old.season) last.set(owner, { season, name }); });
    return { rows, weeks, stats: raw.stats, managers: new Map(raw.names), last };
  },
  players: (raw) => {
    const players = raw.players.map(([pid, name, pos, gsis, college, photo, pfr, born]) => ({ pid, name, pos, gsis, college, photo, pfr, born }));
    const rows = raw.rows.map(([who, season, week, owner, status, pts, ideal, opp, club, how]) => ({ who: players[who], season, week, owner, status, pts, ideal, opp, club, how }));
    const byPid = new Map(players.map((player) => [player.pid, player])); const byGsis = new Map(players.filter((player) => player.gsis).map((player) => [player.gsis, player]));
    const log = new Map(); rows.forEach((row) => { if (!log.has(row.who)) log.set(row.who, []); log.get(row.who).push(row); });
    return { players, rows, byPid, byGsis, log };
  },
  draft: (raw) => ({ weeks: raw.weeks, rate: raw.rate, rows: raw.rows.map(([season, owner, pid, name, pos, club, order, bid, pts, above, usual, kept]) => ({ season, owner, pid, name, pos, club, order, bid, pts, above, usual, kept, value: above - usual })) }),
  playoffs: (raw) => {
    const seasons = Object.entries(raw).map(([season, item]) => ({ ...item, season: Number(season), seed: new Map(item.seeds.map(([owner, seed]) => [owner, seed])), finish: new Map(item.seeds.map(([owner, , finish]) => [owner, finish])) })); const games = [];
    seasons.forEach((item) => {
      item.rounds.forEach((round) => { round.games = round.games.map(([a, pa, b, pb, won]) => ({ season: item.season, week: round.week, weeks: round.weeks || 1, round: round.name, a, pa, b, pb, won, lost: won === a ? b : a, high: Math.max(pa, pb), low: Math.min(pa, pb) })); games.push(...round.games); });
      const last = item.rounds[item.rounds.length - 1]; item.final = last && last.name === 'Final' ? last.games[0] : null;
    });
    return { seasons, games, bySeason: new Map(seasons.map((item) => [item.season, item])) };
  },
  nfl: (raw) => {
    const players = raw.players.map(([gsis, name, pos, club, ngs, more]) => ({ gsis, name, pos, club, ngs, weeks: [], sum: { sq: 0, ...more } }));
    raw.rows.forEach((values) => {
      const player = players[values[0]]; const week = {};
      raw.fields.forEach((field, i) => { week[field] = values[i]; }); player.weeks.push(week);
      raw.fields.slice(3).forEach((field) => { player.sum[field] = (player.sum[field] || 0) + week[field]; }); player.sum.sq += week.pts * week.pts;
    });
    players.forEach((player) => { player.games = player.weeks.filter((week) => week.snaps > 0 || week.tgt + week.car + week.att > 0).length; });
    rankAll(players);
    return { players, byGsis: new Map(players.map((player) => [player.gsis, player])), weeks: Math.max(...players.flatMap((player) => player.weeks.map((week) => week.week))) };
  },
  lineups: (raw) => Object.entries(raw).flatMap(([pos, { cols, rows }]) => rows.map((values) => { const sum = Object.fromEntries(cols.map((col, i) => [col, values[i]])); return { pos, season: sum.season, owner: sum.owner, starts: sum.starts, games: sum.games, sum }; })),
  athletes: (raw) => {
    const all = new Map(Object.entries(raw).map(([gsis, [pos, ht, wt, forty, jump, broad, cone, shuttle, year, round, pick, born, page, share, shareYear, broke]]) => [gsis, { pos, ht, wt, forty, jump, broad, cone, shuttle, year, round, pick, born, page, share, shareYear, broke }]));
    return { all, at: (pos) => [...all.values()].filter((body) => body.pos === pos) };
  },
};
const SKILLS = ['QB', 'RB', 'WR', 'TE'];
const rankAll = (players) => SKILLS.forEach((pos) => players.filter((player) => player.pos === pos).sort((a, b) => b.sum.pts - a.sum.pts).forEach((player, i) => { player.rank = i + 1; }));
const T = () => need('teams'); const D = () => need('draft'); const B = () => need('playoffs'); const R = () => need('players'); const A = () => need('athletes'); const LINES = () => need('lineups'); const N = (span) => (span === ALL ? career() : need('nfl/' + span));
/* every season's NFL file added together, one row per player */
let careers = null;
function career() {
  if (careers) return careers;
  const parts = M.seasons.map((season) => need('nfl/' + season)); if (lost(...parts)) return { failed: true }; if (parts.some((part) => !part)) return null;
  const all = new Map();
  parts.forEach((part, i) => part.players.forEach((player) => {
    if (!all.has(player.gsis)) all.set(player.gsis, { gsis: player.gsis, ngs: {}, weeks: [], sum: {}, games: 0, years: [] });
    const row = all.get(player.gsis); Object.assign(row, { name: player.name, pos: player.pos, club: player.club }); row.games += player.games; row.years.push({ season: M.seasons[i], pos: player.pos, rank: player.rank, pts: player.sum.pts, games: player.games });
    for (const key in player.sum) row.sum[key] = (row.sum[key] || 0) + player.sum[key];
  }));
  const players = [...all.values()]; rankAll(players);
  careers = { players, byGsis: all, weeks: total(parts, (part) => part.weeks) }; return careers;
}
const lost = (...sets) => sets.some((set) => set && set.failed);
const teamName = (owner) => { if (M.byOwner.has(owner)) return nameOf(owner); const t = T(); return t && t.last.get(owner) ? t.last.get(owner).name : owner; };
const avg = (list) => (list.length ? list.reduce((a, b) => a + b, 0) / list.length : NaN);
const total = (list, pick) => Math.round(1e6 * list.reduce((a, b) => a + pick(b), 0)) / 1e6;   // so 651.5 rounds the same way whatever order it was added in
const ratio = (a, b) => (b ? a / b : NaN);
const p0 = (value) => (Number.isFinite(value) ? Math.round(100 * value) + '%' : '\u2014');
const n1 = (value, digits = 1) => (Number.isFinite(value) ? num(value, digits) : '\u2014');
const plus = (value, digits = 1) => { if (!Number.isFinite(value)) return '\u2014'; const text = num(Math.abs(value), digits); return (Number(text.replace(/,/g, '')) === 0 ? '' : value > 0 ? '+' : '\u2212') + text; };
const CLUBS = { ARI: 'Cardinals', ATL: 'Falcons', BAL: 'Ravens', BUF: 'Bills', CAR: 'Panthers', CHI: 'Bears', CIN: 'Bengals', CLE: 'Browns', DAL: 'Cowboys', DEN: 'Broncos', DET: 'Lions', GB: 'Packers', HOU: 'Texans', IND: 'Colts', JAX: 'Jaguars', KC: 'Chiefs', LA: 'Rams', LAC: 'Chargers', LV: 'Raiders', MIA: 'Dolphins', MIN: 'Vikings', NE: 'Patriots', NO: 'Saints', NYG: 'Giants', NYJ: 'Jets', PHI: 'Eagles', PIT: 'Steelers', SEA: 'Seahawks', SF: '49ers', TB: 'Buccaneers', TEN: 'Titans', WAS: 'Commanders' };
const weeksIn = (game) => (game.split ? game.split.length : 1);
const weekName = (game) => (game.split ? 'Weeks ' + game.week + '\u2013' + (game.week + game.split.length - 1) : 'Week ' + game.week);
const plural = (n, word) => num(n) + ' ' + word + (n === 1 ? '' : 's');
const posName = (pos) => (pos === 'DST' ? 'D/ST' : pos === 'FLEX' ? 'Flex' : pos);

function playerButton(pid, name) {
  const button = html('button', 'af-link', name); button.type = 'button';
  button.addEventListener('click', (event) => { event.stopPropagation(); openProfile(pid); });
  return button;
}
function say(...parts) { $('take').replaceChildren(...parts.map((part) => (Array.isArray(part) ? html('b', '', part[0]) : part))); }
function waiting(id, ...sets) {
  const el = $(id);
  if (lost(...sets)) { el.replaceChildren(html('p', 'af-msg', 'Failed to load')); return true; }
  if (sets.some((set) => !set)) { el.replaceChildren(html('p', 'af-msg', 'Loading\u2026')); return true; }
  return false;
}
function chips(label, options, value, pick) {
  const group = html('div', 'af-chips'); group.setAttribute('role', 'group'); group.setAttribute('aria-label', label);
  options.forEach(([key, text]) => { const chip = html('button', 'af-chip', text); chip.type = 'button'; chip.setAttribute('aria-pressed', String(key === value)); chip.addEventListener('click', () => pick(key)); group.append(chip); });
  return group;
}
function panel(title, note, ...content) {
  const box = html('div', 'af-panel'); const head = html('div', 'af-panel-head'); head.append(html('h2', 'af-panel-name', title)); if (note) head.append(html('span', 'af-small', note));
  box.append(head, ...content); return box;
}
/* sortable table. columns: {key, head, tip, value(row) for sorting, cell(row) text or node, left} */
function grid(columns, rows, sort, resort, opts = {}) {
  const wrap = html('div', 'af-scroll'); const tableEl = html('table', 'af-table af-pin'); const head = html('tr');
  columns.forEach((col) => {
    const th = html('th', col.left ? 'is-left' : ''); th.scope = 'col';
    if (col.value && resort) {
      const button = html('button', 'af-sort', col.head); button.type = 'button'; if (col.tip) button.title = col.tip;
      const on = sort.key === col.key; th.setAttribute('aria-sort', on ? (sort.down ? 'descending' : 'ascending') : 'none');
      if (on) button.append(html('span', '', sort.down ? ' \u2193' : ' \u2191'));
      button.addEventListener('click', () => resort({ key: col.key, down: on ? !sort.down : !col.low })); th.append(button);
    } else { th.textContent = col.head; if (col.tip) th.title = col.tip; }
    head.append(th);
  });
  const thead = html('thead'); thead.append(head); const body = html('tbody');
  rows.forEach((row) => {
    const tr = html('tr', opts.mark && opts.mark(row) ? 'is-on' : '');
    columns.forEach((col) => { const td = html('td', col.left ? 'is-left' : ''); const cell = col.cell(row); if (cell instanceof Node) td.append(cell); else td.textContent = cell; tr.append(td); });
    body.append(tr);
  });
  tableEl.append(thead, body); wrap.append(tableEl); return wrap;
}
function sorted(rows, columns, sort) {
  const col = columns.find((item) => item.key === sort.key); const sign = sort.down ? -1 : 1;
  return rows.slice().sort((a, b) => { const x = col.value(a); const y = col.value(b); const bad = (v) => v === null || v === undefined || Number.isNaN(v); if (bad(x) || bad(y)) return bad(x) - bad(y); return sign * (typeof x === 'string' ? x.localeCompare(y) : x - y); });
}
function teamCell(owner) {
  const button = html('button', 'af-teamlink'); button.type = 'button'; button.append(...(logoOf(owner) ? [logoImg(owner, 'af-logo-s')] : []), html('span', '', teamName(owner)));
  button.addEventListener('click', () => setTeam(owner)); return button;
}
/* simple ranked bars: items {label (node or text), sub, value, text, cls} */
function bars(items, empty = 'Nothing to list.', full = 0) {   // full: the value of a whole bar, else the biggest one
  const list = html('div', 'af-board');
  if (!items.length) { list.append(html('p', 'af-msg', empty)); return list; }
  const peak = full || Math.max(...items.map((item) => item.value), 1e-9);
  items.forEach((item) => {
    const row = html('div', 'af-player ' + (item.cls || 'af-g4')); const label = html('div', 'af-pname'); label.append(item.label); if (item.sub) label.append(html('span', 'af-psub', '  ' + item.sub));
    const track = html('div', 'af-track'); const fill = html('span', 'af-fill'); fill.style.width = Math.max(0, 100 * item.value / peak) + '%'; track.append(fill);
    const count = html('div', 'af-pcount'); count.append(html('b', '', item.text), item.more ? ' ' + item.more : '');
    row.append(label, count, track); list.append(row);
  });
  return list;
}

/* ---------- Season ---------- */
const seasonState = { sort: { key: 'power', down: true }, spot: 'TOTAL', radar: 'nfl', run: false };
function standings(span) {
  const rows = T().rows.filter((row) => inSpan(row.season, span) && row.reg);
  return teamsIn(span).map((owner) => {
    const mine = rows.filter((row) => row.owner === owner).sort((a, b) => a.week - b.week); const pts = mine.map((row) => row.pts);
    const real = mine.filter((row) => row.pts !== row.opts);
    const wins = mine.filter((row) => row.won).length;
    return { owner, wins, losses: mine.length - wins, pf: total(mine, (row) => row.pts), power: ratio(total(mine, (row) => row.beat), total(mine, (row) => row.field)), seasons: new Set(mine.map((row) => row.season)).size,
      lucky: real.filter((row) => row.won && row.beat * 2 < row.field).length, unlucky: real.filter((row) => !row.won && row.beat * 2 >= row.field).length,
      lineup: ratio(total(mine, (row) => row.pts), total(mine, (row) => row.best)), form: avg(pts.slice(-4)) - avg(pts), weeks: mine.length };
  }).map((row) => ({ ...row, luck: row.lucky - row.unlucky }));
}
const COUNTED = new Set(['Pass yds', 'Pass TD', 'Rush yds', 'Rush TD', 'Rec yds', 'Rec TD', 'Catches']);   // totals, so all seasons together compare them by the week
const RADAR = {
  nfl: [['Pass yds', (s) => s.payd, 0], ['Pass TD', (s) => s.patd, 0], ['Comp %', (s) => ratio(100 * s.cmp, s.att), 0, '%'], ['Rush yds', (s) => s.ruyd, 0], ['Rush TD', (s) => s.rutd, 0], ['Yds/carry', (s) => ratio(s.ruyd, s.car), 1], ['Rec yds', (s) => s.recyd, 0], ['Rec TD', (s) => s.rectd, 0], ['Catches', (s) => s.rec, 0], ['Yds/catch', (s) => ratio(s.recyd, s.rec), 1]],
  spots: SPOTS.map((spot) => [posName(spot), (s) => s[spot], 1]),
};
function radarData(span, kind) {
  const owners = teamsIn(span); const t = T();
  const source = (owner) => {
    if (kind !== 'nfl') return Object.fromEntries(SPOTS.map((spot) => [spot, avg(t.rows.filter((row) => inSpan(row.season, span) && row.reg && row.owner === owner && row.spots).map((row) => row.spots[spot]))]));
    const sum = {}; M.seasons.filter((season) => inSpan(season, span) && t.stats[season][owner]).forEach((season) => { const year = t.stats[season][owner]; for (const key in year) sum[key] = (sum[key] || 0) + year[key]; }); return sum;
  };
  const values = new Map(owners.map((owner) => { const s = source(owner); const weeks = t.rows.filter((row) => inSpan(row.season, span) && row.reg && row.owner === owner).length; return [owner, RADAR[kind].map((axis) => { const value = axis[1](s); return span === ALL && kind === 'nfl' && COUNTED.has(axis[0]) ? { value: value / weeks, sum: value } : { value }; })]; }));
  const n = owners.length;
  return new Map(owners.map((owner) => [owner, values.get(owner).map(({ value, sum }, i) => { const field = owners.map((other) => values.get(other)[i].value); const above = field.filter((x) => x > value).length; const level = field.filter((x) => x === value).length; return { value, sum, rank: above + 1, score: (n - above - (level - 1) / 2) / n }; })]));
}
function radar(axes, points, size, labels) {
  const pad = labels ? 62 : 6; const r = size / 2 - (labels ? 34 : 6); const cx = size / 2 + (labels ? pad - 34 : 0); const cy = size / 2; const w = size + (labels ? 2 * (pad - 34) : 0);
  const at = (i, k) => { const a = 2 * Math.PI * i / axes.length; return [cx + r * k * Math.sin(a), cy - r * k * Math.cos(a)]; };
  const path = (k) => 'M' + axes.map((_, i) => at(i, typeof k === 'number' ? k : k[i]).map((v) => v.toFixed(1)).join(',')).join('L') + 'Z';
  const root = svg('svg', { class: 'af-radar', viewBox: '0 0 ' + w + ' ' + size, role: 'img', 'aria-label': axes.map((axis, i) => axis[0] + ' ranked ' + points[i].rank).join(', ') });
  [1 / 3, 2 / 3, 1].forEach((k) => svg('path', { class: 'af-rring', d: path(k) }, root));
  axes.forEach((_, i) => { const [x, y] = at(i, 1); svg('line', { class: 'af-rring', x1: cx, y1: cy, x2: x, y2: y }, root); });
  svg('path', { class: 'af-rshape', d: path(points.map((point) => point.score)) }, root);
  if (labels) axes.forEach((axis, i) => { const [x, y] = at(i, 1.1); const s = Math.sin(2 * Math.PI * i / axes.length); svg('text', { class: 'af-rlabel', x, y: y + 4, 'text-anchor': Math.abs(s) < 0.1 ? 'middle' : s > 0 ? 'start' : 'end' }, root).textContent = axis[0]; });
  return root;
}
function drawSeason() {
  if (waiting('season-body', T())) { $('take').textContent = '\u2014'; return; }
  const season = state.season; const table = standings(season); const byPower = table.slice().sort((a, b) => b.power - a.power);
  if (inLeague()) {
    const luck = Math.max(...table.map((row) => row.luck)); const lucky = table.filter((row) => row.luck === luck);
    say([teamName(byPower[0].owner)], ' had the ' + (everySeason() ? 'best regular season record against the whole field ' + spanIn() : 'strongest ' + season + ' regular season') + ', beating ', [p0(byPower[0].power)], ' of all possible opponents. ', [lucky.length === 1 ? teamName(lucky[0].owner) : num(lucky.length) + ' teams'], lucky.length === 1 ? ' had the best schedule luck, at ' : ' shared the best schedule luck, at ', [plus(luck, 0)], '.');
  } else {
    const me = table.find((row) => row.owner === state.team); const rank = 1 + table.filter((row) => row.power > me.power + 1e-9).length;
    say('Against every opponent every week, this team would have won ', [p0(me.power)], ' of its ' + (everySeason() ? 'regular season games ' + spanIn() : season + ' games') + ', ', [ordinal(rank) + ' of ' + table.length], '. Its schedule luck was ', [plus(me.luck, 0) || '0'], '.');
  }
  const cols = [
    { key: 'team', head: 'Team', left: true, low: true, value: (r) => teamName(r.owner), cell: (r) => teamCell(r.owner) },
    ...(everySeason() ? [{ key: 'seasons', head: 'Seasons', value: (r) => r.seasons, cell: (r) => num(r.seasons) }] : []),
    { key: 'wins', head: 'Record', value: (r) => r.wins + r.pf / 1e6, cell: (r) => r.wins + '-' + r.losses },
    ...(everySeason() ? [{ key: 'rate', head: 'Win %', value: (r) => r.wins / r.weeks, cell: (r) => p0(r.wins / r.weeks) }] : []),
    { key: 'pf', head: 'Points', value: (r) => r.pf, cell: (r) => num(r.pf) },
    ...(everySeason() ? [{ key: 'ppg', head: 'Pts/Wk', tip: 'Points a week', value: (r) => r.pf / r.weeks, cell: (r) => num(r.pf / r.weeks, 1) }] : []),
    { key: 'power', head: 'Power', tip: 'Share of games won if every team played every other team each week', value: (r) => r.power, cell: (r) => p0(r.power) },
    { key: 'luck', head: 'Luck', tip: 'Lucky wins minus unlucky losses', value: (r) => r.luck, cell: (r) => plus(r.luck, 0) },
    { key: 'lineup', head: 'Lineup', tip: 'Points scored out of the best lineup the roster allowed', value: (r) => r.lineup, cell: (r) => p0(r.lineup) },
    { key: 'form', head: 'Last 4', tip: 'Average of the last four regular season weeks against the season average', value: (r) => r.form, cell: (r) => plus(r.form) },
  ].filter((col) => col.key !== 'form' || !everySeason());
  if (!cols.some((col) => col.key === seasonState.sort.key)) seasonState.sort = { key: 'power', down: true };
  const power = panel('Power, luck and lineups', (everySeason() ? 'Every regular season ' + spanIn() + ' added together. Power' : 'Regular season. Power') + ' replays every week against all other teams. A lucky win came from a bottom-half score, an unlucky loss from a top-half score. Lineup is the share of the best possible points.',
    grid(cols, sorted(table, cols, seasonState.sort), seasonState.sort, (sort) => { seasonState.sort = sort; redraw(); }, { mark: (r) => r.owner === state.team }));

  /* heatmap: one column a week, or one a season when all are together; each on its own, or added up from left to right */
  const whole = everySeason(); const all = T().rows.filter((row) => inSpan(row.season) && row.spots); const colOf = (row) => (whole ? row.season : row.week); const heads = [...new Set(all.map(colOf))].sort((a, b) => a - b);
  const spot = seasonState.spot; const run = seasonState.run; const value = (row) => (spot === 'TOTAL' ? row.pts : row.spots[spot]); const from = spot === 'TOTAL' ? '' : ' from ' + (spot === 'FLEX' ? 'the flex' : P[spot].many);
  const lines = teamsIn(season).map((owner) => {
    const rows = all.filter((row) => row.owner === owner); let sum = 0;
    return { owner, sum: total(rows, value), mean: avg(rows.map(value)), cells: heads.map((col) => { const here = rows.filter((row) => colOf(row) === col); if (!here.length) return null; const points = total(here, value); sum += points; return { owner, col, rows: here, points, show: run ? sum : points / here.length }; }) };
  }).sort((a, b) => (run ? b.sum - a.sum : b.mean - a.mean));
  const scaleOf = (cells, trim) => { const field = cells.filter(Boolean).map((cell) => cell.show).sort((a, b) => a - b); return [field[Math.floor(field.length * trim)], field[Math.floor(field.length * (1 - trim) - 1e-9)]]; };
  const shared = scaleOf(lines.flatMap((item) => item.cells), 0.03); const scales = heads.map((_, i) => (run ? scaleOf(lines.map((item) => item.cells[i]), 0) : shared));   /* running totals grow, so each column is shaded on its own */
  const line = html('p', 'af-small af-heatline'); line.setAttribute('aria-live', 'polite');
  const tell = (cell, i) => {
    const row = cell.rows[0]; const name = teamName(cell.owner);
    if (run) { const field = lines.map((item) => item.cells[i]).filter(Boolean); line.textContent = 'Through ' + (whole ? cell.col : 'Week ' + cell.col) + ': ' + name + ' had ' + num(cell.show, 1) + ' points' + from + ', ' + ordinal(1 + field.filter((other) => other.show > cell.show + 1e-9).length) + ' of ' + field.length + '.'; }
    else if (whole) line.textContent = cell.col + ': ' + name + ' got ' + num(cell.points) + ' points' + from + ' in ' + plural(cell.rows.length, 'week') + ', ' + num(cell.show, 1) + ' a week.';
    else line.textContent = 'Week ' + row.week + ': ' + name + ' got ' + num(cell.show, 1) + from + (row.opp ? '. ' + (row.won ? 'Beat ' : 'Lost to ') + teamName(row.opp) + ', ' + num(row.pts, 1) + ' to ' + num(row.opts, 1) + '.' : '. Bye week.');
  };
  line.textContent = run ? 'Point at or tap a cell for the total and its rank to that point.' : whole ? 'Point at or tap a season for its total.' : 'Point at or tap a week for the matchup. Bold weeks were wins.';
  const wrap = html('div', 'af-scroll'); const heat = html('table', 'af-table af-heat ' + (TONE[spot] || 'af-g4')); const hr = html('tr'); hr.append(html('th', 'is-left', 'Team'), ...heads.map((col) => html('th', '', String(col))), ...(whole && !run ? [html('th', '', 'Total')] : []), html('th', '', 'Avg'));
  const thead = html('thead'); thead.append(hr); const body = html('tbody');
  lines.forEach(({ owner, cells, sum, mean }) => {
    const tr = html('tr', owner === state.team ? 'is-on' : ''); const th = html('th', 'is-left'); th.scope = 'row'; th.append(teamCell(owner)); tr.append(th);
    cells.forEach((cell, i) => {
      const td = html('td');
      if (cell) {
        const [low, high] = scales[i]; const k = Math.max(0, Math.min(1, (cell.show - low) / (high - low || 1))); const box = html('button', 'af-cell' + (!whole && !run && cell.rows[0].won ? ' is-won' : ''), num(cell.show)); box.type = 'button';
        box.style.setProperty('--k', Math.round(4 + 66 * k) + '%'); ['pointerenter', 'focus', 'click'].forEach((type) => box.addEventListener(type, () => tell(cell, i))); td.append(box);
      } else td.textContent = '\u2014';
      tr.append(td);
    });
    if (whole && !run) tr.append(html('td', 'is-avg', num(sum)));
    tr.append(html('td', 'is-avg', num(mean, 1))); body.append(tr);
  });
  heat.append(thead, body); wrap.append(heat);
  const heatPanel = panel(whole ? 'Every season, by position' : 'Every week, by position', (run ? 'Points added up from left to right. Darker is ahead at that point.' : (whole ? 'Points a week each season. ' : '') + 'Darker is more points.') + ' Playoff and consolation weeks included.', chips('Position', [['TOTAL', 'Total'], ...SPOTS.map((s) => [s, posName(s)])], spot, (key) => { seasonState.spot = key; redraw(); }), chips('Points', [[false, whole ? 'Each season' : 'Each week'], [true, 'Running total']], run, (key) => { seasonState.run = key; redraw(); }), wrap, line);

  /* radar */
  const kind = seasonState.radar; const axes = RADAR[kind]; const data = radarData(season, kind); const content = [];
  if (inLeague()) {
    const many = html('div', 'af-many');
    [...data].map(([owner, points]) => ({ owner, points, sum: total(points, (point) => point.score) })).sort((a, b) => b.sum - a.sum).forEach(({ owner, points }) => {
      const card = html('button', 'af-mini'); card.type = 'button'; card.append(radar(axes, points, 150, false), html('span', 'af-mini-name', teamName(owner))); card.addEventListener('click', () => setTeam(owner)); many.append(card);
    });
    content.push(many);
  } else {
    const points = data.get(state.team); const split = html('div', 'af-radarbox'); const list = html('div', 'af-ranks');
    axes.forEach((axis, i) => { const row = html('div', 'af-rankrow'); const name = html('span', '', axis[0]); if (points[i].sum !== undefined) name.append(html('span', 'af-psub', '  ' + num(points[i].sum) + ' in all')); row.append(name, html('b', '', num(points[i].value, points[i].sum === undefined ? axis[2] : 1) + (axis[3] || '')), html('span', 'af-small', ordinal(points[i].rank))); list.append(row); });
    split.append(radar(axes, points, 320, true), list); content.push(split);
  }
  const radarPanel = panel('Skill radar', 'Each spoke is a rank among the ' + data.size + ' teams, and the rim is first place. ' + (kind === 'nfl' ? 'Real NFL stats from started players, regular season' + (whole ? ', by the week so teams with fewer seasons compare fairly.' : '.') : 'Points a week from each lineup spot, regular season.') + (inLeague() ? ' Clockwise from the top: ' + axes.map((axis) => axis[0]).join(', ') + '. Pick a team for the numbers.' : ''),
    chips('Radar', [['nfl', 'NFL stats'], ['spots', 'Lineup spots']], kind, (key) => { seasonState.radar = key; redraw(); }), ...content);
  $('season-body').replaceChildren(power, heatPanel, radarPanel);
}

/* ---------- Points flow ---------- */
const HOWS = [{ name: 'Drafted', cls: 'af-g4' }, { name: 'Traded for', cls: 'af-g3' }, { name: 'Picked up', cls: 'af-g1' }];
const LINEUP = ['QB', 'RB', 'WR', 'TE', 'DST', 'K'];
const flow = { bars: 'how', how: null, pos: null, was: null };   // how and pos: what the last column is ranked by
const flowHit = (item) => (flow.how === null || item.how === flow.how) && (flow.pos === null || item.pos === flow.pos);
const flowPicked = () => flow.how !== null || flow.pos !== null;
function sourceName(how, pos) { const who = pos === null ? 'players' : pos === 'DST' ? 'D/STs' : P[pos].many; return how === null ? who : how === 0 ? 'drafted ' + who : how === 1 ? who + ' acquired by trade' : who + ' picked up'; }
/* picking the same thing again clears it. The last column slides from its old order to the new one. */
function pickFlow(part, key) {
  flow[part] = flow[part] === key ? null : key; const was = flow.was; const held = document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.node : ''; redraw();
  if (held) { const node = document.querySelector('.af-sankey [data-node="' + held + '"]'); if (node) { node.focus({ preventScroll: true }); if (flow[part] === null) node.dispatchEvent(new Event('blur')); } }
  if (!was || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  document.querySelectorAll('.af-sankey [data-leaf]').forEach((node) => { const y = was.get(node.dataset.leaf); const now = flow.was.get(node.dataset.leaf); if (y !== undefined && Math.abs(y - now) > 1) node.animate([{ transform: 'translateY(' + (y - now) + 'px)' }, { transform: 'none' }], { duration: 380, easing: 'cubic-bezier(.2,.7,.2,1)' }); });
  document.querySelectorAll('.af-sankey .af-late').forEach((el) => el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 420, easing: 'ease-in' }));
}
/* three columns: how acquired, position, then teams (league) or players (one team). Ribbons keep the acquisition color all the way across. */
function sankey(cells, leaves, width, line, idle) {
  const streams = cells.filter((cell) => cell.pts > 0);
  const small = width < 640; const drawn = total(streams, (item) => item.pts); const sum = total(cells, (item) => item.pts); const nodeW = small ? 10 : 14; const left = small ? 0 : 128; const right = small ? 128 : 252; const gap = small ? 23 : 12;
  const cols = [HOWS.map((how, i) => ({ key: i, name: how.name, cls: how.cls, items: streams.filter((item) => item.how === i) })), LINEUP.map((pos) => ({ key: pos, name: posName(pos), items: streams.filter((item) => item.pos === pos) })), leaves.map((leaf) => ({ ...leaf, items: streams.filter((item) => item.leaf === leaf.key && flowHit(item)) }))].map((col, c) => col.filter((node) => node.items.length || (c === 2 && inLeague())));
  const H = Math.max(560, cols[2].length * (small ? 42 : 29)); const k = (H - 16 - gap * (Math.max(...cols.map((col) => col.length)) - 1)) / drawn; const xs = [left, left + (width - left - right - nodeW) * 0.48, width - right - nodeW];
  cols.forEach((col, c) => { const used = total(col, (node) => total(node.items, (item) => item.pts)) * k; const space = col.length > 1 ? Math.min(34, (H - 16 - used) / (col.length - 1)) : 0; let y = 8 + (H - 16 - used - space * (col.length - 1)) / 2; col.forEach((node) => { node.pts = total(cells.filter((item) => (c === 0 ? item.how : c === 1 ? item.pos : item.leaf) === node.key && (c < 2 || flowHit(item))), (item) => item.pts); node.x = xs[c]; node.y = y; node.h = total(node.items, (item) => item.pts) * k; y += node.h + space; }); });
  const root = svg('svg', { class: 'af-sankey', viewBox: '0 0 ' + width + ' ' + H, role: 'group', 'aria-label': 'Points by how each player was acquired, his position and ' + (inLeague() ? 'team' : 'name') }); const ribbons = svg('g', {}, root); const late = svg('g', { class: 'af-late' }, ribbons); const nodes = svg('g', {}, root); const labels = svg('g', {}, root);
  const share = (pts) => num(pts) + ' points, ' + p0(pts / sum); const paths = [];
  const picked = flowPicked(); const rankSum = total(cells.filter(flowHit), (item) => item.pts); flow.was = new Map(cols[2].map((node) => [String(node.key), node.y]));
  const lit = (wanted) => { const test = wanted || (picked ? flowHit : null); paths.forEach(({ el, item }) => { el.classList.toggle('is-on', Boolean(test && test(item))); el.classList.toggle('is-off', Boolean(test && !test(item))); }); };
  const live = (el, text, test, run) => { ['pointerenter', 'focus', 'click'].forEach((type) => el.addEventListener(type, () => { line.textContent = text; lit(test); })); ['pointerleave', 'blur'].forEach((type) => el.addEventListener(type, () => { lit(null); })); if (run) pressable(el, run); };
  root.addEventListener('pointerleave', () => { line.textContent = idle; });
  const from = new Map(); const slot = (col, node, h) => { const id = col + '|' + node.key; const y = from.has(id) ? from.get(id) : node.y; from.set(id, y + h); return y; };
  if (flow.how !== null) cols[1].forEach((node) => from.set('1out|' + node.key, node.y + total(node.items.filter((item) => item.how < flow.how), (item) => item.pts) * k));
  const ribbon = (a, b, ca, cb, item, text, test) => {
    const h = item.pts * k; const y0 = slot(ca, a, h); const y1 = slot(cb, b, h); const x0 = a.x + nodeW; const x1 = b.x; const mid = (x0 + x1) / 2;
    const el = svg('path', { class: 'af-ribbon ' + HOWS[item.how].cls, d: 'M' + x0 + ',' + y0 + 'C' + mid + ',' + y0 + ' ' + mid + ',' + y1 + ' ' + x1 + ',' + y1 + 'V' + (y1 + h) + 'C' + mid + ',' + (y1 + h) + ' ' + mid + ',' + (y0 + h) + ' ' + x0 + ',' + (y0 + h) + 'Z', tabindex: '0', role: 'img', 'aria-label': text }, cb === '2' ? late : ribbons);
    paths.push({ el, item }); live(el, text, test);
  };
  cols[0].forEach((a) => cols[1].forEach((b) => { const items = a.items.filter((item) => item.pos === b.key); if (!items.length) return; const pts = total(items, (item) => item.pts); ribbon(a, b, '0', '1in', { how: a.key, pos: b.key, pts }, a.name + ' ' + (b.key === 'DST' ? 'D/STs' : P[b.key].many) + ': ' + share(pts) + ' of the total and ' + p0(pts / b.pts) + ' of the position.', (item) => item.how === a.key && item.pos === b.key); }));
  cols[1].forEach((a) => cols[2].forEach((b) => HOWS.forEach((how, h) => { const items = b.items.filter((item) => item.pos === a.key && item.how === h); if (!items.length) return; const pts = total(items, (item) => item.pts); ribbon(a, b, '1out', '2', { how: h, pos: a.key, leaf: b.key, pts }, b.name + ': ' + num(pts) + ' points from ' + (inLeague() ? sourceName(h, a.key) : a.name + ', ' + how.name.toLowerCase()) + ', ' + p0(pts / b.full) + ' of ' + (inLeague() ? 'its' : b.run ? 'his' : 'their') + ' points.', (item) => item.leaf === b.key || (item.leaf === undefined && item.how === h && item.pos === a.key)); })));
  cols.forEach((col, c) => col.forEach((node) => {
    const test = (item) => (c === 0 ? item.how === node.key : c === 1 ? item.pos === node.key : item.leaf === node.key || (item.leaf === undefined && node.items.some((own) => own.how === item.how && own.pos === item.pos)));
    const mix = c === 0 || (c === 2 && flow.how !== null) || !(node.pts > 0) ? '' : ' ' + HOWS.map((how, i) => [how.name.toLowerCase(), total(node.items.filter((item) => item.how === i), (item) => item.pts)]).filter((part) => part[1] > 0).map((part) => p0(part[1] / node.pts) + ' ' + part[0]).join(', ') + '.'; const text = node.name + ': ' + (c === 2 && picked ? num(node.pts) + ' points from ' + sourceName(flow.how, flow.pos) + ', ' + p0(ratio(node.pts, rankSum)) + ' of the ' + (inLeague() ? 'league\u2019s' : 'team\u2019s') + (inLeague() ? ' and ' + p0(node.pts / node.full) + ' of its own total.' : '.') : share(node.pts) + ' of the total.') + mix;
    const end = c === 2; const part = c === 0 ? 'how' : 'pos'; const run = end ? node.run : () => pickFlow(part, node.key); const on = !end && flow[part] === node.key; const before = !small && c === 0; const x = before ? node.x - 9 : node.x + nodeW + (small ? 5 : 7); const y = node.y + node.h / 2;
    const group = svg('g', { class: 'af-snode' + (node.cls ? ' ' + node.cls : '') + (run ? ' is-link' : '') + (on ? ' is-picked' : ''), tabindex: '0', role: run ? 'button' : 'img', 'aria-label': text, ...(end ? { 'data-leaf': node.key } : { 'data-node': part + node.key, 'aria-pressed': String(on) }) }, c === 2 || node.cls ? labels : nodes);
    svg('rect', { class: 'af-sbar', x: node.x, y: node.y, width: nodeW, height: Math.max(1.5, node.h), rx: 2 }, group);
    const two = small && c !== 1 ? true : !end && node.h > 30; const words = svg('text', { x, y: y + (two ? -3 : 4), 'text-anchor': before ? 'end' : 'start' }, group);
    const name = small && node.name.length > 20 ? node.name.slice(0, 18).trim() + '\u2026' : node.name; svg('tspan', { class: 'af-sname' }, words).textContent = name; svg('tspan', two ? { class: 'af-snum', x, dy: small ? 13 : 16 } : { class: 'af-snum', dx: 6 }, words).textContent = end ? num(node.pts) : small && !two ? p0(node.pts / sum) : num(node.pts) + ', ' + p0(node.pts / sum);
    live(group, text, test, run);
  }));
  lit(null);
  return root;
}
function drawFlow() {
  const roster = R(); const t = T(); if (waiting('flow-body', roster, t)) { $('take').textContent = '\u2014'; return; }
  const when = spanIn(); const starts = roster.rows.filter((row) => row.status === STARTED && inSpan(row.season)); const mine = starts.filter((row) => inLeague() || row.owner === state.team); const sum = total(mine, (row) => row.pts);
  const picked = flowPicked(); const hitRow = (row) => flowHit({ how: row.how, pos: row.who.pos }); const source = sourceName(flow.how, flow.pos);
  const from = (rows, how) => total(rows.filter((row) => row.how === how), (row) => row.pts) / total(rows, (row) => row.pts);
  const owners = [...new Set(starts.map((row) => row.owner))].map((owner) => { const rows = starts.filter((row) => row.owner === owner); return { owner, rows, full: total(rows, (row) => row.pts), pts: total(rows.filter(hitRow), (row) => row.pts) }; }).sort((a, b) => b.pts - a.pts);
  const pool = mine.filter(hitRow); const poolPts = total(pool, (row) => row.pts);

  /* leaves: teams, or players with the small ones folded together by position */
  const leaves = []; const leafOf = new Map();
  if (inLeague()) owners.forEach(({ owner, full }) => leaves.push({ key: owner, full, name: teamName(owner), run: M.byOwner.has(owner) ? () => setTeam(owner) : null }));
  else LINEUP.forEach((pos) => {
    const sums = new Map(); pool.filter((row) => row.who.pos === pos).forEach((row) => sums.set(row.who, (sums.get(row.who) || 0) + row.pts)); const ranked = [...sums].sort((a, b) => b[1] - a[1]); const big = ranked.filter(([, pts], i) => pts >= poolPts * 0.02 || (i === 0 && pts > 0)); const rest = ranked.slice(big.length);
    if (rest.length === 1 && rest[0][1] > 0) big.push(rest.pop());
    big.forEach(([player]) => { leaves.push({ key: player.pid, name: player.name, run: () => openProfile(player.pid) }); leafOf.set(player, player.pid); });
    if (rest.length) { leaves.push({ key: 'rest' + pos, name: rest.length + ' other ' + (pos === 'DST' ? 'D/STs' : pos + 's') }); rest.forEach(([player]) => leafOf.set(player, 'rest' + pos)); }
  });
  if (!inLeague()) leaves.forEach((leaf) => { leaf.full = total(mine.filter((row) => leafOf.get(row.who) === leaf.key), (row) => row.pts); });
  const cells = new Map(); mine.forEach((row) => { const leaf = inLeague() ? row.owner : leafOf.get(row.who); const key = row.how + '|' + row.who.pos + '|' + leaf; const cell = cells.get(key) || { how: row.how, pos: row.who.pos, leaf, pts: 0 }; cell.pts += row.pts; cells.set(key, cell); });
  const all = [...cells.values()]; const streams = all.filter((cell) => cell.pts > 0); const lostPts = sum - total(streams, (cell) => cell.pts);

  const pairs = HOWS.flatMap((how, h) => LINEUP.map((pos) => ({ how: h, pos, pts: total(streams.filter((cell) => cell.how === h && cell.pos === pos), (cell) => cell.pts) }))).sort((a, b) => b.pts - a.pts); const top = pairs[0]; const many = HOWS[top.how].name.toLowerCase() + ' ' + (top.pos === 'DST' ? 'D/STs' : P[top.pos].many);
  if (picked && inLeague()) { const best = owners[0]; const worst = owners[owners.length - 1]; if (poolPts > 0) say([teamName(best.owner)], ' got the most points from ', [source], ' ' + when + ', at ', [num(best.pts)], '. The team average was ' + num(poolPts / owners.length) + ', and ' + teamName(worst.owner) + ' got the fewest, ' + num(worst.pts) + '.'); else say('No AFFL team got points from ' + source + ' ' + when + '.'); }
  else if (picked) { const own = owners.find((item) => item.owner === state.team); const place = 1 + owners.filter((item) => item.pts > own.pts).length; say('This team got ', [num(own.pts) + ' points'], ' from ', [source], ' ' + when + ', ', [ordinal(place)], ' of ' + owners.length + ' teams and ' + p0(own.pts / own.full) + ' of its total.'); }
  else if (inLeague()) say('AFFL teams got ', [p0(from(mine, 0))], ' of their starting points ' + when + ' from drafted players, ', [p0(from(mine, 1))], ' from trades and ', [p0(from(mine, 2))], ' from pickups. The biggest stream was ', [many], ', at ' + p0(top.pts / sum) + '.');
  else say('This team got ', [p0(from(mine, 0))], ' of its starting points ' + when + ' from players it drafted, against ', [p0(from(starts, 0))], ' league-wide. Its biggest stream was ', [many], ', at ', [num(top.pts) + ' points'], '.');

  const width = Math.max(300, Math.min(1276, document.querySelector('.af').clientWidth - 42)); const idle = picked ? 'Ranked by points from ' + source + ': ' + num(poolPts) + ' in all, ' + p0(poolPts / sum) + ' of ' + (inLeague() ? 'the league\u2019s' : 'this team\u2019s') + ' points.' : 'Pick a position or a source to rank the ' + (inLeague() ? 'teams' : 'players') + ' by it. Point at or tap any ribbon for its numbers.'; const line = html('p', 'af-small af-heatline', idle); line.setAttribute('aria-live', 'polite');
  const byPos = chips('Rank by position', [[null, 'All positions'], ...LINEUP.map((pos) => [pos, posName(pos)])], flow.pos, (value) => pickFlow('pos', value));
  const byHow = chips('Rank by how acquired', [[null, 'All sources'], ...HOWS.map((how, i) => [i, how.name])], flow.how, (value) => pickFlow('how', value)); HOWS.forEach((how, i) => { const chip = byHow.children[i + 1]; chip.classList.add('af-swatch', how.cls); chip.prepend(html('i')); });
  const chart = panel(inLeague() ? 'Where every point came from' : 'Where this team\u2019s points came from', num(sum) + ' points from starting lineups ' + when + ', playoff and consolation weeks included. Left to right: how the team got the player, his position, ' + (inLeague() ? 'then the team. Pick a position or a source to re-rank the teams by it, or a team for its own diagram.' : 'then the player. Pick a position or a source to re-rank the players, or a name for his profile.') + (lostPts < -0.5 ? ' Streams that netted below zero (' + num(lostPts, 1).replace('-', '\u2212') + ') are not drawn.' : ''), byPos, byHow, sankey(all, leaves, width, line, idle), line);

  /* every team side by side: shares of its total, or, once something is picked, its points from that */
  const byHows = picked ? flow.pos !== null : flow.bars === 'how';
  const kinds = (byHows ? HOWS.map((how, i) => ({ name: how.name, cls: how.cls, i, test: (row) => row.how === i })) : LINEUP.map((pos, i) => ({ name: posName(pos), cls: 'af-s' + i, test: (row) => row.who.pos === pos }))).filter((kind) => !byHows || !picked || flow.how === null || flow.how === kind.i);
  const legend = html('div', 'af-legend'); kinds.forEach((kind) => { const item = html('span', kind.cls); item.append(html('i'), kind.name); legend.append(item); }); const list = html('div', 'af-board');
  const first = flow.bars === 'how' ? 0 : 1; const most = Math.max(1, ...owners.map((item) => item.pts));
  owners.map((item) => ({ ...item, parts: kinds.map((kind) => total(item.rows.filter((row) => kind.test(row) && hitRow(row)), (row) => row.pts) / (picked ? most : item.full)) })).sort((a, b) => (picked ? b.pts - a.pts : b.parts[first] - a.parts[first])).forEach((item) => {
    const label = (part) => (picked ? num(part * most) : p0(part)); const row = html('button', 'af-mixrow'); row.type = 'button'; row.setAttribute('aria-pressed', String(item.owner === state.team)); row.setAttribute('aria-label', teamName(item.owner) + ', ' + num(item.pts) + ' points: ' + kinds.map((kind, i) => kind.name + ' ' + label(item.parts[i])).join(', ')); const bar = html('span', 'af-mix');
    kinds.forEach((kind, i) => { if (!(item.parts[i] > 0)) return; const part = html('span', kind.cls, item.parts[i] >= (picked ? 0.1 : 0.07) ? label(item.parts[i]) : ''); part.style.flexGrow = item.parts[i]; bar.append(part); }); if (picked) bar.style.width = 100 * Math.min(1, total(item.parts, (part) => Math.max(0, part))) + '%';
    row.append(html('span', 'af-teamname', teamName(item.owner)), html('span', 'af-small', num(item.pts) + ' points'), bar); row.addEventListener('click', () => { if (M.byOwner.has(item.owner)) setTeam(item.owner === state.team ? LEAGUE : item.owner); }); list.append(row);
  });
  const mix = picked ? panel('Points from ' + source + ', by team', 'Most to least ' + when + ', split by ' + (byHows ? 'how the team got the player' : 'position') + '.' + (everySeason() ? ' These are totals, so teams with more seasons tend to rank higher.' : '') + ' Pick a team to load its diagram.', legend, list)
    : panel('Every team\u2019s mix', 'Share of starting points ' + when + '. ' + (flow.bars === 'how' ? 'Most reliant on the draft first.' : 'Most reliant on running backs first.') + ' Pick a team to load its diagram.', chips('Split by', [['how', 'How acquired'], ['pos', 'Position']], flow.bars, (value) => { flow.bars = value; redraw(); }), legend, list);
  $('flow-body').replaceChildren(chart, mix);
}

/* ---------- Playoffs ---------- */
const about = (p) => Math.round(p * 20) * 5 + '%';   // to the nearest 5%: the odds are no sharper than that
const score = (v) => num(v, 1);
function matchCard(item, a, b, right, won) {
  const card = html('div', 'af-match'); [a, b].forEach((owner, i) => { const row = html('div', 'af-side2' + (won ? (won === owner ? ' is-won' : ' is-lost') : '') + (owner === state.team ? ' is-mine' : '')); row.append(html('span', 'af-seed', String(item.seed.get(owner))), M.byOwner.has(owner) ? teamCell(owner) : html('span', 'af-teamname', teamName(owner)), html('b', '', right[i])); card.append(row); });
  return card;
}
/* best started scores in bracket games */
function playoffStars(games, limit) {
  const roster = R(); if (!roster || roster.failed) return null;
  const inGame = new Set(games.flatMap((game) => [game.season + '|' + game.week + '|' + game.a, game.season + '|' + game.week + '|' + game.b])); const by = new Map();
  roster.rows.forEach((row) => { if (row.status !== STARTED || !inGame.has(row.season + '|' + row.week + '|' + row.owner) || !(inLeague() || row.owner === state.team)) return; const item = by.get(row.who) || { who: row.who, pts: 0, n: 0, best: 0, owners: new Set() }; item.pts += row.pts; item.n += 1; item.best = Math.max(item.best, row.pts); item.owners.add(row.owner); by.set(row.who, item); });
  return [...by.values()].sort((x, y) => y.pts - x.pts).slice(0, limit);
}
function starsPanel(title, note, games, limit) {
  const list = playoffStars(games, limit); if (!list) return panel(title, note, html('p', 'af-msg', 'Loading\u2026')); 
  return panel(title, note, bars(list.map((item) => ({ label: playerButton(item.who.pid, item.who.name), sub: posName(item.who.pos) + (inLeague() ? ' \u00b7 ' + (item.owners.size > 1 ? plural(item.owners.size, 'AFFL team') : teamName([...item.owners][0])) : ''), value: item.pts, text: score(item.pts), more: 'in ' + plural(item.n, 'game'), cls: TONE[item.who.pos] })), 'Nobody to list.'));
}
function drawPlayoffs() {
  const po = B(); const t = T(); if (waiting('playoffs-body', po, t)) { $('take').textContent = '\u2014'; return; }
  if (everySeason()) { $('through').textContent = 'Every AFFL playoff since ' + po.seasons[0].season + '.' + (po.bySeason.get(M.latest).final ? '' : ' The ' + M.latest + ' bracket is still being played.'); return drawPlayoffHistory(po, t); }
  const item = po.bySeason.get(state.season); const next = item.next; const played = item.rounds.flatMap((round) => round.games); const champ = item.final && item.final.won; const out = []; const mine = !inLeague() && state.team;
  const oddsOf = (game, owner) => (game[0] === owner ? game[2] : 1 - game[2]);

  /* headline */
  if (mine) {
    const seed = item.seed.get(mine); const lost = played.find((game) => game.lost === mine); const coming = next && next.games.find((game) => game.includes(mine));
    if (coming) { const foe = coming[0] === mine ? coming[1] : coming[0]; say('The ' + ordinal(seed) + ' seed ', ['plays ' + teamName(foe)], ' in the ' + next.name.toLowerCase() + ', Week ' + next.week + ', with about a ', [about(oddsOf(coming, mine))], ' chance on season scoring.'); }
    else if (champ === mine) say('This team ', ['won the ' + state.season + ' title'], ' from the ' + ordinal(seed) + ' seed, beating ' + teamName(item.final.lost) + ' ', [score(item.final.high) + ' to ' + score(item.final.low)], ' in the final.');
    else if (lost) say('The ' + ordinal(seed) + ' seed ', ['lost in the ' + lost.round.toLowerCase()], ' to ' + teamName(lost.won) + ', ' + score(lost.high) + ' to ' + score(lost.low) + (item.finish.get(mine) ? ', and finished ' + ordinal(item.finish.get(mine)) : '') + '.');
    else say('This team ', ['missed the ' + state.season + ' playoffs'], ' at ' + ordinal(seed) + (item.finish.get(mine) ? ' and finished ' + ordinal(item.finish.get(mine)) + ' after the consolation games.' : '.'));
  } else if (next) { const lead = item.title.slice().sort((a, b) => b[1] - a[1])[0]; say(...next.games.flatMap((game, i) => [i ? ' and ' : '', [teamName(game[0]) + ' vs ' + teamName(game[1])]]), (next.games.length > 1 ? ' are the ' : ' is the ') + next.name.toLowerCase() + ' in Week ' + next.week + '. On season scoring, ' + teamName(lead[0]) + ' have the best title chance, about ', [about(lead[1])], '.'); }
  else say([teamName(champ)], ' won the ' + state.season + ' title from the ' + ordinal(item.seed.get(champ)) + ' seed, beating ' + teamName(item.final.lost) + ' ', [score(item.final.high) + ' to ' + score(item.final.low)], '.');

  /* bracket */
  const board = html('div', 'af-bracket'); const column = (name, week, ...content) => { const col = html('div', 'af-round'); const head = html('div', 'af-round-head'); head.append(html('h3', '', name), html('span', 'af-small', 'Week ' + week)); col.append(head, ...content); board.append(col); };
  item.rounds.forEach((round) => { const byes = round.bye.length ? [html('p', 'af-small af-byes', 'Bye: ' + round.bye.map((owner) => teamName(owner) + ' (' + item.seed.get(owner) + ')').join(', '))] : []; column(round.name, round.week, ...round.games.map((game) => matchCard(item, game.a, game.b, [score(game.pa), score(game.pb)], game.won)), ...byes); });
  if (next) { column(next.name, next.week, ...next.games.map((game) => matchCard(item, game[0], game[1], [about(game[2]), about(1 - game[2])]))); if (next.name !== 'Final') column('Final', next.week + 1, html('p', 'af-small af-byes', 'The two winners meet for the title.')); }
  if (item.third) { const col = board.lastChild; col.append(html('p', 'af-small af-byes', 'Third place'), matchCard(item, item.third[0], item.third[2], [score(item.third[1]), score(item.third[3])], item.third[4])); }
  out.push(panel(state.season + ' bracket', (champ ? 'Seeds on the left, scores on the right.' : 'Seeds on the left. Scores for finished games, rough win chances for the rest.') + ' Pick a team to follow it.', board));

  /* what is coming */
  if (next) {
    out.push(panel('Title chances', 'From season scoring alone, to the nearest 5%. Since 2014 that has picked late-season winners only a little better than a coin flip, and it knows nothing about injuries or this week\u2019s lineups.', bars(item.title.slice().sort((a, b) => b[1] - a[1]).map(([owner, p]) => ({ label: M.byOwner.has(owner) ? teamCell(owner) : teamName(owner), value: p, text: about(p), cls: owner === state.team ? 'af-g2' : 'af-g4' })))));
    const rows = t.rows.filter((row) => row.season === state.season); const previews = html('div', 'af-two');
    next.games.slice().sort((x, y) => y.includes(state.team) - x.includes(state.team)).forEach(([a, b]) => {
      const of = (owner) => rows.filter((row) => row.owner === owner && row.spots).sort((x, y) => x.week - y.week); const A = of(a); const Z = of(b); const list = html('div', 'af-edges'); const met = t.rows.filter((row) => row.owner === a && row.opp === b); const now = met.filter((row) => row.season === state.season); const wins = met.filter((row) => row.won).length;
      const line = (label, x, y) => { const edge = html('div', 'af-edge'); const tie = Math.abs(x - y) < 0.05; const bar = html('div', 'af-edgebar'); const left = html('span', 'af-edge-a'); const rest = html('span', 'af-edge-b'); left.style.flexGrow = Math.max(0.01, x); rest.style.flexGrow = Math.max(0.01, y); bar.append(left, rest); edge.append(html('span', 'af-edge-n' + (x > y && !tie ? ' is-up' : ''), n1(x)), html('b', '', label), html('span', 'af-edge-n' + (y > x && !tie ? ' is-up' : ''), n1(y)), bar); list.append(edge); };
      const names = html('div', 'af-edge af-edge-top'); names.append(html('b', 'af-edge-l', teamName(a)), html('span', 'af-small', 'vs'), html('b', 'af-edge-r', teamName(b))); list.append(names);
      line('Points a week', avg(A.map((row) => row.pts)), avg(Z.map((row) => row.pts))); line('Last 4 weeks', avg(A.slice(-4).map((row) => row.pts)), avg(Z.slice(-4).map((row) => row.pts))); SPOTS.forEach((spot) => line(posName(spot), avg(A.map((row) => row.spots[spot])), avg(Z.map((row) => row.spots[spot]))));
      const note = (now.length ? 'This season: ' + now.map((row) => 'Week ' + row.week + ', ' + teamName(row.won ? a : b) + ' won ' + score(Math.max(row.pts, row.opts)) + ' to ' + score(Math.min(row.pts, row.opts))).join('; ') + '. ' : 'They have not met this season. ') + (met.length ? 'Since 2014: ' + (wins * 2 === met.length ? 'level at ' + wins + '-' + wins : teamName(wins * 2 > met.length ? a : b) + ' lead ' + Math.max(wins, met.length - wins) + '-' + Math.min(wins, met.length - wins)) + '.' : '');
      previews.append(panel(next.name === 'Final' ? 'The final' : 'Semifinal: ' + item.seed.get(a) + ' vs ' + item.seed.get(b), 'Average started points a week this season. ' + note, list));
    });
    out.push(previews);
  }

  /* seeds against finishes */
  const alive = next ? new Set(next.games.flatMap((game) => [game[0], game[1]])) : new Set(); const season = t.rows.filter((row) => row.season === state.season); const reg = (owner) => avg(season.filter((row) => row.owner === owner && row.reg).map((row) => row.pts)); const post = (owner) => { const list = season.filter((row) => row.owner === owner && !row.reg).map((row) => row.pts); return list.length ? avg(list) : NaN; };
  const table = item.seeds.map(([owner, seed, finish]) => ({ owner, seed, finish, reg: reg(owner), post: post(owner) })).sort((a, b) => (a.finish || a.seed) - (b.finish || b.seed));
  const cols = [{ key: 'team', head: 'Team', left: true, cell: (r) => (M.byOwner.has(r.owner) ? teamCell(r.owner) : teamName(r.owner)) }, { key: 'seed', head: 'Seed', cell: (r) => String(r.seed) }, { key: 'finish', head: 'Finish', cell: (r) => (r.finish ? ordinal(r.finish) : alive.has(r.owner) ? 'Alive' : r.seed <= item.size ? 'Out' : 'Missed') }, { key: 'reg', head: 'Reg.', tip: 'Regular season points a week', cell: (r) => n1(r.reg) }, { key: 'post', head: 'Post', tip: 'Points a week after the regular season, consolation games included', cell: (r) => (Number.isFinite(r.post) ? n1(r.post) : 'Bye') }];
  out.push(panel(champ ? 'Seed and finish' : 'Seeds', 'Points a week in the regular season and after it, consolation games included.', grid(cols, table, {}, null, { mark: (r) => r.owner === state.team })));
  if (!mine || played.some((game) => game.a === mine || game.b === mine)) out.push(starsPanel('Playoff stars', 'Most points started in ' + state.season + ' bracket games.', played, 8));   /* a team on a bye or out of it has none */
  $('playoffs-body').replaceChildren(...out);
}
function drawPlayoffHistory(po, t) {
  const first = po.seasons[0].season; const done = po.seasons.filter((item) => item.final); const mine = !inLeague() && state.team; const out = [];
  const reg = new Map(); t.rows.filter((row) => row.reg).forEach((row) => { const key = row.season + '|' + row.owner; if (!reg.has(key)) reg.set(key, []); reg.get(key).push(row.pts); });
  const owners = [...new Set(po.seasons.flatMap((item) => item.seeds.map((row) => row[0])))];
  const table = owners.map((owner) => {
    const seasons = po.seasons.filter((item) => item.seed.has(owner)); const games = po.games.filter((game) => game.a === owner || game.b === owner); const lift = games.map((game) => (game.a === owner ? game.pa : game.pb) / game.weeks / avg(reg.get(game.season + '|' + owner)) - 1);
    return { owner, seasons: seasons.length, trips: seasons.filter((item) => item.seed.get(owner) <= item.size).length, titles: done.filter((item) => item.final.won === owner).length, finals: done.filter((item) => item.final.won === owner || item.final.lost === owner).length, wins: games.filter((game) => game.won === owner).length, games: games.length, lift: lift.length ? avg(lift) : NaN };
  }).sort((a, b) => b.titles - a.titles || b.finals - a.finals || b.wins - a.wins || b.trips - a.trips);
  const best = table.filter((row) => row.titles === table[0].titles); const top = done.filter((item) => item.seed.get(item.final.won) === 1).length;
  if (mine) { const row = table.find((item) => item.owner === mine); say('Since ' + first + ' this team has ', [plural(row.titles, 'title')], ', ', [plural(row.finals, 'final')], ' and a ', [row.wins + '-' + (row.games - row.wins)], ' playoff record in ' + plural(row.trips, 'trip') + ' over ' + plural(row.seasons, 'season') + '.'); }
  else say(...(best.length > 1 ? [[best.map((row) => teamName(row.owner)).join(' and ')], ' share the most titles since ' + first + ', '] : [[teamName(best[0].owner)], ' have the most titles since ' + first + ', ']), [num(best[0].titles)], best.length > 1 ? ' each. The top seed has won ' : '. The top seed has won ', [top + ' of ' + done.length], '.');

  if (mine) {
    const games = po.games.filter((game) => game.a === mine || game.b === mine).reverse(); const cols = [{ key: 's', head: 'Season', cell: (g) => String(g.season) }, { key: 'r', head: 'Round', left: true, cell: (g) => g.round.replace('finals', 'final') + (g.weeks > 1 ? ', 2 weeks' : '') }, { key: 'w', head: 'Result', cell: (g) => html('b', g.won === mine ? 'is-up' : 'is-down', (g.won === mine ? 'W ' : 'L ') + num(g.a === mine ? g.pa : g.pb) + '-' + num(g.a === mine ? g.pb : g.pa)) }, { key: 'o', head: 'Opponent', left: true, cell: (g) => teamName(g.a === mine ? g.b : g.a) }];
    out.push(panel('Every playoff game', 'Winners bracket only, newest first.' + (games.some((game) => game.weeks > 1) ? ' Rounds in 2014\u201316 ran two weeks.' : ''), games.length ? grid(cols, games, {}, null) : html('p', 'af-msg', 'No playoff games since ' + first + '.')));
  }
  const roll = html('div', 'af-board'); done.slice().reverse().forEach((item) => { const open = M.seasons.includes(item.season); const row = html(open ? 'button' : 'div', 'af-champ' + (item.final.won === state.team ? ' is-mine' : '')); if (open) { row.type = 'button'; row.addEventListener('click', () => { step(); state.season = item.season; redraw(); toTop(); }); }
    const text = html('div'); text.append(html('span', 'af-teamname', teamName(item.final.won)), html('span', 'af-psub', ' ' + ordinal(item.seed.get(item.final.won)) + ' seed. Beat ' + teamName(item.final.lost) + ', ' + num(item.final.high, item.season > 2016 ? 1 : 0) + ' to ' + num(item.final.low, item.season > 2016 ? 1 : 0) + (item.final.weeks > 1 ? ' over two weeks' : '') + '.')); row.append(html('b', '', String(item.season)), ...(logoOf(item.final.won) ? [logoImg(item.final.won, 'af-logo-s')] : [html('span')]), text); roll.append(row); });
  out.push(panel('Champions', 'Pick a season from ' + M.seasons[0] + ' on to open its bracket.', roll));

  const cols = [{ key: 'team', head: 'Team', left: true, low: true, value: (r) => teamName(r.owner), cell: (r) => (M.byOwner.has(r.owner) ? teamCell(r.owner) : teamName(r.owner)) }, { key: 'titles', head: 'Titles', value: (r) => r.titles + r.finals / 100 + r.wins / 1e4, cell: (r) => num(r.titles) }, { key: 'finals', head: 'Finals', value: (r) => r.finals, cell: (r) => num(r.finals) }, { key: 'trips', head: 'Trips', tip: 'Seasons in the winners bracket', value: (r) => r.trips, cell: (r) => r.trips + ' of ' + r.seasons }, { key: 'rec', head: 'Record', tip: 'Winners bracket games', value: (r) => r.wins * 100 - (r.games - r.wins), cell: (r) => (r.games ? r.wins + '-' + (r.games - r.wins) : '\u2014') }, { key: 'lift', head: 'Lift', tip: 'Playoff scores against his own regular season average that year', value: (r) => r.lift, cell: (r) => (Number.isFinite(r.lift) ? plus(100 * r.lift, 0) + '%' : '\u2014') }];
  out.push(panel('Playoff records', 'Winners bracket since ' + first + '. Lift compares a team\u2019s playoff scores, by the week, with its own regular season average that year.', grid(cols, sorted(table, cols, playoffSort.now), playoffSort.now, (sort) => { playoffSort.now = sort; redraw(); }, { mark: (r) => r.owner === state.team })));

  const six = done.filter((item) => item.size === 6); const seeds = [1, 2, 3, 4, 5, 6].map((seed) => { const list = six.map((item) => item.seeds[seed - 1][0]); return { seed, titles: six.filter((item, i) => item.final.won === list[i]).length, finals: six.filter((item, i) => [item.final.won, item.final.lost].includes(list[i])).length, semis: six.filter((item, i) => item.rounds[1].games.some((game) => game.a === list[i] || game.b === list[i])).length }; });
  out.push(panel('Does the seed matter?', 'The ' + six.length + ' finished six-team brackets since ' + six[0].season + '. Seeds 1 and 2 skip the first round.', grid([{ key: 'seed', head: 'Seed', cell: (r) => String(r.seed) }, { key: 'semis', head: 'Semifinals', cell: (r) => num(r.semis) }, { key: 'finals', head: 'Finals', cell: (r) => num(r.finals) }, { key: 'titles', head: 'Titles', cell: (r) => html('b', '', num(r.titles)) }], seeds, {}, null)));

  const recent = po.games.filter((game) => game.season >= 2017 && (!mine || game.a === mine || game.b === mine)); if (recent.length) {
    const say2 = (game) => game.season + ' ' + game.round.toLowerCase().replace('finals', 'final') + ': ' + teamName(game.won) + ' ' + score(game.high) + ', ' + teamName(game.lost) + ' ' + score(game.low); const by = (value) => recent.slice().sort((x, y) => value(y) - value(x))[0]; const marks = [['Highest score', by((g) => g.high), (g) => score(g.high)], ['Closest game', by((g) => g.low - g.high), (g) => 'by ' + score(g.high - g.low)], ['Biggest win', by((g) => g.high - g.low), (g) => 'by ' + score(g.high - g.low)], ['Most points in a loss', by((g) => g.low), (g) => score(g.low)]];
    const box = html('div', 'af-board'); marks.forEach(([label, game, text]) => { const row = html('div', 'af-mark'); row.append(html('span', 'af-teamname', label), html('b', '', text(game)), html('span', 'af-psub', say2(game))); box.append(row); }); out.push(panel('Playoff marks', 'Since 2017. Rounds in 2014\u201316 ran two weeks, so their scores do not compare.', box));
  }
  out.push(starsPanel('Playoff stars', 'Most points started in bracket games since 2018.', po.games.filter((game) => game.season >= M.seasons[0]), 12));
  $('playoffs-body').replaceChildren(...out);
}
const playoffSort = { now: { key: 'titles', down: true } };

/* ---------- Draft ---------- */
const draft = { pos: null, dot: 'RB', by: 'team', sort: { key: 'value', down: true }, more: 20 };
const gain = (v) => plus(Math.round(v), 0); const money = (v) => '$' + num(v);
/* one pick: player, what it cost, what it returned */
function buyRow(pick) {
  const row = html('div', 'af-buy'); const who = html('div', 'af-buy-who'); who.append(playerButton(pick.pid, pick.name), html('span', 'af-psub', posName(pick.pos) + (inLeague() ? ' \u00b7 ' + teamName(pick.owner) : pick.club ? ' \u00b7 ' + pick.club : '') + (everySeason() ? ' \u00b7 ' + pick.season : '')));
  const cost = html('div', 'af-buy-cost'); cost.append(html('b', '', money(pick.bid)), html('span', 'af-psub', num(pick.pts) + ' pts')); row.append(who, cost, html('b', 'af-buy-value ' + (pick.value < 0 ? 'is-down' : 'is-up'), gain(pick.value))); return row;
}
function drawDraft() {
  const d = D(); if (waiting('draft-body', d)) { $('take').textContent = '\u2014'; return; }
  const all = d.rows.filter((row) => inSpan(row.season)); const mine = all.filter((row) => inLeague() || row.owner === state.team); const whole = everySeason();
  const table = teamsIn(state.season).map((owner) => {
    const picks = all.filter((row) => row.owner === owner); const years = [...new Set(picks.map((row) => row.season))].map((season) => ({ season, value: total(picks.filter((row) => row.season === season), (row) => row.value) })).sort((a, b) => b.value - a.value);
    return { owner, picks, years, value: total(picks, (row) => row.value) / years.length, ranked: picks.slice().sort((a, b) => b.value - a.value) };
  }).filter((row) => row.picks.length).sort((a, b) => b.value - a.value);
  const best = mine.slice().sort((a, b) => b.value - a.value); const worst = best.slice().reverse();
  const own = table.find((row) => row.owner === state.team); const lead = whole ? table.find((row) => row.years.length > 2) : table[0];
  if (inLeague()) say([best[0].name], whole ? ' is the best buy since 2018: ' : ' was the steal of the ' + state.season + ' auction: ' + teamName(best[0].owner) + ' paid ', [money(best[0].bid)], (whole ? ' in ' + best[0].season : '') + ' for ', [num(best[0].pts) + ' points'], '. ', [teamName(lead.owner)], whole ? ' have drafted best among teams with three or more auctions.' : ' had the best draft overall.');
  else say(whole ? 'This team\u2019s auctions have returned ' : 'This auction returned ', [gain(own.value) + ' points'], (whole ? ' a year' : '') + ' against their prices, ', [ordinal(1 + table.indexOf(own)) + ' of ' + table.length], '. Best buy: ', [best[0].name], ' at ' + money(best[0].bid) + (whole ? ' in ' + best[0].season : '') + '. Worst: ', [worst[0].name], ' at ' + money(worst[0].bid) + (whole ? ' in ' + worst[0].season : '') + '.');

  /* results by team, bars left or right of par */
  const peak = Math.max(...table.map((row) => Math.abs(row.value)), 1); const list = html('div', 'af-board');
  table.forEach((row, i) => {
    const line = html('button', 'af-result'); line.type = 'button'; line.setAttribute('aria-pressed', String(row.owner === state.team)); const bar = html('span', 'af-par'); const fill = html('span', row.value < 0 ? 'is-down' : 'is-up'); fill.style.width = 50 * Math.abs(row.value) / peak + '%'; bar.append(fill);
    const last = row.years[row.years.length - 1]; const note = whole ? plural(row.years.length, 'auction') + '. Best ' + row.years[0].season + ' (' + gain(row.years[0].value) + ')' + (row.years.length > 1 ? ', worst ' + last.season + ' (' + gain(last.value) + ')' : '') : 'Best: ' + row.ranked[0].name + ', ' + money(row.ranked[0].bid) + '. Worst: ' + row.ranked[row.ranked.length - 1].name + ', ' + money(row.ranked[row.ranked.length - 1].bid) + '.';
    line.append(html('span', 'af-result-n', String(i + 1)), html('span', 'af-teamname', teamName(row.owner)), html('b', '', gain(row.value)), bar, html('span', 'af-psub', note)); line.addEventListener('click', () => setTeam(row.owner === state.team ? LEAGUE : row.owner)); list.append(line);
  });
  const results = panel(whole ? 'Who drafts best' : 'Draft results', 'Value counts a player\u2019s points above a freely available one, then subtracts what his price has usually bought. Zero is par.' + (whole ? ' Average per auction.' : state.season === M.latest ? ' Through Week ' + d.weeks[state.season] + '.' : ''), list);

  const top = html('div', 'af-two'); const show = inLeague() ? 8 : 5;
  top.append(panel(inLeague() ? 'Steals' : 'Best buys', 'Price, points and value.', ...best.slice(0, show).map(buyRow)), panel(inLeague() ? 'Busts' : 'Worst buys', 'Price, points and value.', ...worst.slice(0, show).map(buyRow)));

  /* price against points above a free player */
  const pos = draft.dot; const per = (row) => (whole ? row.above / d.weeks[row.season] * 17 : row.above); const weeks = whole ? 17 : d.weeks[state.season]; const dots = all.filter((row) => row.pos === pos); const curve = d.rate[pos];
  const W = Math.max(280, Math.min(1240, document.querySelector('.af').clientWidth - 44)); const H = Math.min(440, Math.max(300, W * 0.46)); const L = 40; const B = 40; const edge = 14; const x1 = Math.max(...dots.map((row) => row.bid), 5); const y1 = Math.max(...dots.map(per), 10) * 1.06;
  const X = (v) => L + (W - L - edge) * Math.sqrt(v / x1); const Y = (v) => H - B - (H - B - edge) * v / y1;   /* square-root scale: most picks are cheap */
  const root = svg('svg', { class: 'af-hsvg ' + (TONE[pos] || 'af-g4'), viewBox: '0 0 ' + W + ' ' + H, role: 'group', 'aria-label': 'Price against points for ' + posName(pos) }); const line = html('p', 'af-small af-heatline', 'Tap a dot for the pick, again for his profile. Above the line beat the price.'); line.setAttribute('aria-live', 'polite');
  [0, 0.25, 0.5, 0.75, 1].forEach((k) => { svg('line', { class: 'af-rring', x1: L, x2: W - edge, y1: Y(y1 * k), y2: Y(y1 * k) }, root); svg('text', { class: 'af-hyear', x: L - 8, y: Y(y1 * k) + 4, style: 'text-anchor:end' }, root).textContent = num(y1 * k); });
  [1, 5, 10, 20, 30, 45, 60, 80].filter((v) => v <= x1).forEach((v) => { svg('text', { class: 'af-hyear', x: X(v), y: H - 22 }, root).textContent = money(v); }); svg('text', { class: 'af-hyear', x: (L + W) / 2, y: H - 4 }, root).textContent = 'Price';
  let chosen = null; const named = [];
  dots.slice().sort((a, b) => (a.owner === state.team) - (b.owner === state.team)).forEach((row) => {
    const text = row.name + (whole ? ', ' + row.season : '') + ': ' + money(row.bid) + ' to ' + teamName(row.owner) + ', ' + num(row.pts) + ' points. ' + num(row.above) + ' above a free player, where that price usually buys ' + num(row.usual) + '.'; const on = inLeague() || row.owner === state.team;
    const dot = svg('circle', { class: 'af-dot' + (on ? '' : ' is-dim'), cx: X(row.bid), cy: Y(per(row)), r: whole ? 4.5 : inLeague() || !on ? 6 : 8, tabindex: '0', role: 'button', 'aria-label': text }, root);
    ['pointerenter', 'focus'].forEach((type) => dot.addEventListener(type, () => { line.textContent = text; })); pressable(dot, () => { line.textContent = text; if (chosen === row) openProfile(row.pid); chosen = row; });
  });
  svg('path', { class: 'af-usual', d: curve.slice(0, x1).map((v, i) => (i ? 'L' : 'M') + X(i + 1).toFixed(1) + ',' + Y(v * weeks).toFixed(1)).join('') }, root);
  dots.filter((row) => inLeague() || row.owner === state.team).sort((a, b) => per(b) - b.usual - per(a) + a.usual).slice(0, W > 700 ? 14 : 6).forEach((row) => { const x = X(row.bid); const y = Y(per(row)); const end = x > W * 0.62; const wide = 11 + 7 * row.name.length; const from = end ? x - wide : x - 7; const to = end ? x + 7 : x + wide; if (from < L || to > W || named.some(([left, right, ny]) => from < right && to > left && Math.abs(ny - y) < 14)) return; named.push([from, to, y]); svg('text', { class: 'af-dotname', x: x + (end ? -11 : 11), y: y + 4, 'text-anchor': end ? 'end' : 'start' }, root).textContent = row.name; });
  const chart = panel('Price against points', 'Points above a freely available player (up) by price (across). The line is what each price has usually bought since 2018.' + (whole ? ' Shorter seasons are scaled to 17 weeks.' : '') + (inLeague() ? '' : ' Bright dots are this team\u2019s.'), chips('Position', LINEUP.map((key) => [key, posName(key)]), pos, (key) => { draft.dot = key; redraw(); }), root, line);

  /* spending mix */
  const bySeason = whole && draft.by === 'season'; const rowsOf = bySeason ? M.seasons.slice().reverse().map((season) => ({ name: String(season), picks: mine.filter((row) => row.season === season) })) : table.map((row) => ({ name: teamName(row.owner), owner: row.owner, picks: row.picks }));
  const legend = html('div', 'af-legend'); LINEUP.forEach((key, i) => { const item = html('span', 'af-s' + i); item.append(html('i'), posName(key)); legend.append(item); }); const mixes = html('div', 'af-board');
  rowsOf.filter((row) => row.picks.length).map((row) => { const sum = total(row.picks, (pick) => pick.bid); return { ...row, sum, parts: LINEUP.map((key) => total(row.picks.filter((pick) => pick.pos === key), (pick) => pick.bid) / sum) }; }).sort((a, b) => (bySeason ? 0 : b.parts[1] - a.parts[1])).forEach((row) => {
    const line2 = html(row.owner ? 'button' : 'div', 'af-mixrow'); if (row.owner) { line2.type = 'button'; line2.setAttribute('aria-pressed', String(row.owner === state.team)); line2.addEventListener('click', () => setTeam(row.owner === state.team ? LEAGUE : row.owner)); }
    line2.setAttribute('aria-label', row.name + ': ' + LINEUP.map((key, i) => posName(key) + ' ' + p0(row.parts[i])).join(', ')); const big = row.picks.slice().sort((a, b) => b.bid - a.bid)[0]; const bar = html('span', 'af-mix'); LINEUP.forEach((key, i) => { if (!row.parts[i]) return; const part = html('span', 'af-s' + i, row.parts[i] >= 0.09 ? (whole ? p0(row.parts[i]) : money(row.parts[i] * row.sum)) : ''); part.style.flexGrow = row.parts[i]; bar.append(part); });
    line2.append(html('span', 'af-teamname', row.name), html('span', 'af-small af-roomy', 'Top: ' + big.name + ', ' + money(big.bid)), bar); mixes.append(line2);
  });
  const spend = panel('Where the money went', (whole ? 'Share of auction dollars by position.' : 'Auction dollars by position.') + (bySeason ? (inLeague() ? '' : ' This team only.') : ' Biggest spender on running backs first.'), ...(whole ? [chips('Split by', [['team', 'By team'], ['season', 'By season']], draft.by, (key) => { draft.by = key; redraw(); })] : []), legend, mixes);

  /* every pick */
  const picks = mine.filter((row) => draft.pos === null || row.pos === draft.pos);
  const cols = [
    { key: 'name', head: 'Player', left: true, low: true, value: (r) => r.name, cell: (r) => { const box = html('div', 'af-who2'); box.append(playerButton(r.pid, r.name), html('span', 'af-psub', posName(r.pos) + (whole ? ' \u2019' + String(r.season).slice(2) : '') + (inLeague() ? ' \u00b7 ' + teamName(r.owner) : r.club ? ' \u00b7 ' + r.club : ''))); return box; } },
    { key: 'bid', head: 'Price', value: (r) => r.bid + r.pts / 1e4, cell: (r) => money(r.bid) }, { key: 'pts', head: 'Points', tip: 'AFFL points in the weeks the AFFL played, whoever had him', value: (r) => r.pts, cell: (r) => num(r.pts) },
    { key: 'value', head: 'Value', tip: 'Points above a free player, less what the price usually buys', value: (r) => r.value, cell: (r) => html('b', r.value < 0 ? 'is-down' : 'is-up', gain(r.value)) },
    { key: 'kept', head: 'For them', tip: 'Points he scored in the drafting team\u2019s lineup before leaving', value: (r) => r.kept, cell: (r) => num(r.kept) }, ...(whole ? [] : [{ key: 'order', head: 'Pick', tip: 'Order the player was nominated', low: true, value: (r) => r.order, cell: (r) => num(r.order) }]),
  ];
  if (!cols.some((col) => col.key === draft.sort.key)) draft.sort = { key: 'value', down: true };
  const more = html('button', 'af-view', 'Show more'); more.type = 'button'; more.addEventListener('click', () => { draft.more += 60; redraw(); });
  const every = panel('Every pick', plural(picks.length, 'pick') + '. Pick a heading to sort. \u201cFor them\u201d is what he scored in the drafting team\u2019s lineup.', chips('Position', [[null, 'All'], ...LINEUP.map((key) => [key, posName(key)])], draft.pos, (key) => { draft.pos = key; draft.more = 20; redraw(); }), grid(cols, sorted(picks, cols, draft.sort).slice(0, draft.more), draft.sort, (sort) => { draft.sort = sort; redraw(); }), ...(picks.length > draft.more ? [more] : []));

  /* all seasons: each team's value in each auction */
  const extra = [];
  if (whole) {
    const flat = table.flatMap((row) => row.years.map((year) => Math.abs(year.value))); const far = Math.max(...flat, 1); const wrap = html('div', 'af-scroll'); const heat = html('table', 'af-table af-heat'); const hr = html('tr'); hr.append(html('th', 'is-left', 'Team'), ...M.seasons.map((season) => html('th', '', String(season)))); const thead = html('thead'); thead.append(hr); const body = html('tbody');
    table.forEach((row) => { const tr = html('tr', row.owner === state.team ? 'is-on' : ''); const th = html('th', 'is-left'); th.scope = 'row'; th.append(teamCell(row.owner)); tr.append(th); M.seasons.forEach((season) => { const year = row.years.find((item) => item.season === season); const td = html('td'); if (year) { const cell = html('button', 'af-cell ' + (year.value < 0 ? 'af-g3' : 'af-g4'), gain(year.value)); cell.type = 'button'; cell.title = 'Open this draft'; cell.setAttribute('aria-label', teamName(row.owner) + ' ' + season + ': ' + gain(year.value) + '. Open this draft.'); cell.style.setProperty('--k', Math.round(4 + 62 * Math.abs(year.value) / far) + '%'); cell.addEventListener('click', () => { state.season = season; setTeam(row.owner); }); td.append(cell); } else td.textContent = '\u2014'; tr.append(td); }); body.append(tr); });
    heat.append(thead, body); wrap.append(heat); extra.push(panel('Every auction', 'Draft value by team and season. Pick a number to open that draft.', wrap));
  }
  $('draft-body').replaceChildren(...(inLeague() ? [results, ...extra, top] : [top, results, ...extra]), chart, spend, every);
}

/* ---------- Rivalry ---------- */
const rival = { a: null, b: null };
function streak(games, side) { let best = 0; let run = 0; games.forEach((game) => { run = game.won === side ? run + 1 : 0; best = Math.max(best, run); }); return best; }
function drawRivalry() {
  if (waiting('rivalry-body', T())) { $('take').textContent = '\u2014'; return; }
  const rows = T().rows.filter((row) => row.opp); const owners = [...T().last.keys()].sort((a, b) => (T().last.get(b).season - T().last.get(a).season) || teamName(a).localeCompare(teamName(b)));
  const met = (owner) => { const seen = new Map(); rows.filter((row) => row.owner === owner).forEach((row) => { const item = seen.get(row.opp) || { opp: row.opp, games: 0, wins: 0 }; item.games += 1; item.wins += row.won; seen.set(row.opp, item); }); return [...seen.values()]; };
  const closest = (owner) => met(owner).filter((item) => T().last.get(item.opp).season === M.latest).sort((x, y) => y.games - x.games || Math.abs(x.wins * 2 - x.games) - Math.abs(y.wins * 2 - y.games))[0].opp;
  if (!rival.a) rival.a = inLeague() ? owners.filter((owner) => T().last.get(owner).season === M.latest).map((owner) => ({ owner, best: met(owner).sort((x, y) => y.games - x.games)[0].games })).sort((x, y) => y.best - x.best)[0].owner : state.team;
  if (!rival.b || rival.b === rival.a || !met(rival.a).some((item) => item.opp === rival.b)) rival.b = closest(rival.a) || met(rival.a)[0].opp;
  const { a, b } = rival; const games = rows.filter((row) => row.owner === a && row.opp === b).sort((x, y) => x.season - y.season || x.week - y.week);
  const wins = games.filter((game) => game.won).length; const losses = games.length - wins;
  if (wins === losses) say([teamName(a)], ' and ', [teamName(b)], ' are level at ', [wins + '-' + losses], ' since 2014.');
  else say([teamName(wins > losses ? a : b)], ' lead ', [teamName(wins > losses ? b : a)], ' ', [Math.max(wins, losses) + '-' + Math.min(wins, losses)], ' since 2014.');

  const pick = (key, label) => { const box = html('label', 'af-control'); const select = html('select', 'dash-select af-pick'); select.setAttribute('aria-label', label); const allowed = key === 'b' ? met(a).map((item) => item.opp) : owners; owners.filter((owner) => allowed.includes(owner)).forEach((owner) => select.append(new Option(teamName(owner), owner))); select.value = rival[key]; select.addEventListener('change', () => { rival[key] = select.value; redraw(); }); box.append(html('span', 'af-label', label), select); return box; };
  const pickers = html('div', 'af-controls'); pickers.append(pick('a', 'Team'), pick('b', 'Against'));

  const compare = html('div', 'af-versus'); const side = (owner, cls) => { const box = html('div', 'af-vs-team ' + cls); if (logoOf(owner)) box.append(logoImg(owner, 'af-who-logo')); box.append(html('h2', 'af-panel-name', teamName(owner)), html('span', 'af-small', T().managers.get(owner) || '')); return box; };
  compare.append(side(a, 'af-g1'), html('span', 'af-vs', 'vs'), side(b, 'af-g4'));
  const single = games.filter((game) => !game.split); const long = single.length < games.length; const big = Math.max(...single.map((game) => game.pts - game.opts)); const bigB = Math.max(...single.map((game) => game.opts - game.pts)); const played = total(games, weeksIn);
  [['Wins', wins, losses, 0], ['Total points', total(games, (g) => g.pts), total(games, (g) => g.opts), 0], ['Points a week', total(games, (g) => g.pts) / played, total(games, (g) => g.opts) / played, 1], ['Longest win streak', streak(games, 1), streak(games, 0), 0], [long ? 'Biggest one-week win' : 'Biggest win', big > 0 ? big : NaN, bigB > 0 ? bigB : NaN, 1]].forEach(([label, x, y, digits]) => {
    compare.append(html('b', 'af-vs-num' + (x > y ? ' is-up' : ''), n1(x, digits)), html('span', 'af-small', label), html('b', 'af-vs-num' + (y > x ? ' is-up' : ''), n1(y, digits)));
  });

  const mirror = new Map(rows.filter((row) => row.owner === b && row.opp === a).map((row) => [row.season + '|' + row.week, row]));
  const spotRows = SPOTS.map((spot) => { const list = games.filter((game) => game.spots).map((game) => [game.spots[spot], mirror.get(game.season + '|' + game.week).spots[spot]]); return { spot, n: list.length, a: list.filter(([x, y]) => x > y).length, b: list.filter(([x, y]) => y > x).length, ax: avg(list.map(([x]) => x)), bx: avg(list.map(([, y]) => y)) }; });
  const edge = html('div', 'af-edges');
  if (spotRows[0].n) spotRows.forEach((row) => { const line = html('div', 'af-edge'); const bar = html('div', 'af-edgebar'); const left = html('span', 'af-edge-a'); const right = html('span', 'af-edge-b'); const sum = row.a + row.b || 1; left.style.flexGrow = row.a / sum; right.style.flexGrow = row.b / sum; bar.append(left, right); line.append(html('span', 'af-edge-n' + (row.a > row.b ? ' is-up' : ''), row.a + ' won, ' + n1(row.ax)), html('b', '', posName(row.spot)), html('span', 'af-edge-n' + (row.b > row.a ? ' is-up' : ''), row.b + ' won, ' + n1(row.bx)), bar); edge.append(line); });
  else edge.append(html('p', 'af-msg', 'These two have not met since weekly lineups began in 2018.'));
  const edges = panel('Who wins each position', plural(spotRows[0].n, 'meeting') + ' since 2018. Weeks each side got more from the spot, then its average points there.', edge);

  const W = Math.max(280, Math.min(1240, document.querySelector('.af').clientWidth - 44)); const H = 230; const upPeak = Math.max(1, ...games.map((game) => game.pts - game.opts)); const downPeak = Math.max(1, ...games.map((game) => game.opts - game.pts)); const peak = upPeak + downPeak; const mid = 12 + (H - 46) * upPeak / peak; const step = W / games.length;
  const root = svg('svg', { class: 'af-hsvg', viewBox: '0 0 ' + W + ' ' + H, role: 'group', 'aria-label': 'Margin of every meeting' }); const note = html('p', 'af-small af-heatline', 'Point at or tap a bar for the score. Up is a win for ' + teamName(a) + '.'); note.setAttribute('aria-live', 'polite');
  let labelled = -99;
  games.forEach((game, i) => {
    const gap = game.pts - game.opts; const h = Math.max(2, (H - 46) * Math.abs(gap) / peak); const up = game.won; const x = i * step; const w = Math.min(34, step * 0.7);
    svg('rect', { class: 'af-margin ' + (up ? 'af-g1' : 'af-g4') + (game.split ? ' is-long' : ''), x: x + (step - w) / 2, y: up ? mid - h : mid, width: w, height: h, rx: 3 }, root);
    if ((i === 0 || games[i - 1].season !== game.season) && x - labelled >= 24) { labelled = x; svg('text', { class: 'af-hyear', x: x + step / 2, y: H - 3 }, root).textContent = '\u2019' + String(game.season).slice(2); }
    const text = game.season + ' ' + weekName(game) + (game.tier === 1 ? ', winners bracket' : game.tier ? ', consolation' : '') + ': ' + teamName(up ? a : b) + ' won ' + num(Math.max(game.pts, game.opts), 1) + ' to ' + num(Math.min(game.pts, game.opts), 1) + (game.split ? ' over two weeks' : '') + (gap === 0 ? ' on the tiebreak' : '') + '.';
    const hit = svg('rect', { class: 'af-hhit', x, y: 0, width: step, height: H, tabindex: '0', role: 'img', 'aria-label': text }, root); ['pointerenter', 'focus', 'click'].forEach((type) => hit.addEventListener(type, () => { note.textContent = text; }));
  });
  svg('line', { class: 'af-hbase', x1: 0, x2: W, y1: mid, y2: mid }, root);
  const history = panel('Every meeting', plural(games.length, 'game') + ' since 2014, playoffs and consolation included. Bar height is the margin.' + (long ? ' Pale bars are playoff rounds that ran two weeks.' : ''), root, note);
  const everyone = panel(teamName(a) + ' against everyone', 'All games since 2014. Pick an opponent to load that rivalry.', (() => {
    const list = html('div', 'af-board'); met(a).sort((x, y) => y.wins / y.games - x.wins / x.games || y.games - x.games).forEach((item) => {
      const row = html('button', 'af-teamrow af-g1'); row.type = 'button'; row.setAttribute('aria-pressed', String(item.opp === b)); const text = html('span', 'af-teamtext'); const track = html('span', 'af-track'); const fill = html('span', 'af-fill'); fill.style.width = 100 * item.wins / item.games + '%'; const tick = html('span', 'af-tick'); tick.style.left = '50%'; track.append(fill, tick); text.append(html('span', 'af-teamname', teamName(item.opp)), track);
      row.append(html('span', 'af-rank', ''), logoOf(item.opp) ? logoImg(item.opp, 'af-logo') : html('span'), text, html('span', 'af-val', item.wins + '-' + (item.games - item.wins))); row.addEventListener('click', () => { rival.b = item.opp; redraw(); $('take').scrollIntoView({ block: 'nearest' }); }); list.append(row);
    }); return list;
  })());
  const two = html('div', 'af-two'); two.append(edges, everyone);
  const top = html('div', 'af-panel'); top.append(compare);
  $('rivalry-body').replaceChildren(pickers, top, history, two);
}

/* ---------- Players ---------- */
/* s = season sums, p = player. Shares divide by his NFL team's total in the weeks he appeared. */
const n2 = (value) => n1(value, 2); const p1 = (value) => (Number.isFinite(value) ? num(100 * value, 1) + '%' : '\u2014');
const per = (hits, chances, fewest) => (chances >= fewest ? (hits || 0) / chances : NaN);   // counts of zero are not in the file
const catchPoints = (yards, scores) => yards / 10 + 6 * scores;
function passer(cmp, att, yards, td, int) { const part = (v) => Math.max(0, Math.min(2.375, v)); return 100 * (part((cmp / att - 0.3) * 5) + part((yards / att - 3) / 4) + part(20 * td / att) + part(2.375 - 25 * int / att)) / 6; }
const NFL = {
  ppg: { head: 'Pts/G', name: 'Points a game', tip: 'AFFL points per NFL game', f: (s, p) => ratio(s.pts, p.games), show: n1 },
  snap: { head: 'Snap', name: 'Snap share', tip: 'Share of team offensive snaps', f: (s) => ratio(s.snaps, s.tsnaps), show: p0 },
  carry: { head: 'Carry', name: 'Carry share', tip: 'Share of team carries', f: (s) => ratio(s.car, s.tcar), show: p0 },
  target: { head: 'Target', name: 'Target share', tip: 'Share of team targets', f: (s) => ratio(s.tgt, s.ttgt), show: p0 },
  air: { head: 'Air', name: 'Air yards share', tip: 'Share of team air yards', f: (s) => ratio(s.air, s.tair), show: p0 },
  wopr: { head: 'WOPR', name: 'Weighted opportunity (WOPR)', tip: '1.5 x target share + 0.7 x air yards share', f: (s) => 1.5 * ratio(s.tgt, s.ttgt) + 0.7 * ratio(s.air, s.tair), show: (v) => n1(v, 2) },
  rzall: { head: 'RZ', name: 'Red zone share', tip: 'Share of team carries and targets inside the 20', f: (s) => ratio(s.rzt + s.rzc, s.trzt + s.trzc), show: p0 },
  rztgt: { head: 'RZ', name: 'Red zone target share', tip: 'Share of team targets inside the 20', f: (s) => ratio(s.rzt, s.trzt), show: p0 },
  adot: { head: 'aDOT', name: 'Average depth of target', tip: 'Air yards per target', f: (s) => ratio(s.air, s.tgt), show: n1 },
  ypt: { head: 'Yds/Tgt', name: 'Yards per target', tip: 'Receiving yards per target', f: (s) => ratio(s.recyd, s.tgt), show: n1 },
  ypc: { head: 'Yds/Car', name: 'Yards per carry', tip: 'Rushing yards per carry', f: (s) => ratio(s.ruyd, s.car), show: n1 },
  rsucc: { head: 'Success', name: 'Rushing success rate', tip: 'Carries that raised expected points', f: (s) => ratio(s.cars, s.car), show: p0 },
  tsucc: { head: 'Success', name: 'Target success rate', tip: 'Targets that raised expected points', f: (s) => ratio(s.tgts, s.tgt), show: p0 },
  epat: { head: 'EPA/Tgt', name: 'EPA per target', tip: 'Expected points added per target', f: (s) => ratio(s.epa_re, s.tgt), show: (v) => plus(v, 2) },
  epac: { head: 'EPA/Car', name: 'EPA per carry', tip: 'Expected points added per carry', f: (s) => ratio(s.epa_ru, s.car), show: (v) => plus(v, 2) },
  comp: { head: 'Comp', name: 'Completion rate', tip: 'Completions per attempt', f: (s) => ratio(s.cmp, s.att), show: p0 },
  ypa: { head: 'Yds/Att', name: 'Yards per attempt', tip: 'Passing yards per attempt', f: (s) => ratio(s.payd, s.att), show: n1 },
  dsucc: { head: 'Success', name: 'Dropback success rate', tip: 'Dropbacks that raised expected points', f: (s) => ratio(s.dbs, s.db), show: p0 },
  epap: { head: 'EPA/Pass', name: 'EPA per pass play', tip: 'Expected points added per attempt or sack', f: (s) => ratio(s.epa_pa, s.att + s.sacks), show: (v) => plus(v, 2) },
  cpoe: { head: 'CPOE', name: 'Completion rate over expected', tip: 'Completion rate against what his throws usually yield, in points', f: (s) => ratio(s.cp, s.cpn), show: plus },
  rush: { head: 'Rush/G', name: 'Rushing yards a game', tip: 'Rushing yards per game', f: (s, p) => ratio(s.ruyd, p.games), show: n1 },
  /* PlayerProfiler's stats, counted from open data. fewer: a small number is the good one. The last part of f is the fewest chances worth a rate */
  opps: { head: 'Opp Share', name: 'Opportunity share', tip: 'Share of his team\u2019s running back carries and targets', f: (s) => ratio(s.car + s.tgt, s.trb), show: p0 },
  oppg: { head: 'Opp/G', name: 'Carries and targets a game', tip: 'Carries plus targets per game', f: (s, p) => ratio(s.car + s.tgt, p.games), show: n1 },
  rzg: { head: 'RZ/G', name: 'Red zone chances a game', tip: 'Carries and targets inside the 20 per game', f: (s, p) => ratio(s.rzc + s.rzt, p.games), show: n1 },
  hog: { head: 'Hog', name: 'Hog rate', tip: 'Targets per snap', f: (s) => per(s.tgt, s.snaps, 50), show: p1 },
  deep: { head: 'Deep/G', name: 'Deep targets a game', tip: 'Targets 20 or more yards downfield, per game', f: (s, p) => ratio(s.dt || 0, p.games), show: n1 },
  drop: { head: 'Drop/G', name: 'Dropbacks a game', tip: 'Dropbacks per game', f: (s, p) => ratio(s.db, p.games), show: n1 },
  qdeep: { head: 'Deep/G', name: 'Deep throws a game', tip: 'Throws 20 or more yards downfield, per game', f: (s, p) => ratio(s.da || 0, p.games), show: n1 },
  qadot: { head: 'aDOT', name: 'Average depth of throw', tip: 'Air yards per attempt', f: (s) => per(s.pair, s.att, 20), show: n1 },
  qrz: { head: 'RZ/G', name: 'Red zone throws a game', tip: 'Throws inside the 20 per game', f: (s, p) => ratio(s.rza || 0, p.games), show: n1 },
  carg: { head: 'Car/G', name: 'Carries a game', tip: 'Carries per game', f: (s, p) => ratio(s.car, p.games), show: n1 },
  ppo: { head: 'Pts/Opp', name: 'Points per opportunity', tip: 'AFFL points per carry or target', f: (s) => per(s.pts, s.car + s.tgt, 20), show: n2 },
  ppt: { head: 'Pts/Tgt', name: 'Points per target', tip: 'Receiving points per target', f: (s) => per(catchPoints(s.recyd, s.rectd), s.tgt, 10), show: n2 },
  ppa: { head: 'Pts/Att', name: 'Points per attempt', tip: 'AFFL points per pass attempt', f: (s) => per(s.pts, s.att, 20), show: n2 },
  big: { head: 'Big', name: 'Explosive plays', tip: 'Runs of 10 or more yards, catches and completions of 20 or more', f: (s) => (s.xr || 0) + (s.xc || 0) + (s.xp || 0), show: (v) => num(v) },
  swing: { head: 'Swing', name: 'Weekly volatility', tip: 'How many points a typical week lands from his average', f: (s, p) => (p.games > 2 ? Math.sqrt(Math.max(0, (s.sq - s.pts * s.pts / p.games) / (p.games - 1))) : NaN), show: n1 },
  typc: { head: 'True YPC', name: 'True yards per carry', tip: 'Yards per carry with every run capped at 10', f: (s) => per(s.cap, s.car, 20), show: n1 },
  after: { head: 'Contact', name: 'Yards after contact per carry', tip: 'Yards after contact per carry', f: (s) => per(s.yco, s.pcar, 20), show: n1 },
  broken: { head: 'Broken', name: 'Broken tackles per touch', tip: 'Broken tackles per carry or catch', f: (s) => per(s.bt, s.btt, 20), show: p1 },
  away: { head: '15+', name: 'Breakaway run rate', tip: 'Share of carries that gained 15 or more yards', f: (s) => per(s.brk, s.car, 20), show: p1 },
  stuff: { head: 'Stuffed', name: 'Stuffed run rate', tip: 'Share of carries that gained nothing or lost yards', fewer: true, f: (s) => per(s.stf, s.car, 20), show: p0 },
  caught: { head: 'Catch', name: 'Catch rate', tip: 'Catches per target', f: (s) => per(s.rec, s.tgt, 10), show: p0 },
  sure: { head: 'True Catch', name: 'True catch rate', tip: 'Catches per catchable target, 2022 on', f: (s) => per(s.catt, s.cat, 10), show: p0 },
  fight: { head: 'Contested', name: 'Contested catch rate', tip: 'Catches per contested target, 2023 on', f: (s) => per(s.cnr, s.cn, 5), show: p0 },
  drops: { head: 'Drops', name: 'Drop rate', tip: 'Drops per target', fewer: true, f: (s) => per(s.drp, s.ptg, 10), show: p1 },
  premium: { head: 'Premium', name: 'Target premium', tip: 'Receiving points per target against his NFL teammates\u2019 targets', f: (s) => (s.tgt >= 10 ? ratio(catchPoints(s.recyd, s.rectd) / s.tgt, catchPoints(s.tryd - s.recyd, (s.trtd || 0) - s.rectd) / (s.ttgt - s.tgt)) - 1 : NaN), show: (v) => (Number.isFinite(v) ? plus(100 * v, 0) + '%' : '\u2014') },
  rating: { head: 'Rating', name: 'Passer rating on his targets', tip: 'Passer rating when he is the target', f: (s) => (s.tgt >= 10 ? passer(s.rec, s.tgt, s.recyd, s.rectd, s.tint || 0) : NaN), show: n1 },
  qbr: { head: 'QBR', name: 'Total QBR', tip: 'ESPN\u2019s rating from 0 to 100, for regular starters', f: (s, p) => (p.ngs.qbr === undefined ? NaN : p.ngs.qbr), show: n1 },
  aya: { head: 'AY/A', name: 'Adjusted yards per attempt', tip: 'Passing yards, plus 20 a touchdown, minus 45 an interception, per attempt', f: (s) => per(s.payd + 20 * s.patd - 45 * s.int, s.att, 20), show: n1 },
  long: { head: 'Deep', name: 'Deep completion rate', tip: 'Completions on throws 20 or more yards downfield', f: (s) => per(s.dc, s.da, 10), show: p0 },
  close: { head: 'RZ Comp', name: 'Red zone completion rate', tip: 'Completions per throw inside the 20', f: (s) => per(s.rzcm, s.rza, 10), show: p0 },
  heat: { head: 'Pressured', name: 'Pressured rate', tip: 'Share of dropbacks under pressure', fewer: true, f: (s) => per(s.prs, s.pdb, 20), show: p0 },
  risky: { head: 'Risky', name: 'Interception-worthy throws', tip: 'Share of throws that deserved to be picked off, 2022 on', fewer: true, f: (s) => per(s.iw, s.fatt, 20), show: p1 },
};
/* Size, speed and college. f takes the athlete, and gives nothing when a drill was skipped */
const MADE = { QB: [1.75, 0], RB: [1.7, 0], WR: [1.7, 73], TE: [1.75, 76.4] };   // jump weight in burst score, and the average height speed score is adjusted by
const BODY = {
  pick: { head: 'Pick', name: 'Draft pick', tip: 'Overall draft pick, or a dash if undrafted', fewer: true, f: (a) => a.pick, show: (v) => n1(v, 0) },
  forty: { head: '40', name: '40-yard dash', tip: '40-yard dash in seconds', fewer: true, f: (a) => a.forty, show: n2 },
  speed: { head: 'Speed', name: 'Speed score', tip: '40 time for his weight, adjusted for height at receiver and tight end', f: (a) => (a.forty && a.wt ? 200 * a.wt / a.forty ** 4 * (MADE[a.pos][1] ? a.ht / MADE[a.pos][1] : 1) : null), show: n1 },
  burst: { head: 'Burst', name: 'Burst score', tip: 'Vertical and broad jumps together', f: (a) => (a.jump && a.broad ? MADE[a.pos][0] * a.jump + a.broad / 2 : null), show: n1 },
  agility: { head: 'Agility', name: 'Agility score', tip: '3-cone and shuttle times added, in seconds', fewer: true, f: (a) => (a.cone && a.shuttle ? a.cone + a.shuttle : null), show: n2 },
  bmi: { head: 'BMI', name: 'Body mass index', tip: 'Weight for his height', f: (a) => (a.wt && a.ht ? 703 * a.wt / a.ht ** 2 : null), show: n1 },
  share: { head: 'College', name: 'College dominator', tip: 'Share of his college team\u2019s yards and touchdowns, best season', f: (a) => a.share, show: (v) => (Number.isFinite(v) ? num(v) + '%' : '\u2014') },
  broke: { head: 'Breakout', name: 'Breakout age', tip: 'Age the first college season his share reached 20%, or 15% for backs and tight ends', fewer: true, f: (a) => a.broke, show: n1 },
};
const body = (key, athlete) => { const value = athlete ? BODY[key].f(athlete) : null; return value === null || value === undefined ? NaN : value; };
const BODIES = { QB: ['pick', 'forty', 'speed', 'burst', 'agility', 'bmi'], RB: ['pick', 'forty', 'speed', 'burst', 'agility', 'bmi', 'share', 'broke'] }; BODIES.WR = BODIES.RB; BODIES.TE = BODIES.RB;
const WIDE = { chance: ['snap', 'target', 'hog', 'air', 'wopr', 'deep', 'adot', 'rztgt'], yield: ['ppt', 'premium', 'caught', 'sure', 'fight', 'drops', 'rating', 'big', 'swing'] };
const DEEP = { QB: { chance: ['drop', 'qdeep', 'qadot', 'qrz', 'carg'], yield: ['ppa', 'qbr', 'aya', 'long', 'close', 'heat', 'risky', 'big', 'swing'] }, RB: { chance: ['snap', 'opps', 'oppg', 'carry', 'target', 'rzg', 'rzall'], yield: ['ppo', 'typc', 'after', 'broken', 'away', 'stuff', 'big', 'swing'] }, WR: WIDE, TE: WIDE };
/* the profile's groups: chances he gets, what they become, how well he plays them */
const CATCHER = [['Opportunity', ['snap', 'target', 'hog', 'air', 'wopr', 'deep', 'adot', 'rztgt']], ['Production', ['ppg', 'ppt', 'ypt', 'big', 'swing']], ['Efficiency', ['caught', 'sure', 'fight', 'drops', 'premium', 'rating', 'tsucc', 'epat']]];
const GROUPS = {
  QB: [['Opportunity', ['drop', 'qdeep', 'qadot', 'qrz', 'carg', 'rush']], ['Production', ['ppg', 'ppa', 'big', 'swing']], ['Efficiency', ['qbr', 'comp', 'ypa', 'aya', 'cpoe', 'long', 'close', 'dsucc', 'epap', 'heat', 'risky']]],
  RB: [['Opportunity', ['snap', 'opps', 'oppg', 'carry', 'target', 'rzg', 'rzall']], ['Production', ['ppg', 'ppo', 'big', 'swing']], ['Efficiency', ['ypc', 'typc', 'after', 'broken', 'away', 'stuff', 'rsucc', 'epac']]],
  WR: CATCHER, TE: CATCHER,
};
const VIEWS = { QB: ['ppg', 'comp', 'ypa', 'dsucc', 'epap', 'cpoe', 'rush'], RB: ['ppg', 'snap', 'carry', 'target', 'rzall', 'ypc', 'rsucc', 'epac'], WR: ['ppg', 'snap', 'target', 'air', 'wopr', 'rztgt', 'adot', 'ypt', 'epat'], TE: ['ppg', 'snap', 'target', 'air', 'wopr', 'rztgt', 'adot', 'ypt', 'epat'] };
const SUMS = { pts: ['Points', 'AFFL points'], payd: ['Pass Yds', 'Passing yards'], patd: ['Pass TD', 'Passing touchdowns'], int: ['INT', 'Interceptions'], car: ['Car', 'Carries'], ruyd: ['Rush Yds', 'Rushing yards'], rutd: ['Rush TD', 'Rushing touchdowns'], tgt: ['Tgt', 'Targets'], rec: ['Rec', 'Catches'], recyd: ['Rec Yds', 'Receiving yards'], rectd: ['Rec TD', 'Receiving touchdowns'], yac: ['YAC', 'Yards after the catch'], att: ['Att', 'Pass attempts'], cmp: ['Cmp', 'Completions'] };
const TOTALS = { QB: ['pts', 'cmp', 'att', 'payd', 'patd', 'int', 'ruyd', 'rutd'], RB: ['pts', 'car', 'ruyd', 'rutd', 'tgt', 'rec', 'recyd', 'rectd'], WR: ['pts', 'tgt', 'rec', 'recyd', 'rectd', 'yac'], TE: ['pts', 'tgt', 'rec', 'recyd', 'rectd', 'yac'] };
const WORK = { QB: ['Dropbacks a game', (p) => ratio(p.sum.db, p.games), (v) => n1(v, 0)], RB: ['Share of team carries and targets', (p) => ratio(p.sum.car + p.sum.tgt, p.sum.tcar + p.sum.ttgt), p0], WR: ['Target share', (p) => ratio(p.sum.tgt, p.sum.ttgt), p0], TE: ['Target share', (p) => ratio(p.sum.tgt, p.sum.ttgt), p0] };
const TRACK = { QB: [['ttt', 'Time to throw', ' s', 2], ['agg', 'Throws into tight windows', '%', 0]], RB: [['box', 'Runs into 8+ defenders', '%', 0], ['ryoe', 'Rush yards over expected per carry', '', 2]], WR: [['sep', 'Separation at the catch point', ' yds', 1], ['cush', 'Cushion at the snap', ' yds', 1], ['yacoe', 'Yards after catch over expected', '', 1]], TE: [['sep', 'Separation at the catch point', ' yds', 1], ['cush', 'Cushion at the snap', ' yds', 1], ['yacoe', 'Yards after catch over expected', '', 1]] };
const stat = (key, player) => NFL[key].f(player.sum, player);
const who = { pos: 'RB', scope: 'all', text: '', games: 4, view: null, sort: { key: 'pts', down: true }, more: 25 };
function rosteredBy(span) {   /* last AFFL roster each player was on; now = still there in that season's (or the latest season's) last lineup */
  const out = new Map(); const last = span === ALL ? M.latest : span; const at = (row) => row.season * 100 + row.week; const rows = R().rows.filter((row) => inSpan(row.season, span)); const ends = new Map(); rows.forEach((row) => ends.set(row.owner, Math.max(ends.get(row.owner) || 0, at(row))));   /* teams on a bye have no lineup that week */
  rows.forEach((row) => { const key = row.who.gsis || row.who.pid; const old = out.get(key); if (!old || at(row) >= old.at) out.set(key, { owner: row.owner, at: at(row), now: row.season === last && at(row) === ends.get(row.owner) }); });
  return out;
}
function meanings(cols) {   /* what each heading stands for, since a phone never shows the pop-up tips */
  const list = html('dl', 'af-keys'); cols.forEach((col) => { const item = html('div'); item.append(html('dt', '', col.head), html('dd', '', col.tip)); list.append(item); }); return list;
}
function drawPlayers() {
  const nfl = N(state.season); const roster = R();
  if (waiting('players-body', nfl, roster)) { $('take').textContent = '\u2014'; return; }
  const held = rosteredBy(state.season); const pos = who.pos; const list = nfl.players.filter((player) => player.pos === pos);
  const started = new Map(); roster.rows.forEach((row) => { if (inSpan(row.season) && row.status === STARTED && (inLeague() || row.owner === state.team)) started.set(row.who.gsis, (started.get(row.who.gsis) || 0) + 1); });
  const mine = (player) => !inLeague() && held.get(player.gsis) && held.get(player.gsis).owner === state.team && held.get(player.gsis).now;
  const floors = everySeason() ? { 1: 1, 4: 16, 8: 48 } : { 1: 1, 4: 4, 8: 8 }; const minGames = Math.min(floors[who.games], Math.ceil(nfl.weeks / 2)); const view = who.view || (everySeason() ? 'sums' : 'rates'); const bodies = view === 'body' ? A() : null;
  if (view === 'body' && waiting('players-body', bodies)) return;
  const shown = list.filter((player) => player.games >= minGames && (who.scope === 'all' || (who.scope === 'started' ? started.has(player.gsis) : !(held.get(player.gsis) || {}).now)) && player.name.toLowerCase().includes(who.text.toLowerCase()));
  const top = list.slice().sort((x, y) => x.rank - y.rank)[0]; const [workName, work, workShow] = WORK[pos];
  if (inLeague()) { const h = held.get(top.gsis); say([top.name], ' leads every NFL ' + P[pos].one + ' with ', [num(top.sum.pts)], ' AFFL points ' + spanIn() + (h && (h.now || !everySeason()) ? (everySeason() ? ', and is now rostered by ' : ', rostered by ') : '.'), ...(h && (h.now || !everySeason()) ? [[teamName(h.owner)], '.'] : [])); }
  else { const best = list.filter((player) => started.has(player.gsis)).sort((x, y) => x.rank - y.rank)[0]; if (best) say([best.name], ' is the best ' + P[pos].one + ' this team started ' + spanIn() + ', ', [pos + best.rank], ' in the NFL on total points.'); else say('This team started no ' + P[pos].one + ' ' + spanIn() + '.'); }

  const tools = html('div', 'af-tools'); const search = html('input', 'dash-select af-search'); search.type = 'search'; search.placeholder = 'Find a player'; search.setAttribute('aria-label', 'Find a player'); search.value = who.text; search.id = 'player-search';
  search.addEventListener('input', () => { who.text = search.value; const at = search.selectionStart; redraw(); const again = $('player-search'); again.focus(); again.setSelectionRange(at, at); });
  const gamesPick = html('select', 'dash-select'); gamesPick.setAttribute('aria-label', 'Minimum games'); [1, 4, 8].map((key) => [key, key === 1 ? 'Any games' : floors[key] + '+ games']).forEach(([value, text]) => gamesPick.append(new Option(text, value))); gamesPick.value = who.games; gamesPick.addEventListener('change', () => { who.games = Number(gamesPick.value); redraw(); });
  tools.append(chips('Position', SKILLS.map((key) => [key, key]), pos, (key) => { who.pos = key; who.sort = { key: 'pts', down: true }; who.more = 25; redraw(); }),
    chips('Players', [['all', 'Every NFL player'], ['started', inLeague() ? 'Started in AFFL' : 'Started by this team'], ['free', 'Unrostered']], who.scope, (key) => { who.scope = key; who.more = 25; redraw(); }), chips('Stats', [['rates', 'Rates'], ['sums', 'Totals'], ['chance', 'Opportunity'], ['yield', 'Efficiency'], ['body', 'Workout']], view, (key) => { who.view = key; who.sort = { key: 'pts', down: true }; redraw(); }), gamesPick, search);

  const cols = [
    { key: 'pts', head: 'Rank', tip: 'Position rank on total AFFL points', value: (p) => p.sum.pts, cell: (p) => pos + p.rank },
    { key: 'name', head: 'Player', left: true, low: true, value: (p) => p.name, cell: (p) => { const box = html('div', 'af-who2'); const known = roster.byGsis.get(p.gsis); box.append(playerButton(known ? known.pid : 'nfl:' + p.gsis, p.name), html('span', 'af-psub', p.club + (held.get(p.gsis) ? ' \u00b7 ' + (held.get(p.gsis).now ? teamName(held.get(p.gsis).owner) : 'Unrostered') : ' \u00b7 Unrostered'))); return box; } },
    { key: 'games', head: 'G', tip: 'NFL games played', value: (p) => p.games, cell: (p) => num(p.games) },
    ...(view === 'sums' ? TOTALS[pos].map((key) => ({ key: 'sum_' + key, head: SUMS[key][0], tip: SUMS[key][1], value: (p) => p.sum[key], cell: (p) => num(p.sum[key]) }))
      : view === 'body' ? BODIES[pos].map((key) => ({ key: 'body_' + key, head: BODY[key].head, tip: BODY[key].tip, low: BODY[key].fewer, value: (p) => body(key, bodies.all.get(p.gsis)), cell: (p) => BODY[key].show(body(key, bodies.all.get(p.gsis))) }))
        : (DEEP[pos][view] || VIEWS[pos]).filter((key) => key !== 'qbr' || !everySeason()).map((key) => ({ key, head: NFL[key].head, tip: NFL[key].tip, low: NFL[key].fewer, value: (p) => stat(key, p), cell: (p) => NFL[key].show(stat(key, p)) }))),
  ];
  if (!cols.some((col) => col.key === who.sort.key)) who.sort = { key: 'pts', down: true };
  const ordered = sorted(shown, cols, who.sort); const tableBox = grid(cols, ordered.slice(0, who.more), who.sort, (sort) => { who.sort = sort; redraw(); }, { mark: mine });
  const more = html('button', 'af-view', 'Show more'); more.type = 'button'; more.addEventListener('click', () => { who.more += 60; redraw(); });
  const board = panel(cap(P[pos].many) + ' ' + spanIn(), plural(ordered.length, 'player') + '. Pick a heading to sort, or a name for his full profile.' + (inLeague() ? '' : ' Highlighted players are on this roster now.'), ordered.length ? tableBox : html('p', 'af-msg', 'No player matches.'), ...(ordered.length > who.more ? [more] : []), ...(['chance', 'yield', 'body'].includes(view) ? [meanings(cols.slice(3))] : []));

  /* work against points */
  const dots = list.filter((player) => player.games >= minGames && player.rank <= 72 && Number.isFinite(work(player))); const W = Math.max(280, Math.min(1240, document.querySelector('.af').clientWidth - 44)); const H = Math.min(440, Math.max(300, W * 0.46)); const L = 40; const B = 40; const tr = 14;
  const xs = dots.map(work); const ys = dots.map((player) => stat('ppg', player)); const x0 = Math.min(...xs); const x1 = Math.max(...xs); const y0 = Math.max(0, Math.min(...ys) - 1); const y1 = Math.max(...ys) + 1;
  const X = (v) => L + (W - L - tr) * (v - x0) / (x1 - x0 || 1); const Y = (v) => H - B - (H - B - tr) * (v - y0) / (y1 - y0 || 1);
  const root = svg('svg', { class: 'af-hsvg ' + TONE[pos], viewBox: '0 0 ' + W + ' ' + H, role: 'group', 'aria-label': workName + ' against points a game' }); const line = html('p', 'af-small af-heatline', 'Point at or tap a dot. Players above the crowd score more than their role suggests.'); line.setAttribute('aria-live', 'polite');
  [0, 0.25, 0.5, 0.75, 1].forEach((k) => { const v = y0 + (y1 - y0) * k; svg('line', { class: 'af-rring', x1: L, x2: W - tr, y1: Y(v), y2: Y(v) }, root); svg('text', { class: 'af-hyear', x: L - 8, y: Y(v) + 4, style: 'text-anchor:end' }, root).textContent = num(v); const xv = x0 + (x1 - x0) * k; svg('text', { class: 'af-hyear', x: X(xv), y: H - 22 }, root).textContent = workShow(xv); });
  svg('text', { class: 'af-hyear', x: (L + W) / 2, y: H - 4 }, root).textContent = workName; 
  const named = []; const put = (player) => { const x = X(work(player)); const y = Y(stat('ppg', player)); const end = x > W - 110; const wide = 9 + 7 * player.name.length; const from = end ? x - wide : x - 7; const to = end ? x + 7 : x + wide; if (named.some(([left, right, ny]) => from < right && to > left && Math.abs(ny - y) < 14)) return; named.push([from, to, y]); svg('text', { class: 'af-dotname', x: x + (end ? -9 : 9), y: y + 4, 'text-anchor': end ? 'end' : 'start' }, root).textContent = player.name; };
  const special = (player) => (inLeague() ? false : started.has(player.gsis));
  dots.sort((x, y) => special(x) - special(y)).forEach((player) => {
    const text = player.name + ': ' + n1(stat('ppg', player)) + ' points a game, ' + workName.toLowerCase() + ' ' + workShow(work(player)) + '.'; const known = roster.byGsis.get(player.gsis);
    const dot = svg('circle', { class: 'af-dot' + (inLeague() || special(player) ? '' : ' is-dim'), cx: X(work(player)), cy: Y(stat('ppg', player)), r: special(player) ? 7 : 5.5, tabindex: '0', role: 'button', 'aria-label': text }, root);
    ['pointerenter', 'focus'].forEach((type) => dot.addEventListener(type, () => { line.textContent = text; })); pressable(dot, () => openProfile(known ? known.pid : 'nfl:' + player.gsis));
  });
  (inLeague() ? dots.slice().sort((x, y) => x.rank - y.rank).slice(0, W > 700 ? 16 : 6) : dots.filter(special)).forEach(put);
  $('players-body').replaceChildren(tools, board, panel('Role against results', 'Points a game (up) by ' + workName.toLowerCase() + ' (across), top 72 at the position.' + (inLeague() ? '' : ' Bright dots were started by this team.'), root, line));
}

/* ---------- player profile ---------- */
const profile = { pid: null, season: null, back: false };   // back: opening it added a step to the browser's history
function openProfile(pid, quiet) { const box = $('profile'); if (!box.open && !quiet) { step(); profile.back = true; } profile.pid = pid; profile.season = null; if (!box.open) box.showModal(); setHash(); drawProfile(); box.scrollTop = 0; }
function drawProfile() {
  const roster = R(); if (waiting('profile-body', roster, T())) return;
  const outside = profile.pid.startsWith('nfl:'); let me = outside ? null : roster.byPid.get(profile.pid); const gsis = outside ? profile.pid.slice(4) : me && me.gsis; const log = me ? roster.log.get(me) || [] : [];
  const seasonsIn = [...new Set(log.map((row) => row.season))].sort((a, b) => a - b);
  if (!profile.season) profile.season = everySeason() ? ALL : seasonsIn.includes(state.season) || outside ? state.season : seasonsIn[seasonsIn.length - 1] || state.season;
  const season = profile.season; const skill = !me || SKILLS.includes(me.pos); const nfl = skill ? N(season) : { players: [], byGsis: new Map() };
  if (waiting('profile-body', nfl)) return;
  const pro = nfl.byGsis.get(gsis); if (!me) me = { name: pro ? pro.name : 'Player', pos: pro ? pro.pos : '', college: '', photo: '', pfr: '' };
  const rows = log.filter((row) => inSpan(row.season, season)).sort((a, b) => a.season - b.season || a.week - b.week); const whole = season === ALL; const starts = rows.filter((row) => row.status === STARTED); const out = [];

  const head = html('div', 'af-phead'); if (me.photo) { const img = html('img', 'af-photo'); img.alt = ''; img.src = me.photo; img.addEventListener('error', () => img.remove()); head.append(img); }
  const text = html('div'); const club = pro ? pro.club : rows.length ? rows[rows.length - 1].club : '';
  text.append(html('h2', 'af-who-name', me.name), html('p', 'af-who-sub', [posName(me.pos), club, me.college].filter(Boolean).join(' \u00b7 ')));
  const bodies = skill ? A() : null; const athlete = bodies && !bodies.failed ? bodies.all.get(gsis) : null;
  if (athlete) { const year = whole ? null : season; const age = year && athlete.born ? Math.floor((new Date(year + '-09-01') - new Date(athlete.born)) / 31557600000) : null; const facts = [athlete.ht && athlete.wt ? Math.floor(athlete.ht / 12) + '\u2032' + (athlete.ht % 12) + '\u2033, ' + athlete.wt + ' lb' : '', age ? 'Age ' + age + ' in ' + year : '', athlete.pick ? 'Pick ' + athlete.pick + ' (round ' + athlete.round + ') in ' + athlete.year : athlete.year ? '' : 'Undrafted']; text.append(html('p', 'af-small af-facts', facts.filter(Boolean).join(' \u00b7 '))); }
  const links = html('p', 'af-links'); const link = (label, href) => { const a = html('a', '', label); a.href = href; if (!href.startsWith('..')) { a.target = '_blank'; a.rel = 'noopener'; } links.append(a); };
  if (log.length) link('AFFL player page', '../players.html?year=' + (seasonsIn.includes(season) ? season : seasonsIn[seasonsIn.length - 1]) + '&pid=' + encodeURIComponent(me.pid));
  if (me.pid && me.pos !== 'DST') link('ESPN', 'https://www.espn.com/nfl/player/_/id/' + encodeURIComponent(me.pid)); if (me.pfr) link('Pro Football Reference', 'https://www.pro-football-reference.com/players/' + me.pfr[0] + '/' + encodeURIComponent(me.pfr) + '.htm');
  if (athlete && athlete.page) link('PlayerProfiler', 'https://www.playerprofiler.com/nfl/' + athlete.page + '/');
  text.append(links); head.append(text); out.push(head);
  if (seasonsIn.length > 1) out.push(chips('Season', [...seasonsIn.map((y) => [y, String(y)]), [ALL, 'All seasons']], season, (key) => { profile.season = key; drawProfile(); }));

  const tiles = html('div', 'af-tiles'); const tile = (value, label, sub) => { const box = html('div', 'af-tile'); box.append(html('b', '', value), html('span', '', label)); if (sub) box.append(html('span', 'af-small', sub)); tiles.append(box); };
  if (pro) { tile(pro.pos + pro.rank, whole ? 'Rank ' + spanIn(ALL) : 'Season rank', num(pro.sum.pts) + ' AFFL points'); tile(n1(ratio(pro.sum.pts, pro.games)), 'Points a game', plural(pro.games, 'NFL game')); }
  else if (rows.length) tile(n1(avg(rows.map((row) => row.pts))), 'Points a week', 'While on an AFFL roster');
  const free = rows.filter((row) => row.status !== 2);
  if (rows.length) { tile(starts.length + ' of ' + rows.length, 'AFFL weeks started', n1(avg(starts.map((row) => row.pts))) + ' points a start'); tile(p0(ratio(rows.filter((row) => row.ideal).length, rows.length)), 'Ideal start rate', 'Weeks he belonged in the best lineup'); tile(p0(ratio(free.filter((row) => (row.status === STARTED) === Boolean(row.ideal)).length, free.length)), 'Right calls', 'Started when he should, sat when he should'); }
  out.push(tiles);
  if (pro) { const box = html('div', 'af-tiles'); TOTALS[pro.pos].slice(1).forEach((key) => { const one = html('div', 'af-tile'); one.append(html('b', '', num(pro.sum[key])), html('span', '', SUMS[key][1])); box.append(one); }); out.push(panel('NFL totals ' + spanIn(season), null, box)); }
  if (whole) out.push(yearChart(me, pro, rows));

  const weekMap = new Map(rows.map((row) => [row.week, row])); const proWeeks = new Map((pro ? pro.weeks : []).map((week) => [week.week, week])); const weeks = [...new Set([...weekMap.keys(), ...proWeeks.keys()])].sort((a, b) => a - b);
  if (weeks.length && !whole) {
    const W = Math.max(270, $('profile-body').clientWidth - 42); const H = 190; const last = Math.max(...weeks); const step = W / last; const pts = (week) => (weekMap.has(week) ? weekMap.get(week).pts : proWeeks.get(week).pts); const peak = Math.max(...weeks.map(pts), 5); const base = H - 24;
    const root = svg('svg', { class: 'af-hsvg ' + (TONE[me.pos] || 'af-g4'), viewBox: '0 0 ' + W + ' ' + H, role: 'group', 'aria-label': 'Points by week' }); const line = html('p', 'af-small af-heatline', 'Solid bars were AFFL starts, pale bars sat on an AFFL bench, outlined bars were unrostered.'); line.setAttribute('aria-live', 'polite');
    weeks.forEach((week) => {
      const value = pts(week); const row = weekMap.get(week); const game = proWeeks.get(week); const x = (week - 1) * step; const w = Math.min(40, step * 0.76); const h = Math.max(2, (base - 20) * Math.max(0, value) / peak);
      svg('rect', { class: 'af-pbar' + (row ? (row.status === STARTED ? ' is-started' : '') : ' is-open'), x: x + (step - w) / 2, y: base - h, width: w, height: h, rx: 3 }, root); svg('text', { class: 'af-hval', x: x + step / 2, y: base - h - 5 }, root).textContent = num(value); svg('text', { class: 'af-hyear', x: x + step / 2, y: H - 7 }, root).textContent = week;
      const said = 'Week ' + week + (game ? ' against ' + game.opp : '') + ': ' + num(value, 1) + ' points' + (row ? ', ' + (row.status === STARTED ? 'started by ' : row.status === 2 ? 'on injured reserve for ' : 'benched by ') + teamName(row.owner) : '') + '.' + (game ? ' ' + statLine(me.pos, game) : '');
      const hit = svg('rect', { class: 'af-hhit', x, y: 0, width: step, height: H, tabindex: '0', role: 'img', 'aria-label': said }, root); ['pointerenter', 'focus', 'click'].forEach((type) => hit.addEventListener(type, () => { line.textContent = said; }));
    });
    svg('line', { class: 'af-hbase', x1: 0, x2: W, y1: base, y2: base }, root); out.push(panel('Week by week', null, root, line));
  }
  if (pro) {
    const peers = regulars(nfl, pro.pos, whole);
    const field = (pick) => peers.map(pick).filter(Number.isFinite); const box = html('div', 'af-pctgroups');
    GROUPS[pro.pos].forEach(([title, keys]) => box.append(...percentiles(title, pro.pos, keys.map((key) => [NFL[key].name, stat(key, pro), NFL[key].show, field((player) => stat(key, player)), NFL[key].fewer]))));
    box.append(...percentiles('Next Gen Stats', pro.pos, TRACK[pro.pos].map(([key, label, unit, digits]) => [label, pro.ngs[key], (v) => num(v, digits) + unit, field((player) => player.ngs[key])])));
    out.push(panel('NFL profile ' + spanIn(season), 'Percentile among the ' + peers.length + ' regular NFL ' + P[pro.pos].many + '. A longer bar means a bigger number, except for ' + FEWER[pro.pos] + ', where it means fewer.' + (whole ? ' Next Gen Stats' + (pro.pos === 'QB' ? ' and QBR' : '') + ' show for single seasons only.' : ''), box));
  }
  if (athlete) {
    const field = bodies.at(athlete.pos); const rows2 = percentiles('', athlete.pos, BODIES[athlete.pos].slice(1).map((key) => [BODY[key].name, body(key, athlete), (v) => BODY[key].show(v) + ({ forty: ' s', agility: ' s' }[key] || ''), field.map((other) => body(key, other)).filter(Number.isFinite), BODY[key].fewer]));
    if (rows2.length) out.push(panel('Workout' + (Number.isFinite(body('share', athlete)) ? ' and college' : ''), 'Percentile among NFL ' + P[athlete.pos].many + ' since 2018. A longer bar is faster, bigger or younger.' + (Number.isFinite(body('share', athlete)) ? ' His best college season was ' + athlete.shareYear + '.' : ''), ...rows2));
  }
  if (log.length) {
    const stints = []; log.slice().sort((a, b) => a.season - b.season || a.week - b.week).forEach((row) => { const old = stints[stints.length - 1]; if (old && old.season === row.season && old.owner === row.owner) { old.to = row.week; old.rows.push(row); } else stints.push({ season: row.season, owner: row.owner, from: row.week, to: row.week, rows: [row] }); });
    const cols = [{ key: 's', head: 'Season', cell: (x) => String(x.season) }, { key: 't', head: 'AFFL team', left: true, cell: (x) => teamName(x.owner) }, { key: 'w', head: 'Weeks', cell: (x) => (x.from === x.to ? String(x.from) : x.from + '\u2013' + x.to) }, { key: 'n', head: 'Starts', cell: (x) => num(x.rows.filter((row) => row.status === STARTED).length) }, { key: 'p', head: 'Points started', cell: (x) => num(total(x.rows.filter((row) => row.status === STARTED), (row) => row.pts), 1) }];
    const sold = D(); const deals = sold && !sold.failed ? sold.rows.filter((row) => row.pid === me.pid).reverse() : [];
    if (deals.length) out.push(panel('Auction prices', null, grid([{ key: 's', head: 'Season', cell: (x) => String(x.season) }, { key: 't', head: 'AFFL team', left: true, cell: (x) => teamName(x.owner) }, { key: 'b', head: 'Price', cell: (x) => money(x.bid) }, { key: 'p', head: 'Points', cell: (x) => num(x.pts) }, { key: 'v', head: 'Value', cell: (x) => gain(x.value) }], deals, {}, null)));
    out.push(panel('AFFL journey', plural(new Set(log.map((row) => row.owner)).size, 'team') + ' since 2018.', grid(cols, stints.reverse(), {}, null)));
  } else out.push(html('p', 'af-small', 'Never on an AFFL roster since 2018.'));
  $('profile-body').replaceChildren(...out);
}
/* the regular NFL players a stat is ranked among, and where a value falls there, from 1 to 99 */
const regulars = (nfl, pos, whole) => nfl.players.filter((player) => player.pos === pos && player.games >= (whole ? 24 : Math.ceil(nfl.weeks / 3)) && player.rank <= { QB: 40, RB: 80, WR: 110, TE: 50 }[pos]);
function place(value, field, fewer) { const below = field.filter((x) => (fewer ? x > value : x < value)).length; const level = field.filter((x) => x === value).length; return Math.max(1, Math.min(99, Math.round(100 * (below + level / 2) / field.length))); }
/* percentile bars under a heading: [label, value, show, the field to rank him in, whether fewer is better]. Nothing when he has no value to rank */
const FEWER = { QB: 'pressures and interception-worthy throws', RB: 'stuffed runs', WR: 'drops', TE: 'drops' };
function percentiles(title, pos, items) {
  const box = html('div', 'af-pcts');
  items.forEach(([label, value, show, field, fewer]) => {
    if (!Number.isFinite(value) || field.length < 8) return;
    const share = place(value, field, fewer);
    const row = html('div', 'af-pct ' + TONE[pos]); const track = html('span', 'af-track'); const fill = html('span', 'af-fill'); fill.style.width = share + '%'; const tick = html('span', 'af-tick'); tick.style.left = '50%'; track.append(fill, tick);
    row.append(html('span', 'af-pct-name', label), html('b', '', show(value)), track, html('span', 'af-small', ordinal(share))); box.append(row);
  });
  return box.children.length ? [...(title ? [html('h3', 'af-pct-head', title)] : []), box] : [];
}
/* one bar a season: all his points, with the part scored in AFFL lineups filled in */
function yearChart(me, pro, rows) {
  const years = M.seasons.map((season) => {
    const mine = rows.filter((row) => row.season === season); const year = pro && pro.years.find((item) => item.season === season); if (!year && !mine.length) return null;
    const started = mine.filter((row) => row.status === STARTED); const points = year ? year.pts : total(mine, (row) => row.pts); const used = total(started, (row) => row.pts); const teams = [...new Set(started.map((row) => teamName(row.owner)))];
    return { season, points, used, said: season + ': ' + num(points, 1) + ' points' + (year ? ' in ' + plural(year.games, 'NFL game') + ', ' + year.pos + year.rank : ' while on an AFFL roster') + '. ' + (started.length ? num(used, 1) + ' came in ' + plural(started.length, 'AFFL start') + ' for ' + teams.join(' and ') + '.' : 'No AFFL starts.') };
  });
  const W = Math.max(270, $('profile-body').clientWidth - 42); const H = 190; const base = H - 24; const step = W / years.length; const peak = Math.max(5, ...years.filter(Boolean).map((year) => year.points)); const scale = (v) => (base - 20) * Math.max(0, v) / peak;
  const root = svg('svg', { class: 'af-hsvg ' + (TONE[me.pos] || 'af-g4'), viewBox: '0 0 ' + W + ' ' + H, role: 'group', 'aria-label': 'Points by season' }); const line = html('p', 'af-small af-heatline', 'Full bar is every point he scored. The solid part came in AFFL starting lineups.'); line.setAttribute('aria-live', 'polite');
  years.forEach((year, i) => {
    const x = i * step; const w = Math.min(54, step * 0.72); svg('text', { class: 'af-hyear', x: x + step / 2, y: H - 7 }, root).textContent = step > 44 ? M.seasons[i] : '\u2019' + String(M.seasons[i]).slice(2); if (!year) return;
    const h = Math.max(2, scale(year.points)); const solid = Math.min(h, scale(year.used)); svg('rect', { class: 'af-pbar', x: x + (step - w) / 2, y: base - h, width: w, height: h, rx: 3 }, root); if (solid > 0) svg('rect', { class: 'af-pbar is-started', x: x + (step - w) / 2, y: base - solid, width: w, height: solid, rx: 3 }, root);
    svg('text', { class: 'af-hval', x: x + step / 2, y: base - h - 5 }, root).textContent = num(year.points);
    const hit = svg('rect', { class: 'af-hhit', x, y: 0, width: step, height: H, tabindex: '0', role: 'img', 'aria-label': year.said }, root); ['pointerenter', 'focus', 'click'].forEach((type) => hit.addEventListener(type, () => { line.textContent = year.said; }));
  });
  svg('line', { class: 'af-hbase', x1: 0, x2: W, y1: base, y2: base }, root);
  return panel('Season by season', null, root, line);
}
function statLine(pos, g) {
  const parts = []; if (pos === 'QB') parts.push(g.cmp + ' of ' + g.att + ' for ' + num(g.payd) + ' yards, ' + g.patd + ' TD, ' + g.int + ' INT'); if (g.car) parts.push(plural(g.car, 'carry').replace('carrys', 'carries') + ' for ' + num(g.ruyd) + (g.rutd ? ', ' + g.rutd + ' TD' : '')); if (pos !== 'QB' && g.tgt) parts.push(g.rec + ' catches on ' + plural(g.tgt, 'target') + ' for ' + num(g.recyd) + (g.rectd ? ', ' + g.rectd + ' TD' : '')); if (g.tsnaps) parts.push(p0(g.snaps / g.tsnaps) + ' of snaps');
  return parts.length ? cap(parts.join('; ')) + '.' : '';
}

/* ---------- Profiler: each AFFL team on the players it started ---------- */
const prof = { pos: 'ALL', stat: 'RB|broken', sort: { key: 'stats', down: true }, who: { key: 'stats', down: true }, more: 15 };
const NEUTRAL = new Set(['adot', 'qadot', 'qbr']);   // more is not better, or it cannot be added up from single weeks
const scored = (pos, part) => GROUPS[pos][part][1].filter((key) => !NEUTRAL.has(key));   // part 0: opportunity, 2: efficiency
const DRILLS = ['speed', 'burst', 'agility'];
const mean = (values) => avg(values.filter(Number.isFinite));
/* a player's athleticism: his average percentile on the drills he did. Worked out once */
const fits = new Map();
function athletic(bodies, gsis) {
  if (!fits.has(gsis)) { const one = bodies.all.get(gsis); fits.set(gsis, one ? mean(DRILLS.map((key) => (Number.isFinite(body(key, one)) ? place(body(key, one), drillField(bodies, one.pos, key), BODY[key].fewer) : NaN))) : NaN); }
  return fits.get(gsis);
}
const drills = new Map();
function drillField(bodies, pos, key) { const id = pos + key; if (!drills.has(id)) drills.set(id, bodies.at(pos).map((one) => body(key, one)).filter(Number.isFinite)); return drills.get(id); }
function shade(value) { const cell = html('span', 'af-score' + (Number.isFinite(value) ? '' : ' is-none'), n1(value, 0)); if (Number.isFinite(value)) cell.style.setProperty('--af-heat', Math.max(0, Math.min(60, Math.round((value - 40) * 1.2))) + '%'); return cell; }
function drawProfiler() {
  const nfl = N(state.season); const roster = R(); const bodies = A(); const lines = LINES();
  if (waiting('profiler-body', nfl, roster, bodies, lines)) { $('take').textContent = '\u2014'; return; }
  const whole = everySeason(); const list = prof.pos === 'ALL' ? SKILLS : [prof.pos]; const many = prof.pos === 'ALL' ? 'players' : P[prof.pos].many;
  const fields = {}; const fieldOf = (pos, key) => { const id = pos + key; if (!fields[id]) { fields[pos] = fields[pos] || regulars(nfl, pos, whole); fields[id] = fields[pos].map((player) => stat(key, player)).filter(Number.isFinite); } return fields[id]; };
  const grade = (pos, key, p) => { const value = stat(key, p); return Number.isFinite(value) ? place(value, fieldOf(pos, key), NFL[key].fewer) : NaN; };
  const rated = (pos, p) => { const chance = mean(scored(pos, 0).map((key) => grade(pos, key, p))); const well = mean(scored(pos, 2).map((key) => grade(pos, key, p))); return { chance, well, stats: mean([chance, well]) }; };

  /* add up each team's starts by position, then weigh the positions by how often it started them */
  const starts = roster.rows.filter((row) => row.status === STARTED && inSpan(row.season) && SKILLS.includes(row.who.pos)); const teams = new Map();
  lines.filter((line) => inSpan(line.season)).forEach((line) => {
    if (!teams.has(line.owner)) teams.set(line.owner, { owner: line.owner, lines: {}, rows: [] });
    const own = teams.get(line.owner).lines; const old = own[line.pos] || (own[line.pos] = { starts: 0, games: 0, sum: { sq: NaN }, ngs: {} }); old.starts += line.starts; old.games += line.games;
    for (const key in line.sum) if (key !== 'season' && key !== 'owner') old.sum[key] = (old.sum[key] || 0) + line.sum[key];
  });
  starts.forEach((row) => teams.get(row.owner).rows.push(row));
  const byStarts = (team, pick) => { const has = list.filter((pos) => team.lines[pos] && Number.isFinite(pick(team.lines[pos]))); return ratio(total(has, (pos) => team.lines[pos].starts * pick(team.lines[pos])), total(has, (pos) => team.lines[pos].starts)); };
  const board = [...teams.values()]; board.forEach((team) => {
    SKILLS.forEach((pos) => { if (team.lines[pos]) Object.assign(team.lines[pos], rated(pos, team.lines[pos])); });
    ['stats', 'chance', 'well'].forEach((key) => { team[key] = byStarts(team, (line) => line[key]); });
    const fit = team.rows.filter((row) => list.includes(row.who.pos)).map((row) => athletic(bodies, row.who.gsis)); team.fit = mean(fit); team.seen = ratio(fit.filter(Number.isFinite).length, fit.length);
  });
  const rankOf = (key) => { const order = board.slice().sort((a, b) => b[key] - a[key]); return (team) => order.indexOf(team) + 1; }; const statRank = rankOf('stats'); const fitRank = rankOf('fit'); const r0 = (v) => n1(v, 0);
  const best = board.find((team) => statRank(team) === 1); const fittest = board.find((team) => fitRank(team) === 1); const mine = teams.get(state.team); const group = prof.pos === 'ALL' ? '' : ' at ' + P[prof.pos].one;
  if (mine) say('This team ranks ', [ordinal(statRank(mine))], ' of ' + board.length + ' on advanced stats' + group + ' ' + spanIn() + ', at ', [r0(mine.stats)], ' out of 100, and ', [ordinal(fitRank(mine))], ' on athleticism, at ', [r0(mine.fit)], '.');
  else if (best === fittest) say([teamName(best.owner)], ' had both the best advanced stats' + group + ' ' + spanIn() + ', at ', [r0(best.stats)], ' out of 100, and the best athletes, at ', [r0(best.fit)], '.');
  else say([teamName(best.owner)], ' had the best advanced stats' + group + ' ' + spanIn() + ', at ', [r0(best.stats)], ' out of 100. ', [teamName(fittest.owner)], ' started the best athletes, at ', [r0(fittest.fit)], '.');

  const tools = html('div', 'af-tools'); tools.append(chips('Position', [['ALL', 'All positions'], ...SKILLS.map((key) => [key, key])], prof.pos, (key) => { prof.pos = key; if (key !== 'ALL' && !prof.stat.startsWith(key)) prof.stat = key + '|' + { QB: 'aya', RB: 'broken', WR: 'premium', TE: 'premium' }[key]; prof.more = 15; redraw(); }));

  /* scores: a map, then a table */
  const W = Math.max(280, Math.min(1240, document.querySelector('.af').clientWidth - 44)); const H = Math.min(520, Math.max(360, W * 0.48)); const LEFT = 44; const BASE = 44; const R0 = W > 700 ? 19 : 13;
  const span = (key) => { const all = board.map((team) => team[key]).filter(Number.isFinite); return [Math.floor((Math.min(...all) - 2) / 5) * 5, Math.ceil((Math.max(...all) + 2) / 5) * 5]; }; const [x0, x1] = span('stats'); const [y0, y1] = span('fit');
  const X = (v) => LEFT + R0 + (W - LEFT - 2 * R0 - 4) * (v - x0) / (x1 - x0 || 1); const Y = (v) => H - BASE - R0 - (H - BASE - 2 * R0 - 4) * (v - y0) / (y1 - y0 || 1);
  const map = svg('svg', { class: 'af-hsvg', viewBox: '0 0 ' + W + ' ' + H, role: 'group', 'aria-label': 'Advanced stats against athleticism' }); const line = html('p', 'af-small af-heatline', 'Up is more athletic, right is better stats. Dashed lines are the average AFFL team. Tap a team for its scores, again to load it.'); line.setAttribute('aria-live', 'polite');
  const step5 = (a, b) => { const gap = b - a > 30 ? 10 : 5; return Array.from({ length: Math.floor((b - a) / gap) + 1 }, (_, i) => a + i * gap); };
  step5(x0, x1).forEach((v) => { svg('line', { class: 'af-rring', x1: X(v), x2: X(v), y1: 4, y2: H - BASE }, map); svg('text', { class: 'af-hyear', x: X(v), y: H - 25 }, map).textContent = v; }); step5(y0, y1).forEach((v) => { svg('line', { class: 'af-rring', x1: LEFT, x2: W, y1: Y(v), y2: Y(v) }, map); svg('text', { class: 'af-hyear', x: LEFT - 8, y: Y(v) + 4, style: 'text-anchor:end' }, map).textContent = v; });
  const mx = mean(board.map((team) => team.stats)); const my = mean(board.map((team) => team.fit)); svg('line', { class: 'af-midline', x1: X(mx), x2: X(mx), y1: 4, y2: H - BASE }, map); svg('line', { class: 'af-midline', x1: LEFT, x2: W, y1: Y(my), y2: Y(my) }, map);
  svg('text', { class: 'af-hyear', x: (LEFT + W) / 2, y: H - 5 }, map).textContent = 'Advanced stats score'; svg('text', { class: 'af-hyear', x: 12, y: (H - BASE) / 2, transform: 'rotate(-90 12 ' + (H - BASE) / 2 + ')' }, map).textContent = 'Athleticism score';
  let chosen = null; const named = board.filter((team) => Number.isFinite(team.stats) && Number.isFinite(team.fit)).map((team) => ({ team, x: X(team.stats), y: Y(team.fit) }));
  for (let turn = 0; turn < 40; turn += 1) named.forEach((a, i) => named.slice(i + 1).forEach((b) => { const dx = b.x - a.x || 0.1; const dy = b.y - a.y || 0.1; const gap = Math.hypot(dx, dy); const push = (1.7 * R0 - gap) / 2; if (push <= 0) return; a.x -= push * dx / gap; a.y -= push * dy / gap; b.x += push * dx / gap; b.y += push * dy / gap; }));   /* logos that would hide each other sit side by side */
  const taken = named.map((item) => [item.x - R0, item.x + R0, item.y - R0, item.y + R0]);
  named.sort((a, b) => (a.team === mine) - (b.team === mine)).forEach(({ team, x, y }) => {
    const name = teamName(team.owner); const said = name + ': ' + r0(team.stats) + ' on advanced stats (' + ordinal(statRank(team)) + '), ' + r0(team.fit) + ' on athleticism (' + ordinal(fitRank(team)) + ').'; const spot = svg('g', { class: 'af-spot' + (team === mine ? ' is-on' : ''), tabindex: '0', role: 'button', 'aria-label': said }, map);
    svg('circle', { class: 'af-spot-back', cx: x, cy: y, r: R0 }, spot); const clip = svg('clipPath', { id: 'af-spot-' + team.owner }, spot); svg('circle', { cx: x, cy: y, r: R0 - 1 }, clip);
    if (logoOf(team.owner)) svg('image', { href: logoOf(team.owner), x: x - R0, y: y - R0, width: 2 * R0, height: 2 * R0, preserveAspectRatio: 'xMidYMid slice', 'clip-path': 'url(#af-spot-' + team.owner + ')' }, spot); else svg('text', { class: 'af-hval', x, y: y + 4 }, spot).textContent = name.split(' ').map((word) => word[0]).join('').slice(0, 3);
    svg('circle', { class: 'af-spot-ring', cx: x, cy: y, r: R0 }, spot);
    const wide = 7 * name.length; if (W > 700) { const side = [[x + R0 + 5, 'start', x + R0, x + R0 + 9 + wide], [x - R0 - 5, 'end', x - R0 - 9 - wide, x - R0]].find(([, , from, to]) => from > LEFT && to < W && !taken.some(([l, r, t, b]) => from < r - 1 && to > l + 1 && y - 8 < b && y + 8 > t)); if (side) { svg('text', { class: 'af-dotname', x: side[0], y: y + 4, 'text-anchor': side[1] }, map).textContent = name; taken.push([side[2], side[3], y - 8, y + 8]); } }
    ['pointerenter', 'focus'].forEach((type) => spot.addEventListener(type, () => { line.textContent = said; })); pressable(spot, () => { line.textContent = said; if (chosen === team) setTeam(team.owner); chosen = team; });
  });
  const cols = [{ key: 'rank', head: '#', cell: (team) => String(board.slice().sort((a, b) => b[prof.sort.key] - a[prof.sort.key]).indexOf(team) + 1) }, { key: 'name', head: 'Team', left: true, low: true, value: (team) => teamName(team.owner), cell: (team) => teamCell(team.owner) },
    ...[['stats', 'Advanced', 'Opportunity and efficiency together'], ['chance', 'Opportunity', 'How big a role his starters had'], ['well', 'Efficiency', 'What they did with it'], ['fit', 'Athletic', 'Speed, burst and agility scores']].map(([key, head, tip]) => ({ key, head, tip, value: (team) => team[key], cell: (team) => shade(team[key]) })), { key: 'seen', head: 'Tested', tip: 'Share of starts by players with drill results', value: (team) => team.seen, cell: (team) => p0(team.seen) },
    ...(prof.pos === 'ALL' ? SKILLS.map((pos) => ({ key: 'at' + pos, head: pos, tip: 'Advanced stats score at ' + P[pos].one, value: (team) => (team.lines[pos] ? team.lines[pos].stats : NaN), cell: (team) => shade(team.lines[pos] ? team.lines[pos].stats : NaN) })) : [])];
  if (!cols.some((col) => col.key === prof.sort.key)) prof.sort = { key: 'stats', down: true };
  const standing = sorted(board, cols, prof.sort); cols[0].cell = (team) => String(standing.indexOf(team) + 1);
  const scores = panel('Team scores', 'Out of 100, from every ' + (prof.pos === 'ALL' ? '' : P[prof.pos].one + ' ') + 'start ' + spanIn() + '. 50 is an average NFL regular at the position.' + (prof.pos === 'ALL' ? ' QB to TE are the advanced stats at each position.' : '') + ' Tested is the share of starts by players with drill results.', grid(cols, standing, prof.sort, (sort) => { prof.sort = sort; redraw(); }, { mark: (team) => team === mine }));

  /* one stat, every team. A drill is the average of the starters who did it */
  const statsOf = (pos) => [...GROUPS[pos].map(([title, keys]) => [title, keys.filter((key) => key !== 'swing' && key !== 'qbr' && fieldOf(pos, key).length >= 8)]), ['Workout', BODIES[pos].slice(1)]];
  const read = (id) => {
    const [pos, key] = id.split('|'); const drill = !NFL[key]; const about = drill ? BODY[key] : NFL[key]; const field = drill ? drillField(bodies, pos, key) : fieldOf(pos, key);
    const each = board.filter((team) => team.lines[pos]).map((team) => { const value = drill ? mean(team.rows.filter((row) => row.who.pos === pos).map((row) => body(key, bodies.all.get(row.who.gsis)))) : stat(key, team.lines[pos]); return { team, value }; }).filter((item) => Number.isFinite(item.value)).sort((a, b) => (about.fewer ? a.value - b.value : b.value - a.value));
    return { pos, about, field, each, show: (v) => about.show(v) };
  };
  const [picked, wanted] = prof.stat.split('|'); if (!list.includes(picked) || !statsOf(picked).some(([, keys]) => keys.includes(wanted))) prof.stat = list[0] + '|' + scored(list[0], 2)[0];
  const menu = html('select', 'dash-select'); menu.id = 'profiler-stat'; menu.setAttribute('aria-label', 'Stat'); list.forEach((pos) => statsOf(pos).forEach(([title, keys]) => { const set = html('optgroup'); set.label = (list.length > 1 ? cap(P[pos].many) + ': ' : '') + title; keys.forEach((key) => set.append(new Option((NFL[key] || BODY[key]).name, pos + '|' + key))); menu.append(set); })); menu.value = prof.stat; menu.addEventListener('change', () => { prof.stat = menu.value; redraw(); });
  const one = read(prof.stat); const oneBox = panel(cap(P[one.pos].many) + ': ' + one.about.name.replace(/^[A-Z](?=[a-z])/, (c) => c.toLowerCase()), one.about.tip + '. Bars show where the number falls among NFL ' + P[one.pos].many + (one.about.fewer ? ', and longer is still better.' : '.'), menu,
    bars(one.each.map(({ team, value }) => { const share = place(value, one.field, one.about.fewer); return { label: teamCell(team.owner), value: share, text: one.show(value), more: ordinal(share), cls: team === mine ? 'af-g2' : 'af-g4' }; }), 'No numbers for this stat ' + spanIn() + '.', 100)); oneBox.id = 'profiler-one'; oneBox.classList.add('af-onestat');

  /* who leads each stat */
  const leaders = list.map((pos) => {
    const keys = statsOf(pos).filter(([title]) => list.length === 1 || title === 'Efficiency' || title === 'Workout').flatMap(([title, all]) => all.filter((key) => (list.length === 1 || title === 'Efficiency' || DRILLS.includes(key)) && !NEUTRAL.has(key)));
    const rows = keys.map((key) => ({ id: pos + '|' + key, ...read(pos + '|' + key) })).filter((row) => row.each.length); const place1 = (row) => row.each.findIndex((item) => item.team === mine);
    const table = html('div', 'af-leads'); rows.forEach((row) => {
      const button = html('button', 'af-link', row.about.name); button.type = 'button'; button.addEventListener('click', () => { prof.stat = row.id; redraw(); const to = $('profiler-one'); if (to) to.scrollIntoView({ block: 'nearest' }); });
      const item = html('div', 'af-lead'); item.append(button, html('b', '', row.show(row.each[0].value)), teamCell(row.each[0].team.owner)); if (mine && place1(row) > 0) item.append(html('span', 'af-small', 'This team: ' + row.show(row.each[place1(row)].value) + ', ' + ordinal(place1(row) + 1))); table.append(item);
    });
    return panel(cap(P[pos].many), 'Best team on ' + (list.length > 1 ? 'each efficiency stat and drill.' : 'every stat.') + ' Pick one to rank all the teams.', table);
  });

  /* the players behind it, on their whole NFL season */
  const people = new Map(); starts.filter((row) => list.includes(row.who.pos) && (!mine || row.owner === state.team)).forEach((row) => { const old = people.get(row.who) || people.set(row.who, { who: row.who, starts: 0, teams: new Set() }).get(row.who); old.starts += 1; old.teams.add(row.owner); });
  const least = whole ? 16 : 4; const cast = [...people.values()].filter((item) => item.starts >= least && nfl.byGsis.has(item.who.gsis)).map((item) => ({ ...item, ...rated(item.who.pos, nfl.byGsis.get(item.who.gsis)), fit: athletic(bodies, item.who.gsis) }));
  const castCols = [{ key: 'name', head: 'Player', left: true, low: true, value: (item) => item.who.name, cell: (item) => { const box = html('div', 'af-who2'); box.append(playerButton(item.who.pid, item.who.name), html('span', 'af-psub', item.who.pos + ' \u00b7 ' + (item.teams.size === 1 ? teamName([...item.teams][0]) : item.teams.size + ' AFFL teams'))); return box; } }, { key: 'starts', head: 'Starts', tip: 'AFFL starts', value: (item) => item.starts, cell: (item) => num(item.starts) },
    ...[['stats', 'Advanced'], ['chance', 'Opportunity'], ['well', 'Efficiency'], ['fit', 'Athletic']].map(([key, head]) => ({ key, head, value: (item) => item[key], cell: (item) => shade(item[key]) }))];
  const crowd = sorted(cast, castCols, prof.who); const more = html('button', 'af-view', 'Show more'); more.type = 'button'; more.addEventListener('click', () => { prof.more += 30; redraw(); });
  const twin = (...items) => { const box = html('div', 'af-two'); box.append(...items); return box; };
  $('profiler-body').replaceChildren(tools, panel('Stats against athletes', null, map, line), scores, oneBox, ...(leaders.length > 1 ? [twin(...leaders)] : leaders),
    panel('Players behind the scores', cap(many) + ' with ' + least + ' or more starts ' + (mine ? 'for this team ' : '') + spanIn() + ', scored on their whole NFL season. A dash means no combine drills.', crowd.length ? grid(castCols, crowd.slice(0, prof.more), prof.who, (sort) => { prof.who = sort; redraw(); }) : html('p', 'af-msg', 'Nobody started that often.'), ...(crowd.length > prof.more ? [more] : [])));
}

/* ---------- Lab ---------- */
const lab = { margin: 10 };
function drawLab() {
  const roster = R(); const t = T(); if (waiting('lab-body', roster, t)) { $('take').textContent = '\u2014'; return; }
  const whole = everySeason(); const inScope = (row) => whole || row.season === state.season; const when = spanIn(); const mine = (row) => inLeague() || row.owner === state.team;
  const starts = roster.rows.filter((row) => row.status === STARTED && inScope(row)); const button = (player) => playerButton(player.pid, player.name); const owners = [...new Set(starts.map((row) => row.owner))];
  const group = (rows, key) => { const out = new Map(); rows.forEach((row) => { const k = key(row); if (!k) return; if (!out.has(k)) out.set(k, []); out.get(k).push(row); }); return out; };
  const faces = (rows) => [...group(rows, (row) => row.who)].sort((a, b) => b[1].length - a[1].length).slice(0, 3).map(([player]) => player.name).join(', ');
  const loyal = (key) => (inLeague()
    ? owners.map((owner) => { const own = starts.filter((row) => row.owner === owner && key(row)); const [name, rows] = [...group(own, key)].sort((a, b) => b[1].length - a[1].length)[0]; return { label: name, sub: teamName(owner) + ': ' + faces(rows), value: rows.length / own.length, text: p0(rows.length / own.length), more: 'of starts', cls: 'af-g4' }; }).sort((a, b) => b.value - a.value)
    : (() => { const own = starts.filter((row) => row.owner === state.team && key(row)); return [...group(own, key)].sort((a, b) => b[1].length - a[1].length).slice(0, 10).map(([name, rows]) => ({ label: name, sub: faces(rows), value: rows.length, text: num(rows.length), more: 'starts, ' + p0(rows.length / own.length), cls: 'af-g4' })); })());
  const clubs = loyal((row) => CLUBS[row.club]); const schools = loyal((row) => row.who.college);
  if (inLeague()) say('The most loyal team ' + when + ' was ', [clubs[0].sub.split(':')[0]], ', with ', [clubs[0].text], ' of starts from the ', [clubs[0].label], '.'); else say('This team leaned on the ', [clubs[0].label], ' most ' + when + ', with ', [clubs[0].text], ' starts.');

  /* players against one team, always all seasons: a handful of meetings each */
  const all = roster.rows.filter((row) => row.status === STARTED && row.opp); const byPlayer = group(all, (row) => row.who); const pairs = [];
  byPlayer.forEach((rows, player) => { if (rows.length < 12) return; group(rows, (row) => row.opp).forEach((against, opp) => { if (against.length < 4 || !(inLeague() ? M.teams.some((team) => team.owner === opp && team.season === M.latest) : opp === state.team)) return; const rest = rows.filter((row) => row.opp !== opp); pairs.push({ player, opp, n: against.length, avg: avg(against.map((row) => row.pts)), rest: avg(rest.map((row) => row.pts)) }); }); });
  const duel = (list, sign) => bars(list.map((item) => ({ label: button(item.player), sub: inLeague() ? 'against ' + teamName(item.opp) : plural(item.n, 'start'), value: Math.abs(item.avg - item.rest), text: plus(item.avg - item.rest), more: 'points: ' + n1(item.avg) + ' against ' + (inLeague() ? 'them' : 'this team') + ', ' + n1(item.rest) + ' otherwise', cls: sign > 0 ? 'af-g2' : 'af-g1' })), 'Nobody has started against this team four times.');
  const killers = pairs.slice().sort((a, b) => (b.avg - b.rest) - (a.avg - a.rest)).filter((item) => item.avg > item.rest).slice(0, 8); const quiet = pairs.slice().sort((a, b) => (a.avg - a.rest) - (b.avg - b.rest)).filter((item) => item.avg < item.rest).slice(0, 8);

  const lean = []; group(starts.filter(mine), (row) => row.owner + '|' + row.season).forEach((rows) => { const sum = total(rows, (row) => row.pts); const [player, list] = [...group(rows, (row) => row.who)].sort((a, b) => total(b[1], (row) => row.pts) - total(a[1], (row) => row.pts))[0]; const points = total(list, (row) => row.pts); lean.push({ label: button(player), sub: teamName(rows[0].owner) + (whole ? ' ' + rows[0].season : ''), value: points / sum, text: p0(points / sum), more: num(points) + ' of ' + num(sum) + ' points', cls: 'af-g3' }); });
  if (!inLeague()) {   /* one team: everyone who carried it */
    const own = starts.filter(mine); const sum = total(own, (row) => row.pts); lean.length = 0;
    group(own, (row) => row.who).forEach((list, player) => { const points = total(list, (row) => row.pts); lean.push({ label: button(player), sub: posName(player.pos), value: points / sum, text: p0(points / sum), more: num(points) + ' points', cls: 'af-g3' }); });
  }
  lean.sort((a, b) => b.value - a.value);

  const close = html('div'); const drawClose = () => {
    const games = t.rows.filter((row) => row.opp && inScope(row) && Math.abs(row.pts - row.opts) <= lab.margin); const list = [...group(games, (row) => row.owner)].filter(([owner]) => M.byOwner.has(owner)).map(([owner, rows]) => ({ owner, n: rows.length, wins: total(rows, (row) => row.won) })).sort((a, b) => b.wins / b.n - a.wins / a.n || b.n - a.n);
    close.replaceChildren(bars(list.map((item) => ({ label: teamName(item.owner), value: item.wins / item.n, text: item.wins + '-' + (item.n - item.wins), more: p0(item.wins / item.n), cls: item.owner === state.team ? 'af-g2' : 'af-g4' })), 'No game was that close.'));
  };
  const slide = html('label', 'af-slide'); const range = html('input'); range.type = 'range'; range.min = 1; range.max = 30; range.value = lab.margin; const said = html('b', '', plural(lab.margin, 'point') + ' or less'); range.addEventListener('input', () => { lab.margin = Number(range.value); said.textContent = plural(lab.margin, 'point') + ' or less'; drawClose(); }); slide.append('Decided by ', said, range); drawClose();

  const rosterRows = roster.rows.filter((row) => inScope(row) && mine(row)); const regret = [...group(rosterRows.filter((row) => row.status === BENCH && row.ideal), (row) => row.who)].map(([player, rows]) => ({ player, n: rows.length, pts: total(rows, (row) => row.pts) })).sort((a, b) => b.pts - a.pts).slice(0, 8);
  const trust = [...group(rosterRows.filter((row) => row.status === STARTED), (row) => row.who)].map(([player, rows]) => ({ player, n: rows.length, bad: rows.filter((row) => !row.ideal).length })).filter((item) => item.n >= 4).sort((a, b) => b.bad - a.bad || a.n - b.n).slice(0, 8);
  const movers = [...group(roster.rows, (row) => row.who)].map(([player, rows]) => ({ player, teams: new Set(rows.map((row) => row.owner)).size, here: inLeague() || rows.some((row) => row.owner === state.team), seasons: new Set(rows.map((row) => row.season)).size })).filter((item) => item.here && item.player.pos !== 'DST').sort((a, b) => b.teams - a.teams || a.seasons - b.seasons).slice(0, 8);

  const twin = (...items) => { const box = html('div', 'af-two'); box.append(...items); return box; };
  $('lab-body').replaceChildren(twin(panel('NFL team loyalty', inLeague() ? 'The NFL team each manager started most ' + when + '.' : 'NFL teams this manager started most ' + when + '.', bars(clubs)), panel('College loyalty', 'The same count by where players went to college.', bars(schools))),
    twin(panel('Players who beat ' + (inLeague() ? 'one team' : 'you'), 'Average against ' + (inLeague() ? 'one AFFL team' : 'this team') + ' less his average against everyone else, since 2018. At least four starts, so treat it as fun, not a forecast.', duel(killers, 1)), panel('Players who go quiet', 'The same gap, the other way.', duel(quiet, -1))),
    twin(panel(inLeague() ? 'Leaning on one player' : 'Who carried this team', (inLeague() ? 'Share of a team\u2019s starting points from its top scorer ' : 'Share of its starting points by player ') + when + '.', bars(lean.slice(0, 12))), panel('Close games', 'Records ' + (whole ? 'since 2014' : when) + ' when the margin was small.', slide, close)),
    twin(panel('Points left on the bench', 'Benched in weeks he belonged in the best lineup ' + when + '.', bars(regret.map((item) => ({ label: button(item.player), sub: posName(item.player.pos), value: item.pts, text: num(item.pts), more: 'points in ' + plural(item.n, 'week'), cls: 'af-g1' })))), panel('Started and should have sat', 'Starts in weeks he was not in the best lineup ' + when + '. At least four starts.', bars(trust.map((item) => ({ label: button(item.player), sub: posName(item.player.pos), value: item.bad, text: num(item.bad), more: 'of ' + plural(item.n, 'start'), cls: 'af-g2' }))))),
    panel('Most AFFL teams', 'Players rostered by the most managers since 2018' + (inLeague() ? '.' : ', with a stop here.'), bars(movers.map((item) => ({ label: button(item.player), sub: posName(item.player.pos), value: item.teams, text: num(item.teams), more: 'teams in ' + plural(item.seasons, 'season'), cls: 'af-g3' })))));
}

/* ---------- Finder ---------- */
const find = { mode: 'players', sums: false, sort: { key: 'sum', down: true }, season: '', owner: '', opp: '', pos: '', status: '1', phase: '', min: '', text: '', down: true, more: 40 };
function drawFinder() {
  const roster = R(); const t = T(); if (waiting('finder-body', roster, t)) { $('take').textContent = '\u2014'; return; }
  const players = find.mode === 'players'; const form = html('div', 'af-form');
  const field = (label, input) => { const box = html('label', 'af-field'); box.append(html('span', 'af-label', label), input); form.append(box); };
  const choose = (key, options) => { const select = html('select', 'dash-select'); options.forEach(([value, text]) => select.append(new Option(text, value))); select.value = find[key]; select.addEventListener('change', () => { find[key] = select.value; find.more = 40; redraw(); }); return select; };
  const type = (key, kind, hint) => { const input = html('input', 'dash-select'); input.type = kind; input.id = 'find-' + key; input.placeholder = hint; input.value = find[key]; input.addEventListener('input', () => { find[key] = input.value; find.more = 40; redraw(); const again = $('find-' + key); again.focus(); if (kind !== 'number') again.setSelectionRange(again.value.length, again.value.length); }); return input; };
  const seasons = [...new Set(t.rows.map((row) => row.season))].filter((season) => !players || season >= 2018).sort((a, b) => b - a); const owners = [...t.last.keys()].map((owner) => [owner, teamName(owner)]).sort((a, b) => a[1].localeCompare(b[1]));
  if (players) field('Player', type('text', 'search', 'Any name'));
  field('Season', choose('season', [['', players ? 'Since 2018' : 'Since 2014'], ...seasons.map((season) => [String(season), String(season)])])); field('Team', choose('owner', [['', 'Any team'], ...owners])); field('Against', choose('opp', [['', 'Any opponent'], ...owners]));
  if (players) { field('Position', choose('pos', [['', 'Any position'], ...['QB', 'RB', 'WR', 'TE', 'DST', 'K'].map((pos) => [pos, posName(pos)])])); field('Lineup', choose('status', [['1', 'Started'], ['0', 'Benched'], ['', 'Either']])); } else field('Games', choose('phase', [['', 'All games'], ['reg', 'Regular season'], ['1', 'Winners bracket'], ['won', 'Wins'], ['lost', 'Losses']]));
  field(find.sums ? 'Weeks of at least' : 'At least', type('min', 'number', 'Points')); if (!find.sums) field('Order', (() => { const select = html('select', 'dash-select'); select.append(new Option('Highest first', 'd'), new Option('Lowest first', 'u')); select.value = find.down ? 'd' : 'u'; select.addEventListener('change', () => { find.down = select.value === 'd'; redraw(); }); return select; })());
  const min = find.min === '' ? -Infinity : Number(find.min); const base = (row) => (!find.season || row.season === Number(find.season)) && (!find.owner || row.owner === find.owner) && (!find.opp || row.opp === find.opp) && row.pts >= min;
  const hits = players ? roster.rows.filter((row) => base(row) && (!find.pos || row.who.pos === find.pos) && (find.status === '' || row.status === Number(find.status)) && row.who.name.toLowerCase().includes(find.text.toLowerCase()))
    : t.weeks.filter((row) => base(row) && (!find.phase || (find.phase === 'reg' ? row.reg : find.phase === '1' ? row.tier === 1 : row.opp && Boolean(row.won) === (find.phase === 'won'))));
  hits.sort((a, b) => (find.down ? b.pts - a.pts : a.pts - b.pts) || b.season - a.season || b.week - a.week);
  const early = !players && hits.some((row) => row.split) ? 'Playoff rounds in 2014\u201316 ran two weeks. Each week counts on its own here, and the round as one game.' : '';
  const views = [chips('Search', [['players', 'Players'], ['teams', 'Teams']], find.mode, (key) => { find.mode = key; find.season = ''; find.more = 40; redraw(); }), chips('Show', [[false, 'Single weeks'], [true, 'Totals']], find.sums, (key) => { find.sums = key; find.more = 40; redraw(); })];
  if (find.sums) {   /* every matching week added up, one row per player or team */
    const by = new Map(); hits.forEach((row) => { const key = players ? row.who : row.owner; if (!by.has(key)) by.set(key, []); by.get(key).push(row); });
    const added = [...by].map(([key, rows]) => { const played = players ? [] : [...new Set(rows.filter((row) => row.opp).map((row) => row.game))]; return { key, n: rows.length, sum: total(rows, (row) => row.pts), best: Math.max(...rows.map((row) => row.pts)), teams: new Set(rows.map((row) => row.owner)).size, seasons: new Set(rows.map((row) => row.season)).size, wins: played.filter((row) => row.won).length, games: played.length }; });
    const cols = [
      { key: 'name', head: players ? 'Player' : 'Team', left: true, low: true, value: (r) => (players ? r.key.name : teamName(r.key)), cell: (r) => { if (!players) return teamName(r.key); const box = html('div', 'af-who2'); box.append(playerButton(r.key.pid, r.key.name), html('span', 'af-psub', posName(r.key.pos))); return box; } },
      { key: 'sum', head: 'Total', tip: 'Points in all matching weeks', value: (r) => r.sum, cell: (r) => html('b', '', num(r.sum, 1)) }, { key: 'n', head: 'Weeks', value: (r) => r.n, cell: (r) => num(r.n) }, { key: 'avg', head: 'Avg', value: (r) => r.sum / r.n, cell: (r) => num(r.sum / r.n, 1) }, { key: 'best', head: 'Best', value: (r) => r.best, cell: (r) => num(r.best, 1) }, { key: 'seasons', head: 'Seasons', value: (r) => r.seasons, cell: (r) => num(r.seasons) },
      players ? { key: 'teams', head: 'Teams', tip: 'AFFL teams in the matching weeks', value: (r) => r.teams, cell: (r) => num(r.teams) } : { key: 'wins', head: 'Record', value: (r) => ratio(r.wins, r.games), cell: (r) => (r.games ? r.wins + '-' + (r.games - r.wins) : '\u2014') },
    ];
    if (!cols.some((col) => col.key === find.sort.key)) find.sort = { key: 'sum', down: true };
    const more = html('button', 'af-view', 'Show more'); more.type = 'button'; more.addEventListener('click', () => { find.more += 60; redraw(); });
    say([plural(added.length, players ? 'player' : 'team')], added.length === 1 ? ' matches' : ' match', hits.length ? ', with ' : '.', ...(hits.length ? [[num(total(hits, (row) => row.pts))], ' points in ' + plural(hits.length, players ? 'player week' : 'team week') + '.'] : []));
    $('finder-body').replaceChildren(...views, form, panel(players ? 'Player totals' : 'Team totals', 'Every matching week added together. Pick a heading to sort.' + (early ? ' ' + early : ''), added.length ? grid(cols, sorted(added, cols, find.sort).slice(0, find.more), find.sort, (sort) => { find.sort = sort; redraw(); }) : html('p', 'af-msg', 'Nothing matches. Loosen a filter.'), ...(added.length > find.more ? [more] : [])));
    return;
  }
  say([num(hits.length)], players ? ' player weeks match' : ' team weeks match', hits.length ? ', averaging ' : '.', ...(hits.length ? [[n1(avg(hits.map((row) => row.pts)))], ' points.'] : []));
  const when = { key: 'w', head: 'When', left: true, cell: (row) => row.season + ' Week ' + row.week }; const points = { key: 'p', head: 'Points', cell: (row) => html('b', '', num(row.pts, 1)) };
  const cols = players ? [points, { key: 'n', head: 'Player', left: true, cell: (row) => { const box = html('div', 'af-who2'); box.append(playerButton(row.who.pid, row.who.name), html('span', 'af-psub', posName(row.who.pos) + (row.club ? ' \u00b7 ' + row.club : ''))); return box; } }, when, { key: 't', head: 'Team', left: true, cell: (row) => teamName(row.owner) }, { key: 'o', head: 'Against', left: true, cell: (row) => (row.opp ? teamName(row.opp) : 'Bye') }, { key: 's', head: 'Lineup', left: true, cell: (row) => ['Benched', 'Started', 'Injured reserve'][row.status] + (row.status !== STARTED && row.ideal ? ', should have started' : '') }]
    : [points, { key: 't', head: 'Team', left: true, cell: (row) => teamName(row.owner) }, when, { key: 'o', head: 'Against', left: true, cell: (row) => (row.opp ? teamName(row.opp) : 'Bye') }, { key: 'r', head: 'Result', left: true, cell: (row) => (row.opp ? (row.won ? 'Won by ' : 'Lost by ') + num(Math.abs(row.game.pts - row.game.opts), 1) + (row.split ? ' over two weeks' : '') : '\u2014') }, { key: 'b', head: 'Best lineup', cell: (row) => (row.best ? num(row.best, 1) : '\u2014') }];
  const more = html('button', 'af-view', 'Show more'); more.type = 'button'; more.addEventListener('click', () => { find.more += 60; redraw(); });
  $('finder-body').replaceChildren(...views, form, panel(players ? 'Player weeks' : 'Team weeks', early || null, hits.length ? grid(cols, hits.slice(0, find.more), {}, null) : html('p', 'af-msg', 'Nothing matches. Loosen a filter.'), ...(hits.length > find.more ? [more] : [])));
}

const PAGES = { playoffs: drawPlayoffs, draft: drawDraft, flow: drawFlow, season: drawSeason, rivalry: drawRivalry, players: drawPlayers, profiler: drawProfiler, lab: drawLab, finder: drawFinder };
$('profile-close').addEventListener('click', () => $('profile').close());
$('profile').addEventListener('click', (event) => { if (event.target === $('profile')) $('profile').close(); });
$('profile').addEventListener('close', () => {
  if (!profile.pid) return;   /* closed by the Back button */
  profile.pid = null; if (profile.back) history.back(); else setHash(); profile.back = false;
});

function readHash() {
  const [path, query] = location.hash.slice(1).split('?'); const [page, pid] = path.split('/'); const ask = new URLSearchParams(query || '');
  if (SIDES[page]) { state.side = page; state.page = 'wheel'; } else state.page = PAGES[page] ? page : 'wheel';
  const span = ask.get('season'); state.season = span === ALL ? ALL : M.seasons.includes(Number(span)) ? Number(span) : M.latest;
  const team = ask.get('team'); state.team = M.byOwner.has(team) ? team : LEAGUE; if (!inLeague()) { rival.a = team; rival.b = null; if (!everySeason() && !teamsIn(state.season).includes(team)) state.season = M.byOwner.get(team)[M.byOwner.get(team).length - 1].season; }
  return ask.get('player') || pid || null;
}
window.addEventListener('popstate', () => {
  if (!M) return; const pid = readHash(); const box = $('profile'); profile.pid = pid; redraw();
  if (pid) openProfile(pid, true); else if (box.open) { profile.back = false; box.close(); }
});
let width = document.documentElement.clientWidth;
window.addEventListener('resize', () => { fitPhone(); const now = document.documentElement.clientWidth; if (now !== width) { width = now; redraw(); if (profile.pid) drawProfile(); } });
fetch('identity.json' + STAMP).then((response) => { if (!response.ok) throw new Error(response.status); return response.json(); })
  .then((data) => { load(data); drawPickers(); const pid = readHash(); if (pid) profile.pid = pid; redraw(); if (pid) openProfile(pid, true); })
  .catch((error) => { console.error(error); $('wheel').classList.remove('dash-skeleton'); $('wheel').replaceChildren(html('p', 'af-msg', 'Failed to load')); });
