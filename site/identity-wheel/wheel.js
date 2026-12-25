/* The identity wheel, shared state and helpers. league.js holds the other pages and starts the app. */
const LEAGUE = 'AFFL', OTHER = 'OTHER', ALL = 'all';   // ALL is the season value for every season together
const P = {
  QB: { one: 'quarterback', many: 'quarterbacks', tag: 'QB' }, RB: { one: 'running back', many: 'running backs', tag: 'RB' },
  WR: { one: 'wide receiver', many: 'wide receivers', tag: 'WR' }, TE: { one: 'tight end', many: 'tight ends', tag: 'TE' },
  FLEX: { one: 'flex', many: 'flex starters', tag: 'Flex' }, DST: { one: 'D/ST', many: 'D/STs', tag: 'D/ST' }, K: { one: 'kicker', many: 'kickers', tag: 'K' },
};
const cap = (text) => text[0].toUpperCase() + text.slice(1);
const pair = (pos) => pos === 'RB' || pos === 'WR';
/* each metric: slice label, full name, meaning, unit counted, and whether a low number is the good one */
const METRICS = {
  edge: { short: (p) => P[p].tag + ' edge', name: (p) => cap(P[p].one) + ' edge', unit: 'weeks',
    def: (p) => pair(p) ? 'Weeks the best two started ' + P[p].many + ' outscored the opponent\u2019s best two.' : 'Weeks the started ' + P[p].one + ' outscored the opponent\u2019s.' },
  decides: { short: (p) => P[p].tag + ' decides', name: (p) => cap(P[p].one) + ' decides it', unit: 'games',
    def: (p) => 'Games won by the team that got more points from its ' + (pair(p) ? P[p].many : P[p].one) + '. An even split would be 50%.' },
  top: { short: (p) => p + '1 week', name: (p) => p + '1 weeks', unit: 'starts', def: (p) => 'Starts that finished top 12 among every NFL ' + P[p].one + ' that week.' },
  boom: { short: (p) => P[p].tag + ' boom', name: (p) => cap(P[p].one) + ' booms', unit: 'starts', def: (p) => 'Starts of ' + DATA.boom[p] + ' or more points.' },
  bust: { short: (p) => P[p].tag + ' bust', name: (p) => cap(P[p].one) + ' busts', unit: 'starts', low: true, def: (p) => 'Starts under ' + DATA.bust[p] + ' points. Lower is better.' },
  share: { short: (p) => P[p].tag + ' points', name: (p) => 'Points from ' + P[p].many, unit: 'points', def: () => 'Share of all starting points that came from the position.' },
  spend: { short: (p) => P[p].tag + ' spend', name: (p) => 'Auction money on ' + P[p].many, unit: 'dollars', def: () => 'Share of auction dollars spent at the position.' },
  drafted: { short: (p) => P[p].tag + ' drafted', name: (p) => 'Drafted ' + P[p].many, unit: 'starts', def: () => 'Starts by a player the team drafted itself. The rest came by trade or pickup.' },
  calls: { short: (p) => P[p].tag + ' calls', name: (p) => cap(P[p].one) + ' start/sit calls', unit: 'points', def: () => 'Points the started players scored, out of the most the roster could have scored in the same spots.' },
  snaps: { short: (p) => P[p].tag + ' snaps', name: (p) => cap(P[p].one) + ' snap share', unit: 'snaps', usage: true, def: () => 'Share of his NFL offense\u2019s snaps the starter was on the field for.' },
  carries: { short: (p) => P[p].tag + ' carries', name: (p) => cap(P[p].one) + ' carry share', unit: 'carries', usage: true, def: () => 'Share of his NFL team\u2019s carries.' },
  targets: { short: (p) => P[p].tag + ' targets', name: (p) => cap(P[p].one) + ' target share', unit: 'targets', usage: true, def: () => 'Share of his NFL team\u2019s targets.' },
  air: { short: (p) => P[p].tag + ' air yds', name: (p) => cap(P[p].one) + ' air yards share', unit: 'air yards', usage: true, def: () => 'Share of his NFL team\u2019s passing distance thrown his way, caught or not.' },
  redzone: { short: (p) => P[p].tag + ' red zone', name: (p) => cap(P[p].one) + ' red zone share', unit: (p) => ({ QB: 'plays', RB: 'chances' })[p] || 'targets', usage: true,
    def: (p) => ({ QB: 'Share of his NFL team\u2019s plays inside the 20 that he threw or ran himself.', RB: 'Share of his NFL team\u2019s carries and targets inside the 20.' })[p] || 'Share of his NFL team\u2019s targets inside the 20.' },
  comp: { short: () => 'QB comp', name: () => 'Completion rate', unit: 'throws', usage: true, def: () => 'Throws completed by started quarterbacks.' },
  success: { short: () => 'QB success', name: () => 'Dropback success rate', unit: 'dropbacks', usage: true, def: () => 'Dropbacks that improved his NFL team\u2019s expected points (nflverse success).' },
  legs: { short: () => 'QB legs', name: () => 'Quarterback points on the ground', unit: 'points', usage: true, def: () => 'Share of quarterback points from rushing yards and touchdowns.' },
  rbflex: { short: () => 'RB flex', name: () => 'Running back in the flex', unit: 'weeks', def: () => 'Weeks the extra starter was a running back.' },
  wrflex: { short: () => 'WR flex', name: () => 'Wide receiver in the flex', unit: 'weeks', def: () => 'Weeks the extra starter was a wide receiver.' },
  ten: { short: () => 'Flex 10+', name: () => 'Double-digit flex weeks', unit: 'weeks', def: () => 'Weeks the extra starter, the lowest scorer at his position, still reached 10 points.' },
  stream: { short: (p) => P[p].tag + ' streamed', name: (p) => 'Streamed ' + P[p].many, unit: 'starts', def: () => 'Starts by a pickup from waivers or free agency, not a drafted or traded player.' },
};
const SIDES = {
  scoring: { desc: 'What each position gives a lineup, week to week.', groups: ['QB', 'RB', 'WR', 'TE'].map((pos) => [pos, ['edge', 'top', 'boom', 'bust']]) },
  build: { desc: 'Where the money goes, where the points come from and how well the lineup gets set.', groups: ['QB', 'RB', 'WR', 'TE'].map((pos) => [pos, ['spend', 'share', 'drafted', 'calls']]) },
  usage: { desc: 'How big a role each starter had on his real NFL team, from nflverse.', groups: [['QB', ['comp', 'success', 'legs', 'redzone']], ['RB', ['snaps', 'carries', 'targets', 'redzone']], ['WR', ['snaps', 'targets', 'air', 'redzone']], ['TE', ['snaps', 'targets', 'air', 'redzone']]] },
  flex: { desc: 'The three spots most lineups fill last.', groups: [['FLEX', ['edge', 'rbflex', 'wrflex', 'ten']], ['DST', ['edge', 'boom', 'bust', 'stream']], ['K', ['edge', 'boom', 'bust', 'stream']]] },
};
const CORNERS = ['tl', 'tr', 'br', 'bl'];
const SVGNS = 'http://www.w3.org/2000/svg';
const $ = (id) => document.getElementById(id);
const state = { page: 'wheel', side: 'scoring', view: 'chart', season: null, team: LEAGUE, picked: {} };
let DATA = null; let M = null;

function svg(tag, attrs, parent) {
  const node = document.createElementNS(SVGNS, tag);
  for (const key in attrs) node.setAttribute(key, attrs[key]);
  if (parent) parent.appendChild(node);
  return node;
}
function html(tag, cls, text) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
}
const num = (n, digits = 0) => n.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
const pct = (row) => 100 * row.hits / row.chances;
const whole = (row) => Math.round(pct(row)) + '%';
const ordinal = (n) => n + (n % 100 > 10 && n % 100 < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th');
const logoOf = (owner) => (window.AFFL_LOGOS || {})[owner] || '';
function logoImg(owner, cls) { const img = html('img', cls); img.alt = ''; img.src = logoOf(owner); return img; }
function pressable(node, run) {
  node.addEventListener('click', run);
  node.addEventListener('keydown', (event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); run(); } });
}

function load(data) {
  DATA = data;
  const rates = new Map();
  const add = (who, season, metric, hits, chances) => {
    const key = who + '|' + season + '|' + metric; const row = rates.get(key) || { hits: 0, chances: 0 };
    row.hits += hits; row.chances += chances; rates.set(key, row);
  };
  const both = (who, season, metric, hits, chances) => { add(who, season, metric, hits, chances); add(who, ALL, metric, hits, chances); };
  data.rates.forEach(([owner, season, metric, hits, chances]) => { both(owner, season, metric, hits, chances); both(LEAGUE, season, metric, hits, chances); });
  const teams = data.teams.map(([season, owner, manager, name, wins, losses, ties]) => ({ season, owner, manager, name, wins, losses, ties }));
  const seasons = [...new Set(teams.map((row) => row.season))].sort((a, b) => a - b);
  const metrics = [...new Set(data.rates.map((row) => row[2]))];
  metrics.forEach((metric) => seasons.forEach((season) => seasons.forEach((other) => {
    const row = rates.get(LEAGUE + '|' + other + '|' + metric);
    if (other !== season && row) add(OTHER, season, metric, row.hits, row.chances);
  })));
  metrics.forEach((metric) => { const row = rates.get(LEAGUE + '|' + seasons[seasons.length - 1] + '|' + metric); if (row) rates.set(OTHER + '|' + ALL + '|' + metric, row); });   /* all seasons together are held up against the latest one */
  const byOwner = new Map();
  teams.forEach((row) => { if (!byOwner.has(row.owner)) byOwner.set(row.owner, []); byOwner.get(row.owner).push(row); });
  M = { rates, teams, seasons, byOwner, latest: seasons[seasons.length - 1] };
  state.season = M.latest;
}
const inLeague = () => state.team === LEAGUE;
const rate = (who, season, metric) => M.rates.get(who + '|' + season + '|' + metric);
const benchOf = () => (inLeague() ? OTHER : LEAGUE);
const benchName = () => (inLeague() ? (everySeason() ? M.latest + ' season' : 'Other AFFL seasons') : 'AFFL average');
const nameOf = (owner) => { const list = M.byOwner.get(owner); return list[list.length - 1].name; };
const everySeason = () => state.season === ALL;
const inSpan = (season, span = state.season) => (span === ALL ? season >= M.seasons[0] : season === span);
const spanIn = (span = state.season) => (span === ALL ? 'since ' + M.seasons[0] : 'in ' + span);
const teamsIn = (span) => (span === ALL ? [...M.byOwner.keys()] : M.teams.filter((row) => row.season === span).map((row) => row.owner));

/* the slices of the wheel in view. Across the whole league an edge is always half, so there it becomes how often the edge decides the game. */
function slicesOf() {
  return SIDES[state.side].groups.flatMap(([pos, kinds], g) => kinds.map((kind) => {
    const use = kind === 'edge' && inLeague() ? 'decides' : kind; const metric = METRICS[use];
    return { slot: kind + '_' + pos, id: use + '_' + pos, rankId: kind + '_' + pos, kind: use, pos, g, cls: 'af-g' + (g + 1), short: metric.short(pos), name: metric.name(pos), def: metric.def(pos), unit: typeof metric.unit === 'function' ? metric.unit(pos) : metric.unit, usage: metric.usage, low: metric.low };
  }));
}
function counted(slice, row) {
  if (slice.unit === 'dollars') return '$' + num(row.hits) + ' of $' + num(row.chances);
  return num(row.hits) + ' of ' + num(row.chances) + ' ' + slice.unit;
}
function better(slice, a, b) { return slice.low ? pct(a) - pct(b) : pct(b) - pct(a); }

/* how unusual a slice is: its gap from the average, in typical team-to-team gaps */
function standout(slices) {
  let best = null;
  slices.forEach((slice) => {
    const own = rate(state.team, state.season, slice.id); const ref = rate(benchOf(), state.season, slice.id);
    if (!own || !ref) return;
    const field = (inLeague() ? M.seasons.map((season) => rate(LEAGUE, season, slice.id)) : teamsIn(state.season).map((owner) => rate(owner, state.season, slice.id))).filter(Boolean).map(pct);
    const mean = field.reduce((a, b) => a + b, 0) / field.length;
    const spread = Math.sqrt(field.reduce((a, b) => a + (b - mean) ** 2, 0) / field.length) || 1;
    const score = Math.abs(pct(own) - pct(ref)) / spread;
    if (!best || score > best.score) best = { slice, own, ref, score };
  });
  return best;
}
function current(slices) {
  const kept = slices.find((slice) => slice.slot === state.picked[state.side]);
  if (kept) return kept;
  if (inLeague() && (state.side === 'scoring' || state.side === 'build')) {
    const kind = state.side === 'scoring' ? 'decides' : 'spend';
    return slices.filter((slice) => slice.kind === kind).sort((a, b) => pct(rate(LEAGUE, state.season, b.id)) - pct(rate(LEAGUE, state.season, a.id)))[0];
  }
  return standout(slices).slice;
}

function drawTake(slices) {
  const parts = []; const b = (text) => { const node = html('b', '', text); parts.push(node); }; const t = (text) => parts.push(text);
  if (inLeague() && state.side === 'scoring') {
    const top = slices.filter((slice) => slice.kind === 'decides').sort((x, y) => pct(rate(LEAGUE, state.season, y.id)) - pct(rate(LEAGUE, state.season, x.id)));
    const first = top[0]; const last = top[top.length - 1];
    t(cap(spanIn()) + ', teams that won the '); b(P[first.pos].one); t(' matchup won '); b(whole(rate(LEAGUE, state.season, first.id))); t(' of those games, the most of these four positions. The least telling was ' + P[last.pos].one + ', at '); b(whole(rate(LEAGUE, state.season, last.id))); t('.');
  } else if (inLeague() && state.side === 'build') {
    const top = slices.filter((slice) => slice.kind === 'spend').sort((x, y) => pct(rate(LEAGUE, state.season, y.id)) - pct(rate(LEAGUE, state.season, x.id)))[0];
    t(cap(P[top.pos].many) + ' took '); b(whole(rate(LEAGUE, state.season, top.id))); t(' of the auction money ' + spanIn() + ' and scored '); b(whole(rate(LEAGUE, state.season, 'share_' + top.pos))); t(' of the starting points.');
  } else {
    const top = standout(slices);
    const small = top.slice.name.replace(/^[A-Z](?=[a-z])/, (c) => c.toLowerCase());
    if (inLeague() && everySeason()) { t('Since ' + M.seasons[0] + ', the number ' + M.latest + ' has moved furthest from is '); b(small); t(': '); b(whole(top.own)); t(' over all seasons, '); b(whole(top.ref)); t(' in ' + M.latest + '.'); }
    else { t((inLeague() ? 'The biggest shift ' : 'What sets this team apart ') + spanIn() + ' is '); b(small); t(': '); b(whole(top.own)); t(inLeague() ? ' against ' : ' against an AFFL average of '); b(whole(top.ref)); t(inLeague() ? ' across other seasons since 2018.' : '.'); }
  }
  $('take').replaceChildren(...parts);
}

function drawPickers() {
  const current = []; const former = [];
  M.byOwner.forEach((list, owner) => { const last = list[list.length - 1]; (last.season === M.latest ? current : former).push(new Option(last.name, owner)); });
  const group = (label, list) => { const node = html('optgroup'); node.label = label; node.append(...list.sort((a, b) => a.text.localeCompare(b.text))); return node; };
  const sel = $('team-picker');
  sel.replaceChildren(new Option('Whole league', LEAGUE), group(M.latest + ' teams', current), ...(former.length ? [group('Former teams', former)] : []));
  sel.onchange = () => setTeam(sel.value);
  $('season-picker').replaceChildren(...[...M.seasons, ALL].map((season) => {
    const button = html('button', 'af-season', season === ALL ? 'All seasons' : String(season)); button.type = 'button'; button.dataset.season = season;
    button.addEventListener('click', () => { state.season = season; redraw(); });
    return button;
  }));
  const short = $('season-select'); [ALL, ...M.seasons.slice().reverse()].forEach((season) => short.append(new Option(season === ALL ? 'All seasons' : season, season)));
  short.addEventListener('change', () => { state.season = short.value === ALL ? ALL : Number(short.value); redraw(); });
}
function setTeam(owner) {
  if (owner !== state.team) step();
  state.team = owner;
  if (owner !== LEAGUE) { rival.a = owner; rival.b = null; }
  if (owner !== LEAGUE && !everySeason()) { const list = M.byOwner.get(owner); if (!list.some((row) => row.season === state.season)) state.season = list[list.length - 1].season; }
  redraw(); if (!$('controls').hidden) toTop();
}

function drawHeader() {
  $('team-picker').value = state.team;
  const played = inLeague() ? null : new Set(M.byOwner.get(state.team).map((row) => row.season));
  document.querySelectorAll('.af-season').forEach((button) => {
    const season = button.dataset.season;
    button.setAttribute('aria-pressed', String(season === String(state.season))); button.disabled = Boolean(played && season !== ALL && !played.has(Number(season)));
  });
  $('season-select').value = state.season; [...$('season-select').options].forEach((option) => { option.disabled = Boolean(played && option.value !== ALL && !played.has(Number(option.value))); });
  $('through').textContent = (everySeason() ? 'Everything since ' + M.seasons[0] + ' added together. ' : '') + M.latest + ' runs through Week ' + DATA.through[M.latest] + '.';
  const text = html('div');
  if (inLeague()) {
    text.append(html('h2', 'af-who-name', 'The whole league'), html('p', 'af-who-sub', teamsIn(state.season).length + ' teams, every starting lineup ' + (everySeason() ? 'since ' : 'of ') + (everySeason() ? M.seasons[0] : state.season)));
  } else {
    const list = M.byOwner.get(state.team).filter((item) => inSpan(item.season)); const sum = (key) => list.reduce((a, item) => a + item[key], 0); const row = { manager: list[list.length - 1].manager, wins: sum('wins'), losses: sum('losses'), ties: sum('ties') };
    text.append(html('h2', 'af-who-name', nameOf(state.team)), html('p', 'af-who-sub', row.manager + ' \u00b7 ' + row.wins + '-' + row.losses + (row.ties ? '-' + row.ties : '') + (everySeason() ? ' over ' + list.length + ' regular season' + (list.length === 1 ? '' : 's') + ' since ' + M.seasons[0] : ' in the ' + state.season + ' regular season')));
  }
  $('who').replaceChildren(logoImg(state.team, 'af-who-logo'), text);
  $('desc').textContent = SIDES[state.side].desc;
  $('caption').textContent = 'The solid mark is ' + (inLeague() ? (everySeason() ? 'the ' + M.latest + ' season alone.' : 'the AFFL\u2019s other seasons since 2018.') : 'the AFFL average ' + (everySeason() ? 'since ' + M.seasons[0] + '.' : 'that season.')) + (state.view === 'chart' ? ' Slice area is true to scale, so the dashed 25%, 50% and 75% rings are not evenly spaced.' : '') + ' Pick any slice.';
  document.querySelectorAll('.af-tab').forEach((tab) => { const on = tab.dataset.side === state.side; tab.setAttribute('aria-selected', String(on)); tab.tabIndex = on ? 0 : -1; });
}

/* corner cards: points per start at each position */
function drawCards() {
  const stage = document.querySelector('.af-stage'); stage.querySelectorAll('.af-card').forEach((card) => card.remove());
  SIDES[state.side].groups.forEach(([pos], g) => {
    const id = 'ppg_' + pos; const per = (row) => row.hits / row.chances;
    const card = html('div', 'af-card af-card-' + (SIDES[state.side].groups.length === 3 && g === 2 ? 'bl' : CORNERS[g]) + ' af-g' + (g + 1));
    const own = rate(state.team, state.season, id); const big = html('p', 'af-card-ppg');
    card.append(html('h3', 'af-card-name', pos === 'DST' ? 'D/ST' : cap(P[pos].one)), big);
    if (own) {
      big.append(num(per(own), 1), ' ', html('small', '', 'pts a start'));
      let line;
      if (inLeague()) line = num(per(rate(OTHER, state.season, id)), 1) + (everySeason() ? ' in ' + M.latest : ' in other seasons');
      else {
        const field = teamsIn(state.season).map((owner) => per(rate(owner, state.season, id)));
        line = ordinal(1 + field.filter((value) => value > per(own) + 1e-9).length) + ' of ' + field.length + '. AFFL average ' + num(per(rate(LEAGUE, state.season, id)), 1);
      }
      card.append(html('p', 'af-card-text', line));
    } else big.textContent = '\u2014';
    stage.append(card);
  });
}

function drawWheel(slicesIn, chosen) {
  const el = $('wheel'); el.classList.remove('dash-skeleton');
  const focused = el.contains(document.activeElement) ? document.activeElement.getAttribute('data-slot') : null;
  const W = Math.max(250, el.clientWidth);
  const wide = W >= 600; const mid = W >= 440;
  const margin = wide ? 136 : mid ? 104 : 78; const pad = wide ? 30 : 36; const labelSize = wide ? 13 : mid ? 11.5 : 10.5;
  const D = Math.max(140, Math.min(W - 2 * margin, 500));
  const R = D / 2; const r0 = 0.18 * R; const cx = W / 2; const cy = pad + R; const H = D + 2 * pad;
  const big = R >= 150; const chipW = big ? 44 : 33; const chipH = big ? 22 : 17; const chipSize = big ? 13 : 10.5;
  const radius = (value) => Math.sqrt(r0 * r0 + (R * R - r0 * r0) * Math.min(100, Math.max(0, value)) / 100);
  const point = (angle, r) => [cx + r * Math.sin(angle), cy - r * Math.cos(angle)];
  const fix = (n) => Math.round(n * 100) / 100;
  const arc = (a0, a1, r) => { const [x0, y0] = point(a0, r); const [x1, y1] = point(a1, r); return 'M' + fix(x0) + ',' + fix(y0) + 'A' + fix(r) + ',' + fix(r) + ' 0 0 1 ' + fix(x1) + ',' + fix(y1); };
  const sector = (a0, a1, inner, outer) => {
    const [x2, y2] = point(a1, inner); const [x3, y3] = point(a0, inner);
    return arc(a0, a1, outer) + 'L' + fix(x2) + ',' + fix(y2) + 'A' + fix(inner) + ',' + fix(inner) + ' 0 0 0 ' + fix(x3) + ',' + fix(y3) + 'Z';
  };
  const step = 2 * Math.PI / slicesIn.length;
  const slices = slicesIn.map((slice, i) => {
    const a0 = -Math.PI / 2 + i * step; const own = rate(state.team, state.season, slice.id); const ref = rate(benchOf(), state.season, slice.id);
    return { ...slice, a0, a1: a0 + step, mid: a0 + step / 2, own, ref, value: own ? pct(own) : 0 };
  });
  const root = svg('svg', { class: 'af-wsvg', viewBox: '0 0 ' + W + ' ' + H, role: 'group', 'aria-label': (inLeague() ? 'Whole league' : nameOf(state.team)) + ', ' + spanIn() + ', identity wheel by position.' });
  const layer = () => svg('g', {}, root);
  const tracks = layer(); const fills = layer(); const rings = layer(); const benches = layer(); const marks = layer(); const hits = layer(); const labels = layer(); const chips = layer();
  slices.forEach((slice) => {
    svg('path', { class: 'af-wtrack ' + slice.cls, d: sector(slice.a0, slice.a1, r0, R) }, tracks);
    slice.fill = svg('path', { class: 'af-wslice ' + slice.cls, d: sector(slice.a0, slice.a1, r0, radius(slice.value)) }, fills);
    if (slice.ref) {
      const d = arc(slice.a0 + 0.03, slice.a1 - 0.03, radius(pct(slice.ref)));
      svg('path', { class: 'af-wbench-u', d }, benches); svg('path', { class: 'af-wbench', d }, benches);
    }
  });
  [25, 50, 75].forEach((value) => svg('circle', { class: 'af-wring', cx, cy, r: fix(radius(value)) }, rings));
  const on = slices.find((slice) => slice.id === chosen.id);
  if (on) { const d = sector(on.a0, on.a1, r0, R); svg('path', { class: 'af-wsel-u', d }, marks); svg('path', { class: 'af-wsel', d }, marks); }
  svg('circle', { class: 'af-whub', cx, cy, r: fix(r0 - 1) }, marks);
  svg('circle', { cx, cy, r: fix(r0 - 3) }, svg('clipPath', { id: 'af-hub' }, svg('defs', {}, root)));
  svg('image', { href: logoOf(state.team), x: fix(cx - r0 + 3), y: fix(cy - r0 + 3), width: fix(2 * r0 - 6), height: fix(2 * r0 - 6), preserveAspectRatio: 'xMidYMid slice', 'clip-path': 'url(#af-hub)', 'pointer-events': 'none' }, marks);

  const tip = html('div', 'af-tip'); tip.style.display = 'none';
  const showTip = (slice, x, y) => {
    const lines = [html('div', 'af-tip-name ' + slice.cls, slice.name), html('div', 'af-tip-val', slice.own ? whole(slice.own) + ' (' + counted(slice, slice.own) + ')' : 'Nothing to count')];
    if (slice.ref) lines.push(html('div', '', benchName() + ' ' + whole(slice.ref)));
    lines.push(html('div', 'af-tip-def', slice.def));
    tip.replaceChildren(...lines); tip.style.display = 'block';
    const box = el.getBoundingClientRect(); const tw = tip.offsetWidth; const th = tip.offsetHeight;
    const k = box.width / el.offsetWidth || 1; const wide = el.offsetWidth; const tall = el.offsetHeight; const px = (x - box.left) / k; const py = (y - box.top) / k; let left = px + 14; let top = py + 14;
    if (left + tw > wide - 4) left = Math.max(4, px - tw - 14);
    if (top + th > tall - 4) top = Math.max(4, py - th - 14);
    tip.style.left = left + 'px'; tip.style.top = top + 'px';
  };
  const hideTip = () => { tip.style.display = 'none'; };
  slices.forEach((slice) => {
    const hit = svg('path', { class: 'af-whit', d: sector(slice.a0, slice.a1, r0, R), tabindex: '0', role: 'button', 'data-slot': slice.slot, 'aria-label': slice.name + ', ' + (slice.own ? whole(slice.own) : 'nothing to count') + '. Show details.' }, hits);
    hit.addEventListener('pointerenter', (event) => { slice.fill.classList.add('is-hot'); showTip(slice, event.clientX, event.clientY); });
    hit.addEventListener('pointermove', (event) => showTip(slice, event.clientX, event.clientY));
    hit.addEventListener('pointerleave', () => { slice.fill.classList.remove('is-hot'); hideTip(); });
    hit.addEventListener('focus', () => {
      if (!hit.matches(':focus-visible')) return;
      const box = root.getBoundingClientRect(); const [px, py] = point(slice.mid, radius(slice.value));
      showTip(slice, box.left + px * box.width / W, box.top + py * box.height / H);
    });
    hit.addEventListener('blur', hideTip);
    pressable(hit, () => { state.picked[state.side] = slice.slot; redraw(); });
  });
  el.replaceChildren(root, tip);

  const lineH = labelSize * 1.18;
  slices.forEach((slice) => {
    const right = Math.sin(slice.mid) >= 0; const [x, y] = point(slice.mid, R + (wide ? 14 : 9));
    const text = svg('text', { class: 'af-wlabel' + (slice.id === chosen.id ? ' is-on' : ''), 'font-size': labelSize, 'text-anchor': right ? 'start' : 'end' }, labels);
    const label = slice.short.toUpperCase(); text.textContent = label;
    const cut = label.indexOf(' ');
    const lines = text.getComputedTextLength() > (right ? W - x : x) - 2 && cut > 0 ? [label.slice(0, cut), label.slice(cut + 1)] : [label];
    const blockY = y - Math.cos(slice.mid) * (lines.length * lineH / 2);
    text.textContent = '';
    lines.forEach((line, i) => { svg('tspan', { x: fix(x), y: fix(blockY - (lines.length - 1) * lineH / 2 + i * lineH + labelSize * 0.35) }, text).textContent = line; });
  });

  /* chips sit just past the slice tip or its mark, pushed outward when they would overlap */
  const placed = [];
  const overlaps = (a, b) => Math.abs(a.x - b.x) < chipW + 2 && Math.abs(a.y - b.y) < chipH + 2;
  slices.filter((slice) => slice.own).sort((a, b) => b.value - a.value).forEach((slice) => {
    const edge = Math.max(radius(slice.value), slice.ref ? radius(pct(slice.ref)) : 0); const maxR = R - chipH / 2 - 1;
    let r = Math.min(maxR, Math.max(r0 + chipH / 2 + 3, edge + chipH / 2 + 5)); let spot = point(slice.mid, r);
    while (r < maxR && placed.some((other) => overlaps({ x: spot[0], y: spot[1] }, other))) { r = Math.min(maxR, r + 2); spot = point(slice.mid, r); }
    placed.push({ x: spot[0], y: spot[1] });
    const group = svg('g', { class: slice.cls }, chips);
    if (r - edge > chipH + 6) { const [tx, ty] = point(slice.mid, edge + 4); svg('line', { class: 'af-wlink', x1: fix(tx), y1: fix(ty), x2: fix(spot[0]), y2: fix(spot[1]) }, group); }
    svg('rect', { class: 'af-wchip', x: fix(spot[0] - chipW / 2), y: fix(spot[1] - chipH / 2), width: chipW, height: chipH, rx: 4 }, group);
    svg('text', { class: 'af-wchiptext', x: fix(spot[0]), y: fix(spot[1]), dy: '0.36em', 'font-size': chipSize }, group).textContent = whole(slice.own);
  });
  if (focused) { const again = el.querySelector('[data-slot="' + focused + '"]'); if (again) again.focus(); }
}

function drawList(slices) {
  $('list').replaceChildren(...SIDES[state.side].groups.map(([pos], g) => {
    const group = html('div', 'af-group af-g' + (g + 1)); const head = html('div', 'af-group-head');
    head.append(html('h3', 'af-group-name', pos === 'DST' ? 'D/ST' : cap(P[pos].one)), html('span', 'af-usage', 'How often')); group.append(head);
    slices.filter((slice) => slice.g === g).forEach((slice) => {
      const own = rate(state.team, state.season, slice.id); const ref = rate(benchOf(), state.season, slice.id);
      const row = html('div', 'af-row'); row.tabIndex = 0; row.setAttribute('role', 'button');
      const text = html('div', 'af-row-text'); text.append(html('span', 'af-row-name', slice.name), html('span', 'af-row-def', slice.def));
      const meter = html('span', 'af-meter');
      if (own) {
        const track = html('span', 'af-track'); const fill = html('span', 'af-fill'); fill.style.width = pct(own) + '%'; track.append(fill);
        if (ref) { const tick = html('span', 'af-tick'); tick.style.left = pct(ref) + '%'; track.append(tick); }
        meter.append(track, html('span', 'af-val', whole(own)));
      } else meter.textContent = '\u2014';
      row.append(text, meter); group.append(row);
      pressable(row, () => { state.picked[state.side] = slice.slot; redraw(); $('detail').scrollIntoView({ block: 'nearest' }); });
    });
    return group;
  }));
}

/* picked slice: number, comparison, history */
function drawDetail(slice) {
  const el = $('detail'); const own = rate(state.team, state.season, slice.id); const ref = rate(benchOf(), state.season, slice.id);
  const focused = el.contains(document.activeElement) ? document.activeElement.getAttribute('data-season') : null;
  const wrap = html('div', 'af-d ' + slice.cls); const info = html('div', 'af-d-info');
  info.append(html('div', 'af-d-group', slice.pos === 'DST' ? 'D/ST' : P[slice.pos].one), html('h2', 'af-d-name', slice.name), html('p', 'af-d-def', slice.def));
  if (own) { const figs = html('div', 'af-d-figs'); figs.append(html('span', 'af-d-big', whole(own)), html('span', 'af-small', counted(slice, own) + ' ' + spanIn())); info.append(figs); }
  if (ref) { const line = html('div', 'af-d-line', benchName() + ': '); line.append(html('b', '', whole(ref))); info.append(line); }
  const plot = html('div', 'af-d-plot'); wrap.append(info, plot); el.replaceChildren(wrap);

  const W = Math.max(240, plot.clientWidth); const H = 190; const top = 26; const bottom = 26;
  const band = W / M.seasons.length; const barW = Math.min(50, band * 0.64);
  const mine = M.seasons.map((season) => rate(state.team, season, slice.id)); const theirs = M.seasons.map((season) => (inLeague() ? undefined : rate(LEAGUE, season, slice.id)));
  const peak = Math.max(1, ...mine.concat(theirs).filter(Boolean).map(pct));
  const scale = (v) => (H - top - bottom) * v / peak; const baseY = H - bottom;
  const root = svg('svg', { class: 'af-hsvg', viewBox: '0 0 ' + W + ' ' + H, role: 'group', 'aria-label': slice.name + ' by season.' }, plot);
  M.seasons.forEach((season, i) => {
    const row = mine[i]; const x = i * band + band / 2; const on = season === state.season;
    if (row) {
      const h = Math.max(1, scale(pct(row))); const r = Math.min(4, h / 2); const left = x - barW / 2; const y = baseY - h; let topY = y;
      svg('path', { class: 'af-hbar' + (on ? ' is-on' : ''), d: 'M' + left + ',' + baseY + 'V' + (y + r) + 'Q' + left + ',' + y + ' ' + (left + r) + ',' + y + 'H' + (left + barW - r) + 'Q' + (left + barW) + ',' + y + ' ' + (left + barW) + ',' + (y + r) + 'V' + baseY + 'Z' }, root);
      if (theirs[i]) {
        const ty = baseY - scale(pct(theirs[i])); topY = Math.min(y, ty); const d = 'M' + (x - barW / 2 - 3) + ',' + ty + 'H' + (x + barW / 2 + 3);
        svg('path', { class: 'af-wbench-u', d, style: 'stroke:var(--color-panel)' }, root); svg('path', { class: 'af-wbench', d }, root);
      }
      svg('text', { class: 'af-hval' + (on ? ' is-on' : ''), x, y: topY - 8 }, root).textContent = whole(row);
    }
    svg('text', { class: 'af-hyear' + (on ? ' is-on' : ''), x, y: H - 7 }, root).textContent = band >= 44 ? String(season) : '\u2019' + String(season).slice(2);
    if (!row) return;
    const hit = svg('rect', { class: 'af-hhit', x: i * band + 1, y: 0, width: band - 2, height: H, rx: 4, tabindex: '0', role: 'button', 'data-season': season, 'aria-label': season + ': ' + whole(row) + '. Show this season.' }, root);
    pressable(hit, () => { state.season = season; redraw(); });
  });
  svg('line', { class: 'af-hbase', x1: 0, x2: W, y1: baseY, y2: baseY }, root);
  if (focused) { const again = el.querySelector('[data-season="' + focused + '"]'); if (again) again.focus(); }
}

/* all teams, best first */
function drawBoard(slice) {
  const el = $('board'); const id = slice.rankId; const edge = slice.kind === 'decides';
  const focused = el.contains(document.activeElement) ? document.activeElement.getAttribute('data-owner') : null;
  $('board-title').textContent = 'All ' + teamsIn(state.season).length + ' teams' + (everySeason() ? ' since ' + M.seasons[0] : '');
  $('board-note').textContent = (edge ? 'How often each team won the ' + P[slice.pos].one + ' matchup.' : slice.low ? 'Fewest ' + P[slice.pos].one + ' busts first.' : 'Ranked on the picked slice.') + ' The solid mark is the AFFL average. Pick a team to load its wheel.';
  const list = teamsIn(state.season).map((owner) => ({ owner, row: rate(owner, state.season, id) })).filter((item) => item.row).sort((a, b) => better(slice, a.row, b.row) || nameOf(a.owner).localeCompare(nameOf(b.owner)));
  const league = rate(LEAGUE, state.season, id); const peak = Math.max(1, ...list.map((item) => pct(item.row)));
  el.replaceChildren(...list.map((item) => {
    const row = html('button', 'af-teamrow ' + slice.cls); row.type = 'button'; row.dataset.owner = item.owner; row.setAttribute('aria-pressed', String(item.owner === state.team));
    const rank = 1 + list.filter((other) => better(slice, other.row, item.row) < -1e-9).length;
    const text = html('span', 'af-teamtext'); const track = html('span', 'af-track'); const fill = html('span', 'af-fill'); const tick = html('span', 'af-tick');
    fill.style.width = 100 * pct(item.row) / peak + '%'; tick.style.left = 100 * pct(league) / peak + '%';
    track.append(fill, tick); text.append(html('span', 'af-teamname', nameOf(item.owner)), track);
    row.append(html('span', 'af-rank', String(rank)), logoImg(item.owner, 'af-logo'), text, html('span', 'af-val', whole(item.row)));
    row.addEventListener('click', () => setTeam(item.owner === state.team ? LEAGUE : item.owner));
    return row;
  }));
  if (focused) { const again = el.querySelector('[data-owner="' + focused + '"]'); if (again) again.focus(); }
}

const PEOPLE_NOTE = { share: 'Points scored while in a starting lineup.', spend: 'Biggest auction prices.', calls: 'Points left on the bench by players who should have started.', bust: 'Most busts while starting.', edge: 'Weeks his team won the matchup with him in it.', decides: 'Weeks his team won the matchup with him in it.' };
function drawPeople(slice) {
  const el = $('people'); $('people-note').textContent = slice.usage ? 'Most ' + slice.unit + ' while in a starting lineup. Pick a name for his full profile.' : PEOPLE_NOTE[slice.kind] || 'Counts only the weeks each player was in a starting lineup.';
  const sums = new Map();
  DATA.people.forEach(([owner, season, metric, who, hits, chances]) => {
    if (metric !== slice.rankId || !inSpan(season) || !(inLeague() || owner === state.team)) return;
    const row = sums.get(who) || { who, hits: 0, chances: 0, owners: [] }; row.hits += hits; row.chances += chances; if (!row.owners.includes(owner)) row.owners.push(owner); sums.set(who, row);
  });
  const list = [...sums.values()].sort((a, b) => b.hits - a.hits || a.chances - b.chances || DATA.names[a.who][0].localeCompare(DATA.names[b.who][0])).slice(0, 10);
  if (!list.length) { el.replaceChildren(html('p', 'af-msg', 'Nobody to list ' + spanIn() + '.')); return; }
  const peak = list[0].hits;
  el.replaceChildren(...list.map((item) => {
    const [name, pos] = DATA.names[item.who]; const row = html('div', 'af-player ' + slice.cls); const label = html('div', 'af-pname'); label.append(playerButton(DATA.names[item.who][2], name));
    const sub = [slice.pos === 'FLEX' ? pos : '', inLeague() ? (item.owners.length > 1 ? item.owners.length + ' AFFL teams' : nameOf(item.owners[0])) : ''].filter(Boolean).join(' \u00b7 ');
    if (sub) label.append(html('span', 'af-psub', '  ' + sub));
    const count = html('div', 'af-pcount');
    if (slice.kind === 'spend') count.append(html('b', '', '$' + num(item.hits)));
    else if (slice.kind === 'share') count.append(html('b', '', num(item.hits)), ' points in ' + item.chances + (item.chances === 1 ? ' start' : ' starts'));
    else if (slice.kind === 'calls') count.append(html('b', '', num(item.hits)), ' points in ' + item.chances + (item.chances === 1 ? ' week' : ' weeks'));
    else if (slice.usage) count.append(html('b', '', whole(item)), ' ' + num(item.hits) + ' of ' + num(item.chances));
    else count.append(html('b', '', num(item.hits)), ' of ' + item.chances + (item.chances === 1 ? ' start' : ' starts'));
    const track = html('div', 'af-track'); const fill = html('span', 'af-fill'); fill.style.width = 100 * item.hits / peak + '%'; track.append(fill);
    row.append(label, count, track); return row;
  }));
}

function drawWheelPage() {
  const slices = slicesOf(); const chosen = current(slices);
  drawTake(slices);
  $('chart').hidden = state.view !== 'chart'; $('list').hidden = state.view !== 'list';
  if (state.view === 'chart') { drawCards(); drawWheel(slices, chosen); } else drawList(slices);
  drawDetail(chosen); drawBoard(chosen); drawPeople(chosen);
}
function redraw() {
  if (!M) return;
  document.querySelectorAll('[data-page]').forEach((el) => { el.hidden = el.dataset.page !== state.page; });
  document.querySelectorAll('.af-navb').forEach((button) => { if (button.dataset.go === state.page) { button.setAttribute('aria-current', 'page'); const nav = button.parentElement; nav.scrollLeft = button.offsetLeft - nav.offsetLeft - (nav.clientWidth - button.offsetWidth) / 2; } else button.removeAttribute('aria-current'); });
  $('controls').hidden = state.page === 'rivalry' || state.page === 'finder';
  $('who').hidden = $('controls').hidden;
  drawHeader();
  setHash();
  if (state.page === 'wheel') drawWheelPage(); else PAGES[state.page]();
}

const tabs = [...document.querySelectorAll('.af-tab')];
/* the address always describes what is on screen, so a shared link opens the same view; step() leaves a Back stop first */
function setHash() {
  const ask = new URLSearchParams(); if (!inLeague()) ask.set('team', state.team); if (state.season !== M.latest) ask.set('season', state.season); if (profile.pid) ask.set('player', profile.pid);
  const next = '#' + (state.page === 'wheel' ? state.side : state.page) + (String(ask) ? '?' + ask : ''); if (next !== location.hash) try { history.replaceState(null, '', next); } catch (error) { /* same cap */ }
}
function step() { try { history.pushState(null, '', location.href); } catch (error) { /* some phones cap how often this may run */ } }
/* after a jump made from far down a page, bring the top of the new view into sight */
function toTop() { const nav = document.querySelector('.af-nav'); const y = document.querySelector('.af-title').getBoundingClientRect().bottom + scrollY; if (getComputedStyle(nav).position === 'sticky' && scrollY > y) scrollTo(0, y); }
function openSide(side) { state.side = side; state.page = 'wheel'; redraw(); }
function openPage(page) { if (page !== state.page) step(); state.page = page; redraw(); toTop(); }
document.querySelectorAll('.af-navb').forEach((button) => button.addEventListener('click', () => openPage(button.dataset.go)));
tabs.forEach((tab, i) => {
  tab.addEventListener('click', () => openSide(tab.dataset.side));
  tab.addEventListener('keydown', (event) => {
    const move = { ArrowRight: 1, ArrowLeft: -1 }[event.key]; if (!move) return;
    const next = tabs[(i + move + tabs.length) % tabs.length]; openSide(next.dataset.side); next.focus();
  });
});
document.querySelectorAll('.af-view').forEach((button) => button.addEventListener('click', () => {
  state.view = button.dataset.view;
  document.querySelectorAll('.af-view').forEach((other) => other.setAttribute('aria-pressed', String(other === button)));
  redraw();
}));
