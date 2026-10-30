(async function () {
  const A = window.AFFL;
  await A.boot();
  const section = document.getElementById('complete-transactions');
  const body = section.querySelector('tbody');
  const type = document.getElementById('ledger-type');
  const status = document.getElementById('ledger-status');
  const team = document.getElementById('ledger-team');
  const search = document.getElementById('ledger-search');
  const more = document.getElementById('ledger-more');
  const summary = document.getElementById('ledger-summary');
  const label = (value) => value ? value.replace(/_/g, ' ').toLowerCase() : 'not supplied';
  let data;
  try {
    data = await A.loadJSON('transactions_2026.json');
  } catch (error) {
    summary.textContent = 'The complete 2026 transaction feed is unavailable.';
    more.hidden = true;
    return;
  }
  const names = new Map(data.teams.map((t) => [t.id, t.name]));
  const teamName = (id) => names.get(id) || (id > 0 ? `Team ${id}` : 'League');
  const slots = {0:'QB',2:'RB',3:'RB/WR',4:'WR',5:'WR/TE',6:'TE',7:'OP',16:'D/ST',17:'K',20:'Bench',21:'IR',23:'FLEX'};
  const options = (values) => values.map((v) => `<option value="${A.esc(v)}">${A.esc(label(v))}</option>`).join('');
  type.insertAdjacentHTML('beforeend', options(Object.keys(data.counts.types).sort()));
  status.insertAdjacentHTML('beforeend', options(Object.keys(data.counts.statuses).sort()));
  team.insertAdjacentHTML('beforeend', data.teams.map((t) => `<option value="${t.id}">${A.esc(t.name)}</option>`).join(''));
  let limit = 100;
  let selectedYear = A.seasonFromURL();
  function detail(item) {
    const player = item.playerId != null ? A.playerLink(item.playerId, item.player, {year:2026}) : '';
    if (item.action === 'LINEUP') return `${player}: ${A.esc(slots[item.fromSlot] || 'Unassigned')} → ${A.esc(slots[item.toSlot] || 'Unassigned')}`;
    const route = item.action === 'TRADE' || item.action === 'ACQUISITION_BUDGET_TRADE'
      ? ` · ${A.esc(teamName(item.fromTeamId))} → ${A.esc(teamName(item.toTeamId))}` : '';
    const amount = item.amount != null ? ` $${A.esc(String(item.amount))}` : '';
    return `${A.esc(label(item.action))} ${player}${amount}${route}`;
  }
  function render() {
    section.hidden = selectedYear != null && selectedYear !== 2026;
    if (section.hidden) return;
    const query = search.value.trim().toLowerCase();
    const filtered = data.events.filter((event) => {
      if (type.value && event.type !== type.value) return false;
      if (status.value && (event.status || 'NOT_SUPPLIED') !== status.value) return false;
      const allItems = [...event.items, ...event.relatedItems];
      if (team.value && ![event.teamId,...allItems.flatMap((i) => [i.fromTeamId,i.toTeamId])].includes(Number(team.value))) return false;
      const text = [event.id,event.type,event.status,teamName(event.teamId),...allItems.map((i) => i.player || '')].join(' ').toLowerCase();
      return !query || text.includes(query);
    });
    summary.textContent = `${filtered.length.toLocaleString()} of ${data.events.length.toLocaleString()} recorded 2026 events · newest first · all statuses`;
    body.innerHTML = filtered.slice(0, limit).map((event) => `<tr>
      <td class="own">${A.dateStr(event.date)}</td><td>${event.week == null ? '—' : event.week}</td>
      <td>${A.esc(teamName(event.teamId))}</td><td>${A.esc(label(event.type))}</td>
      <td>${A.esc(label(event.status))}</td><td>${event.bid == null ? '—' : '$'+A.esc(String(event.bid))}</td>
      <td>${event.items.length ? event.items.map(detail).join('<br>') : event.relatedItems.length
        ? '<span class="own">Related proposal, not event items:</span><br>'+event.relatedItems.map(detail).join('<br>')
        : '<span class="own">No player items supplied by ESPN</span>'}</td></tr>`).join('') || '<tr><td colspan="7">No events match these filters.</td></tr>';
    more.hidden = filtered.length <= limit;
  }
  for (const control of [type,status,team]) control.addEventListener('change', () => {limit=100;render();});
  search.addEventListener('input', () => {limit=100;render();});
  more.addEventListener('click', () => {limit+=100;render();});
  document.addEventListener('change', (event) => {
    if (event.target.getAttribute('aria-label') === 'Season') {
      selectedYear = event.target.value === 'all' ? null : Number(event.target.value);
      render();
    }
  });
  render();
})();
