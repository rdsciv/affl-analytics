/* ============ shared across all AFFL pages ============ */
window.AFFL = (function () {
  const C = {
    blue: '#2f7bff', blue2: '#47a8ff', ice: '#9fd8ff', steel: '#3a4a63',
    orange: '#ff7a00', fire: '#ff5a1e', gold: '#ffc400', gold2: '#ffcc33',
    green: '#93d500', red: '#ff2d1a',
    mut: '#7d8aa0', ink: '#eef4ff', grid: '#1b243366',
  };

  const bust = () => '?v=' + Date.now();
  let DATA = null;
  let MANIFEST = null;
  const yearCache = new Map();

  async function boot() {
    if (DATA) return { DATA, MANIFEST };
    [DATA, MANIFEST] = await Promise.all([
      fetch('data.json' + bust(), { cache: 'no-store' }).then((r) => r.json()),
      fetch('index_years.json' + bust(), { cache: 'no-store' }).then((r) => r.json()),
    ]);
    return { DATA, MANIFEST };
  }

  /* CHI-121/CHI-124 — ESPN athlete ids that resolved. Never invent more. */
  const HYDRATE_PLAYERS = {
    11289: { name: "Ray Rice", pos: "RB", nfl: "BAL" },
    15358: { name: "Jarrett Boykin", pos: "WR", nfl: "BUF" },
    4685720: { name: "Bryce Young", pos: "QB", nfl: "CAR" },
    14885: { name: "Doug Martin", pos: "RB" },
    11307: { name: "Jamaal Charles", pos: "RB" },
    16040: { name: "C.J. Anderson", pos: "RB" },
    14221: { name: "Doug Baldwin", pos: "WR" },
    9705: { name: "Brandon Marshall", pos: "WR" },
    11270: { name: "Jordy Nelson", pos: "WR" },
    4259308: { name: "Raheem Blackshear", pos: "RB" },
    4430871: { name: "Sean Tucker", pos: "RB" },
    3149687: { name: "Chris Brooks", pos: "RB" },
    4361417: { name: "Zack Kuntz", pos: "TE" },
    4362619: { name: "Chris Rodriguez Jr.", pos: "RB" },
    4373632: { name: "Jaren Hall", pos: "QB" },
    10452: { name: "Adrian Peterson", pos: "RB" },
    13229: { name: "Rob Gronkowski", pos: "TE" },
    14876: { name: "Ryan Tannehill", pos: "QB" },
    4571557: { name: "Spencer Shrader", pos: "K" },
  };
  function hydratePlayer(p) {
    if (!p) return p;
    const rec = HYDRATE_PLAYERS[p.pid] || HYDRATE_PLAYERS[String(p.pid)];
    if (rec && unresolvedPlayerName(p.name)) {
      p.name = rec.name;
      if (!p.pos || p.pos === "?") p.pos = rec.pos;
      if (!p.nfl) p.nfl = rec.nfl;
    } else if (unresolvedPlayerName(p.name)) {
      p.name = "";
    }
    return p;
  }
  function hydrateTree(o) {
    if (!o || typeof o !== "object") return;
    if (o.pid != null && "name" in o) hydratePlayer(o);
    if (Array.isArray(o)) { o.forEach(hydrateTree); return; }
    Object.keys(o).forEach((k) => hydrateTree(o[k]));
  }
  async function loadYear(year) {
    if (yearCache.has(year)) return yearCache.get(year);
    const d = await fetch(`years/${year}.json` + bust(), { cache: 'no-store' }).then((r) => r.json());
    const board = d && d.draft && d.draft.board;
    if (Array.isArray(board)) board.forEach(hydratePlayer);
    hydrateTree(d);
    hydratePmeta(d);
    yearCache.set(year, d);
    return d;
  }

  const years = () => {
    const listed = (MANIFEST && Array.isArray(MANIFEST.years)) ? MANIFEST.years : [];
    if (listed.length) return listed.map((y) => y.year).filter((y) => y != null).sort((a, b) => b - a);
    return Object.keys((DATA && DATA.seasons) || {}).map(Number).filter((y) => y >= 2014 && y <= DATA.latest).sort((a, b) => b - a);
  };
  const yearInfo = (y) => ((MANIFEST && MANIFEST.years) || []).find((m) => m.year === y) || {};

  function teams(year) {
    const out = {};
    (DATA.seasons[String(year)] || { teams: [] }).teams.forEach((t) => { out[t.id] = t; });
    return out;
  }
  const memberName = (id) => (DATA.members || {})[id] || '';

  /* Identity: franchise = owner. Display current team name only. */
  const MERGE = { m01: "m07", m03: "m08", m20: "m10" };
  function canon(id) {
    if (id == null || id === "") return id;
    return MERGE[String(id)] || String(id);
  }
  function franchiseRecord(id) {
    const c = canon(id);
    return ((DATA && DATA.franchises) || []).find((f) => canon(f.owner) === c) || null;
  }
  function franchiseName(id) {
    const f = franchiseRecord(id);
    return (f && f.currentName) || "";
  }
  /* Current / replacement marks. Feelers (m18) keep d9388077ba8f.jpg —
     do not point that path at Gabagooners. */
  const FRANCHISE_MARKS = {
    m19: "logos/pounders.png",
    m17: "logos/sanchitos.png",
    m02: "logos/cucks.png",
    m14: "logos/pollywogs.png",
    m22: "logos/gabagooners.png",
    m10: "logos/8392c16acb8e.jpg",
    // CHI-83: no recoverable Chewbacca artwork — locally baked CC badge only
    m04: "logos/cc-badge.png",
  };

  function isLocalLogo(src) {
    // CHI-169: only site/logos/* — absolute http(s) remotes are treated as absent.
    return !!(src && /^logos\//.test(String(src)));
  }

  function franchiseLogo(id) {
    const c = canon(id);
    if (FRANCHISE_MARKS[c]) return FRANCHISE_MARKS[c];
    if (FRANCHISE_MARKS[String(id)]) return FRANCHISE_MARKS[String(id)];
    const ys = years() || [];
    for (let i = 0; i < ys.length; i++) {
      const ts = ((DATA.seasons[String(ys[i])] || {}).teams) || [];
      for (let j = 0; j < ts.length; j++) {
        if (canon(ts[j].owner) === c && isLocalLogo(ts[j].logo)) return ts[j].logo;
      }
    }
    return "";
  }
  function franchiseTeam(id) {
    try {
      return { owner: canon(id), name: franchiseName(id) || "—", logo: franchiseLogo(id) || "" };
    } catch (e) {
      return { owner: canon(id), name: franchiseName(id) || "—", logo: "" };
    }
  }
  function shortTeam(id) {
    const n = franchiseName(id);
    const parts = String(n || "").split(/\s+/).filter(Boolean);
    return parts.length ? parts[parts.length - 1] : (n || "?");
  }

  const fmt = (n, d = 0) => (n == null || n === '' || Number.isNaN(Number(n)))
    ? '—'
    : Number(n).toLocaleString('en-US', { maximumFractionDigits: d, minimumFractionDigits: d });

  function initials(name) {
    return (name || '?').split(' ').filter(Boolean).map((x) => x[0]).join('').slice(0, 2).toUpperCase();
  }

  function logoMarkSize(cls) {
    const c = String(cls || "");
    if (/\bw1-award-logo\b/.test(c)) return 64;
    if (/\bth-logo\b/.test(c)) return 64;
    if (/\bfr-logo\b/.test(c) || /\bavatar\b/.test(c)) return 40;
    if (/\btcomp-logo\b/.test(c)) return 36;
    if (/\bsb-logo\b/.test(c)) return 30;
    if (/\bgm-logo\b/.test(c) || /\bchi114-logo\b/.test(c)) return 28;
    if (/\bmini\b/.test(c)) return 32;
    return 36;
  }
  function logoHTML(t, cls) {
    cls = cls || 'sb-logo';
    const ini = initials((t && t.name) || '?');
    const oid = t && (t.owner != null && t.owner !== "" ? t.owner : t.oid);
    const src = (oid ? franchiseLogo(oid) : "") || (t && t.logo) || "";
    const sz = logoMarkSize(cls);
    if (isLocalLogo(src)) {
      return `<img class="${cls}" src="${src}" alt="" width="${sz}" height="${sz}" loading="lazy"
        style="max-width:${sz}px;max-height:${sz}px;width:${sz}px;height:${sz}px;object-fit:contain;background:transparent"
        onerror="if(this.parentNode)this.outerHTML='<div class=&quot;${cls} fb&quot;>${ini}</div>'">`;
    }
    return `<div class="${cls} fb">${ini}</div>`;
  }

  function espnHeadshot(pid) {
    const id = Number(pid);
    if (!id || id <= 0) return "";
    return "https://a.espncdn.com/i/headshots/nfl/players/full/" + id + ".png";
  }

  function isDst(p) {
    const pos = String((p && p.pos) || "").toUpperCase();
    return pos === "DST" || pos === "D/ST" || pos === "DEF";
  }

  function headshotHTML(p, cls) {
    const ini = initials((p && p.name) || "?");
    if (isDst(p) && p.nfl) return nflLogoHTML(p.nfl, cls);
    // ESPN CDN first — nflverse/other hs URLs often 404 and left blank faces.
    const espn = espnHeadshot(p && (p.pid != null ? p.pid : p.id));
    const alt = p && p.hs && p.hs !== espn ? p.hs : "";
    const src = espn || alt;
    if (!src) return `<div class="${cls} fb">${ini}</div>`;
    const next = (espn && alt) ? alt : "";
    return `<img class="${cls}" src="${src}" alt="" loading="lazy" data-fb="${next}"
      onerror="if(this.dataset.fb){this.src=this.dataset.fb;this.dataset.fb='';}else if(this.parentNode)this.outerHTML='<div class=&quot;${cls} fb&quot;>${ini}</div>'">`;
  }

  /** Year chips. onPick(year) is called on click.
     If the target is already a Season <select> (History/Teams/Draft), keep the select. */
  function yearPicker(el, cur, onPick, decorate, list) {
    if (!el) return;
    if (el.tagName === "SELECT" || el.querySelector("select")) {
      seasonSelect(el, cur, onPick, list);
      return;
    }
    el.innerHTML = (list || years()).map((y) => {
      const info = yearInfo(y);
      const extra = decorate ? decorate(info) : '';
      return `<button class="season-chip${y === cur ? ' on' : ''}" data-y="${y}">${y}${extra}</button>`;
    }).join('');
    el.querySelectorAll('.season-chip').forEach((b) =>
      b.addEventListener('click', () => onPick(+b.dataset.y)));
  }

  /* CHI-142 — Season is one <select> All | 2025 … 2014. Only one selected. Bare URL is All. */
  function seasonFromURL() {
    const q = new URLSearchParams(location.search).get("year");
    if (q == null || q === "" || String(q).toLowerCase() === "all" || String(q).toLowerCase() === "cum") return null;
    const n = Number(q);
    if (!Number.isFinite(n) || !years().includes(n)) return null;
    return n;
  }

  function stampSeason(year) {
    try {
      const u = new URL(location.href);
      u.searchParams.delete("scope");
      if (year == null || year === "" || year === "all") u.searchParams.delete("year");
      else u.searchParams.set("year", String(year));
      history.replaceState(null, "", u.pathname.split("/").pop() + u.search + u.hash);
    } catch (e) { /* ignore */ }
  }

  function seasonSelect(el, year, onPick, yearList) {
    if (!el) return;
    const raw = yearList == null ? years() : yearList;
    const list = (raw || []).filter((y) => {
      const n = Number(y);
      return Number.isFinite(n) && years().includes(n);
    }).slice().sort((a, b) => b - a);
    const allOn = year == null || year === "" || year === "all";
    const val = allOn ? "all" : String(year);
    const opts = [`<option value="all"${allOn ? " selected" : ""}>All</option>`];
    list.forEach((y) => {
      const on = !allOn && Number(y) === Number(year);
      opts.push(`<option value="${y}"${on ? " selected" : ""}>${y}</option>`);
    });
    let sel = el.tagName === "SELECT" ? el : el.querySelector("select");
    if (!sel) {
      el.innerHTML = `<select class="team-select" aria-label="Season"></select>`;
      sel = el.querySelector("select");
    }
    sel.classList.add("team-select");
    sel.setAttribute("aria-label", "Season");
    sel.innerHTML = opts.join("");
    sel.value = val;
    sel.onchange = () => {
      const rawY = sel.value;
      const next = (rawY === "all" || rawY === "" || rawY === "cum") ? null : +rawY;
      stampSeason(next);
      onPick(next);
    };
  }

  function seasonPicker(el, year, onPick, yearList) {
    seasonSelect(el, year, onPick, yearList);
  }

  function chartDefaults(Chart) {
    Chart.defaults.color = C.mut;
    Chart.defaults.font.family = '"Avenir Next","Segoe UI",-apple-system,sans-serif';
    Chart.defaults.font.size = 11;
    Chart.defaults.borderColor = C.grid;
    Chart.defaults.plugins.tooltip.backgroundColor = '#05060bf2';
    Chart.defaults.plugins.tooltip.borderColor = '#1c2536';
    Chart.defaults.plugins.tooltip.borderWidth = 1;
    Chart.defaults.plugins.tooltip.padding = 10;
    Chart.defaults.plugins.tooltip.titleColor = C.ink;
  }

  const dateStr = (ms) => {
    if (!ms) return '';
    const d = new Date(ms);
    return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  };

  function notice(msg) {
    return `<div class="notice">${msg}</div>`;
  }

  function scopeFromURL() {
    return new URLSearchParams(location.search).get("scope") === "cum" ? "cum" : "season";
  }

  function scopePicker(el, scope, onPick) {
    if (!el) return;
    el.innerHTML = [["season", "Season"], ["cum", "Cumulative"]].map(([v, l]) =>
      `<button class="season-chip${v === scope ? " on" : ""}" data-s="${v}">${l}</button>`
    ).join("");
    el.querySelectorAll("button").forEach((b) =>
      b.addEventListener("click", () => onPick(b.dataset.s)));
  }

  function showYearRow(visible) {
    const row = document.getElementById("year-row");
    if (row) row.hidden = !visible;
  }

  async function loadAllYears() {
    const ys = years();
    const bundles = await Promise.all(ys.map((y) => loadYear(y)));
    return ys.map((y, i) => ({ year: y, data: bundles[i] }));
  }

  function ownerId(year, tid) {
    const t = teams(year)[tid];
    return (t && t.owner) || null;
  }

  function ownerTeams() {
    const out = {};
    years().slice().reverse().forEach((y) => {
      Object.values(teams(y)).forEach((t) => {
        if (!t.owner) return;
        const id = canon(t.owner);
        if (!out[id]) out[id] = franchiseTeam(id);
      });
    });
    Object.keys(MERGE).forEach((oldId) => {
      if (out[MERGE[oldId]]) out[oldId] = out[MERGE[oldId]];
    });
    return out;
  }

  function squads() {
    return ((DATA && DATA.franchises) || []).slice().sort((a, b) => {
      if (!!a.active !== !!b.active) return a.active ? -1 : 1;
      return (a.currentName || "").localeCompare(b.currentName || "");
    });
  }

  function squadFromURL() {
    const qs = new URLSearchParams(location.search);
    const q = qs.get("team") || qs.get("squad") || "";
    if (q) {
      try { localStorage.setItem("affl-squad", q); } catch (e) {}
      return q;
    }
    return "";
  }

  function rememberSquad(id) {
    try {
      if (id) localStorage.setItem("affl-squad", id);
      else localStorage.removeItem("affl-squad");
    } catch (e) {}
  }

  function squadInfo(id) {
    return squads().find((f) => canon(f.owner) === canon(id)) || null;
  }

  function squadYears(id) {
    return franchiseYears(id);
  }

  function sameId(a, b) {
    if (a == null || b == null || a === "" || b === "") return false;
    if (a === b) return true;
    const na = Number(a), nb = Number(b);
    return !Number.isNaN(na) && !Number.isNaN(nb) && na === nb;
  }

  function teamIdFor(year, owner) {
    if (!owner) return null;
    const t = ((DATA.seasons[String(year)] || {}).teams || []).find((x) => canon(x.owner) === canon(owner));
    return t ? t.id : null;
  }

  /* Team All|name for a Season. All = every franchise including Gabagooners.
     A picked year drops anyone who did not play that year (Gabagooners are 2026-only). */
  function squadsForSeason(year) {
    const list = squads();
    const scope = seasonScope(year);
    if (scope.all) return list;
    return list.filter((f) => franchisePlayedSeason(f.owner, scope.year));
  }

  /* CHI-142 — one remount for DIV#squad-picker and SELECT#team-picker.
     Season change must rewrite Team <option>s. A bare SELECT cannot nest another <select>. */
  function remountTeamSelect(el, squad, onPick, year) {
    if (!el) return "";
    const y = arguments.length > 3 ? year : seasonFromURL();
    const list = squadsForSeason(y);
    const still = squad && list.some((f) => f.owner === squad || canon(f.owner) === canon(squad));
    const cur = still ? squad : "";
    if (squad && !cur) {
      rememberSquad("");
      try {
        const u = new URL(location.href);
        u.searchParams.delete("squad");
        u.searchParams.delete("team");
        history.replaceState(null, "", u.pathname.split("/").pop() + u.search + u.hash);
      } catch (e) { /* ignore */ }
    }
    const opts = [`<option value="">All</option>`]
      .concat(list.map((f) => `<option value="${f.owner}"${f.owner === cur ? " selected" : ""}>${f.currentName}</option>`))
      .join("");
    let sel;
    if (el.tagName === "SELECT") {
      sel = el;
      sel.innerHTML = opts;
    } else {
      el.innerHTML = `<select class="team-select" aria-label="Team">${opts}</select>`;
      sel = el.querySelector("select");
    }
    sel.classList.add("team-select");
    sel.setAttribute("aria-label", "Team");
    sel.value = cur;
    sel.onchange = (e) => {
      const v = e.target.value;
      rememberSquad(v);
      try {
        const u = new URL(location.href);
        if (v) {
          u.searchParams.set("squad", v);
          u.searchParams.set("team", v);
        } else {
          u.searchParams.delete("squad");
          u.searchParams.delete("team");
        }
        history.replaceState(null, "", u.pathname.split("/").pop() + u.search + u.hash);
      } catch (err) { /* ignore */ }
      onPick(v);
    };
    return cur;
  }

  function squadPicker(el, squad, onPick) {
    const year = arguments.length > 3 ? arguments[3] : seasonFromURL();
    return remountTeamSelect(el, squad, onPick, year);
  }

  function teamSelect(el, team, onPick, year) {
    return remountTeamSelect(el, team, onPick, year);
  }

  function stampNav(squad) {
    document.querySelectorAll(".site-nav a").forEach((a) => {
      const href = a.getAttribute("href") || "";
      if (!href || href.startsWith("http")) return;
      const u = new URL(href, location.href);
      if (squad) u.searchParams.set("squad", squad);
      else u.searchParams.delete("squad");
      a.setAttribute("href", u.pathname.split("/").pop() + u.search + u.hash);
    });
  }

  function franchiseYears(id) {
    const c = canon(id);
    if (!c) return [];
    const out = [];
    const seasons = (DATA && DATA.seasons) || {};
    Object.keys(seasons).forEach((y) => {
      const teams = (seasons[y] && seasons[y].teams) || [];
      if (teams.some((x) => canon(x.owner) === c)) out.push(+y);
    });
    return out.sort((a, b) => b - a);
  }

  function franchisePlayedSeason(oid, year) {
    const id = canon(oid);
    if (!id) return false;
    const years = franchiseYears(id);
    if (!years.length) return false;
    const y = +year;
    return years.indexOf(y) >= 0 || years.indexOf(String(y)) >= 0;
  }

  function ownersForSeason(year) {
    const y = +year;
    if (!y) return [];
    return ((DATA && DATA.franchises) || [])
      .filter((f) => franchisePlayedSeason(f.owner, y))
      .map((f) => canon(f.owner));
  }

  function seasonScope(y) {
    if (y == null || y === "" || String(y).toLowerCase() === "all") {
      return { year: null, all: true };
    }
    const n = Number(y);
    if (!Number.isFinite(n) || !years().includes(n)) return { year: null, all: true };
    return { year: n, all: false };
  }

  function clampYear(year, squad) {
    if (!squad) return year;
    const ys = squadYears(squad);
    if (!ys.length) return null;
    const y = +year;
    if (ys.indexOf(year) >= 0 || ys.indexOf(y) >= 0) return Number.isFinite(y) ? y : year;
    return ys[0];
  }

  /* Historic teams — Pillars former-teams toggle.
     localStorage affl:show-former, '1' = show. Default hide.
     Chupacabras (m07 / Jason Kafka, merge m01→m07) are current for 2026.
     Gabagooners (m22 / Andy Pietromonaco) are current, empty history.
     2026 departed: Pasco Pounders (m19), Poulsbo Pollywogs (m14). */
  const SHOW_FORMER_KEY = "affl:show-former";
  const HISTORIC_OWNERS = {
    m12: true, // Muck City Mad Dawgs — Garrett Jones — 2014–2020
    m10: true, // Winston-Salem Wake Snakes — Tanner Dunn — 2017–2020
    m04: true, // Charleston Chewbacca — Jake Hibbard — 2015–2018
    m09: true, // Pawtucket Patriots — Scott Ace — 2014
    m16: true, // L.O.B. Thunder — david allardyce — 2014
    m19: true, // Pasco Pounders — Tyler Sanchez — 2021–2025
    m14: true, // Poulsbo Pollywogs — Steven Breitmayer — 2021–2025
  };

  function isHistoric(id) {
    if (id == null || id === "") return false;
    const raw = String(id);
    const c = canon(raw);
    if (c === "m07" || raw === "m07" || raw === "m01") return false;
    if (c === "m22" || raw === "m22") return false;
    return !!(HISTORIC_OWNERS[raw] || HISTORIC_OWNERS[c]);
  }

  function showFormer() {
    try { return localStorage.getItem(SHOW_FORMER_KEY) === "1"; }
    catch (e) { return false; }
  }

  function setShowFormer(on) {
    try { localStorage.setItem(SHOW_FORMER_KEY, on ? "1" : "0"); }
    catch (e) {}
    document.documentElement.classList.toggle("show-former", !!on);
    const input = document.querySelector("#historic-toggle input");
    if (input) input.checked = !!on;
    document.dispatchEvent(new CustomEvent("affl:show-former", { detail: { show: !!on } }));
  }

  function visibleFranchises(list) {
    const rows = list || [];
    if (showFormer()) return rows.slice();
    return rows.filter((x) => !isHistoric(x && (x.owner != null ? x.owner : x.id)));
  }

  function historicCount() {
    return Object.keys(HISTORIC_OWNERS).length;
  }

  function ensureHeaderRail() {
    const header = document.querySelector(".topbar") || document.querySelector("header");
    if (!header) return null;
    let rail = document.getElementById("header-rail");
    if (rail) return rail;
    rail = document.createElement("div");
    rail.id = "header-rail";
    rail.className = "topbar-row header-rail";
    /* Insert after first brand row, before nav / meta */
    const brandRow = header.querySelector(".topbar-row");
    const nav = header.querySelector(".site-nav");
    if (brandRow && brandRow.parentNode === header) {
      brandRow.insertAdjacentElement("afterend", rail);
    } else if (nav && nav.parentNode) {
      nav.parentNode.insertBefore(rail, nav);
    } else {
      header.appendChild(rail);
    }
    /* Force nav onto its own full-width row under the rail */
    if (nav) {
      let navRow = nav.closest(".topbar-nav-row");
      if (!navRow) {
        if (nav.parentElement && nav.parentElement.classList.contains("topbar-row")
            && nav.parentElement.querySelector(".brand")) {
          /* nav shares brand row — pull it out */
          navRow = document.createElement("div");
          navRow.className = "topbar-row topbar-nav-row";
          rail.insertAdjacentElement("afterend", navRow);
          navRow.appendChild(nav);
        } else {
          nav.classList.add("site-nav-bar");
          if (!nav.parentElement.classList.contains("topbar-nav-row")) {
            navRow = document.createElement("div");
            navRow.className = "topbar-row topbar-nav-row";
            if (nav.parentNode === header) {
              rail.insertAdjacentElement("afterend", navRow);
              navRow.appendChild(nav);
            } else {
              nav.parentNode.insertBefore(navRow, nav);
              navRow.appendChild(nav);
            }
          }
        }
      }
    }
    return rail;
  }

  function mountHistoricToggle() {
    if (document.getElementById("historic-toggle")) return;
    const rail = ensureHeaderRail();
    if (!rail) return;
    const on = showFormer();
    const n = historicCount();
    const label = document.createElement("label");
    label.className = "former-toggle";
    label.id = "historic-toggle";
    label.title = n + " franchises no longer in the league";
    label.innerHTML = "<input type=\"checkbox\"" + (on ? " checked" : "") + ">"
      + "<span>Historic teams</span>"
      + "<span class=\"former-toggle-count\">" + n + "</span>";
    rail.appendChild(label);
    label.querySelector("input").addEventListener("change", function (e) {
      setShowFormer(e.target.checked);
    });
    document.documentElement.classList.toggle("show-former", on);
  }

  /* 2026 current 12 — ESPN league 51418.
     2025 twelve minus Pounders (m19) minus Pollywogs (m14),
     plus Chupacabras (m07) plus Gabagooners (m22).
     Historic 7 stay behind the Historic teams toggle — not in this rail. */
  const CURRENT_2026 = [
    { owner: "m11", name: "Squaw Valley Skinners", logo: "logos/f646d3458763.jpg" },
    { owner: "m06", name: "Fairview Fat Cats", logo: "logos/06042c09ba0f.png" },
    { owner: "m08", name: "Goleta Gringos", logo: "logos/bca2e02e50d7.png" },
    { owner: "m05", name: "San Diego Shadowcöcks", logo: "logos/4fd947dd128a.jpg" },
    { owner: "m02", name: "DC Mighty Cucks", logo: "logos/cucks.png" },
    { owner: "m18", name: "Grand Teeton Feelers", logo: "logos/d9388077ba8f.jpg" },
    { owner: "m15", name: "Westeros Warlords", logo: "logos/5ed986bfece0.png" },
    { owner: "m17", name: "Tijuana Sanchitos", logo: "logos/sanchitos.png" },
    { owner: "m21", name: "Patagonia Pipers", logo: "logos/2e427c7e3ab0.png" },
    { owner: "m13", name: "Honolulu Horndogs", logo: "logos/3f384b75a09a.png" },
    { owner: "m22", name: "Central Oregon Gabagooners", logo: "logos/gabagooners.png" },
    { owner: "m07", name: "Chula Vista Chupacabras", logo: "logos/1f345cc38124.jpg" },
  ];

  const HISTORIC_STRIP = [
    { owner: "m19", name: "Pasco Pounders", logo: "logos/pounders.png" },
    { owner: "m14", name: "Poulsbo Pollywogs", logo: "logos/pollywogs.png" },
    { owner: "m10", name: "Winston-Salem Wake Snakes", logo: "logos/8392c16acb8e.jpg" },
    { owner: "m04", name: "Charleston Chewbacca", logo: "logos/cc-badge.png" },
    { owner: "m16", name: "L.O.B. Thunder", logo: "logos/33f819dd7168.jpg" },
    { owner: "m09", name: "Pawtucket Patriots", logo: "logos/99752fbc7928.gif" },
    { owner: "m12", name: "Muck City Mad Dawgs", logo: "logos/9f4a09db5abc.jpg" },
  ];
  function stripTeams() {
    const cur = CURRENT_2026.slice();
    if (!showFormer()) return cur;
    const seen = {};
    cur.forEach((t) => { seen[t.owner] = true; });
    HISTORIC_STRIP.forEach((t) => { if (!seen[t.owner]) cur.push(t); });
    return cur;
  }
  function paintBrandStrip() {
    const strip = document.getElementById("brand-strip");
    if (!strip) return;
    const qs = new URLSearchParams(location.search);
    const active = qs.get("team") || qs.get("squad") || "";
    strip.innerHTML = stripTeams().map((t) => {
      const href = "teams.html?squad=" + encodeURIComponent(t.owner);
      const alt = esc(t.name);
      const on = active && active === t.owner;
      const src = t.logo || franchiseLogo(t.owner) || "";
      const inner = src
        ? `<img src="${src}" alt="${alt}" width="52" height="52" loading="lazy" style="max-width:52px;max-height:52px;width:52px;height:52px;object-fit:contain;background:#07080c">`
        : `<span class="brand-team-fb">${initials(t.name)}</span>`;
      return `<a class="brand-team${on ? " is-active" : ""}" href="${href}" title="${alt}" data-name="${alt}" data-owner="${t.owner}">${inner}</a>`;
    }).join("");
  }
  function mountBrandStrip() {
    if (document.getElementById("brand-strip")) { paintBrandStrip(); return; }
    const rail = ensureHeaderRail();
    if (!rail) return;
    const strip = document.createElement("nav");
    strip.id = "brand-strip";
    strip.className = "brand-strip";
    strip.setAttribute("aria-label", "Teams");
    rail.appendChild(strip);
    paintBrandStrip();
    document.addEventListener("affl:show-former", paintBrandStrip);
  }

  /* Excel-style sheet menu: left rail, rounded items, hyperlinks between pages.
     Colors stay AFFL tokens. Header rail (48px logos) stays above. */
  function ensureSideMenu() {
  /* CHI-129: nflsavant chrome keeps a single top nav. Do not pull it into the Excel sheet rail. */
  if (document.body && document.body.classList.contains("sv")) return;
  if (document.getElementById("side-menu")) return;
  const frame = document.querySelector(".frame");
  const nav = document.querySelector(".site-nav");
  if (!frame || !nav) return;
  const header = frame.querySelector(".topbar") || frame.querySelector("header");
  const aside = document.createElement("aside");
  aside.id = "side-menu";
  aside.className = "side-menu";
  aside.setAttribute("aria-label", "Sheets");
  const mark = document.createElement("a");
  mark.className = "side-mark";
  mark.href = "index.html";
  mark.setAttribute("aria-label", "AFFL Dashboard");
  mark.innerHTML = '<img src="logos/affl-mark.png" alt="AFFL" width="64" height="64" style="max-width:64px;max-height:64px;width:64px;height:64px;object-fit:contain">';
  aside.appendChild(mark);
  const navRow = nav.closest(".topbar-nav-row");
  aside.appendChild(nav);
  if (navRow && !navRow.children.length) navRow.remove();
  nav.querySelectorAll("a").forEach((a) => {
    const label = (a.textContent || "").trim();
    a.setAttribute("data-sheet", label.toLowerCase());
    a.removeAttribute("data-ico");
  });
  const main = document.createElement("div");
  main.className = "sheet-main";
  const sheet = document.createElement("div");
  sheet.className = "sheet";
  Array.from(frame.children).forEach((el) => {
    if (el === header) return;
    main.appendChild(el);
  });
  sheet.appendChild(aside);
  sheet.appendChild(main);
  frame.appendChild(sheet);
  }

  if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", function () {
    mountHistoricToggle();
    mountBrandStrip();
    ensureSideMenu();
  });
  } else {
  mountHistoricToggle();
  mountBrandStrip();
  ensureSideMenu();
  }


  const NFL_SLUG = { LA: "lar", LAR: "lar", WAS: "wsh", WSH: "wsh", JAC: "jax", JAX: "jax" };
  function nflSlug(abbr) {
    if (!abbr) return "";
    return (NFL_SLUG[abbr] || String(abbr)).toLowerCase();
  }
  function nflLogoHTML(abbr, cls) {
    cls = cls || "nfl-logo";
    const slug = nflSlug(abbr);
    if (!slug) return "";
    const label = String(abbr || "").toUpperCase();
    return `<img class="${cls}" src="logos/nfl/${slug}.png" alt="${label}" title="${label}" loading="lazy"
      onerror="this.outerHTML='<span class=&quot;${cls} fb&quot;>${label}</span>'">`;
  }

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;",
    }[c]));
  }

  function collegeSlug(name) {
    return String(name || "").toLowerCase()
      .replace(/&/g, "and")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "");
  }

  function collegeLogoHTML(bio, cls) {
    cls = cls || "ncaa-logo";
    const rec = bio || {};
    const college = rec.college || "";
    let src = rec.collegeLogo || "";
    if (!src && college) src = "logos/ncaa/" + collegeSlug(college) + ".png";
    if (!src) return "";
    const alt = esc(college);
    return `<img class="${cls}" src="${esc(src)}" alt="${alt}" title="${alt}" loading="lazy"
      onerror="this.remove()">`;
  }

  function playerHref(pid, extra) {
    extra = extra || {};
    if (pid == null || pid === "") return "";
    const u = new URL("players.html", "https://affl.local/");
    u.searchParams.set("pid", String(pid));
    if (extra.year) u.searchParams.set("year", String(extra.year));
    if (extra.log != null && extra.log !== "") u.searchParams.set("log", String(extra.log));
    if (extra.squad) u.searchParams.set("squad", extra.squad);
    return "players.html" + u.search;
  }

  /** CHI-121/CHI-124 — never paint `Player {espnId}`, `#espnId`, or a bare id. */
  function unresolvedPlayerName(name) {
    const s = String(name == null ? "" : name).trim();
    return !s || /^Player \d+$/.test(s) || /^#\d+$/.test(s) || /^\d{4,}$/.test(s);
  }
  function displayPlayerName(name) {
    return unresolvedPlayerName(name) ? "unavailable" : name;
  }
  function resolvePlayerName(pid, name) {
    if (!unresolvedPlayerName(name)) return String(name).trim();
    const rec = HYDRATE_PLAYERS[pid] || HYDRATE_PLAYERS[String(pid)];
    if (rec && rec.name) return rec.name;
    return "unavailable";
  }
  function hydratePmeta(d) {
    if (!d) return;
    const bag = d.pmeta || (d.pmeta = {});
    Object.keys(HYDRATE_PLAYERS).forEach((pid) => {
      const rec = HYDRATE_PLAYERS[pid];
      const cur = bag[pid] || bag[String(pid)];
      const curName = Array.isArray(cur) ? cur[0] : "";
      if (!cur || unresolvedPlayerName(curName)) {
        bag[String(pid)] = [
          rec.name,
          rec.pos || "",
          rec.nfl || (Array.isArray(cur) && cur[2]) || "",
          (Array.isArray(cur) && cur[3]) || "",
        ];
      } else if (Array.isArray(cur) && (!cur[1] || cur[1] === "?") && rec.pos) {
        cur[1] = rec.pos;
        bag[String(pid)] = cur;
      }
    });
  }
  function playerLink(pid, name, extra) {
    extra = extra || {};
    const cls = extra.cls || "pl-link";
    if (unresolvedPlayerName(name)) {
      return `<span class="${cls} is-unavailable">unavailable</span>`;
    }
    const label = esc(name || "—");
    const href = playerHref(pid, extra);
    if (!href) return `<span class="${cls}">${label}</span>`;
    return `<a class="${cls}" href="${href}" data-pid="${esc(pid)}">${label}</a>`;
  }

  let BIOS = null;
  async function loadBios() {
    if (BIOS) return BIOS;
    BIOS = await fetch("player_bio.json" + bust(), { cache: "no-store" }).then((r) => r.json());
    return BIOS;
  }
  function parseDay(value) {
    if (!value) return null;
    if (value instanceof Date && !Number.isNaN(value.getTime())) {
      return new Date(value.getFullYear(), value.getMonth(), value.getDate());
    }
    const s = String(value).slice(0, 10);
    const p = s.split("-");
    if (p.length < 3) return null;
    const d = new Date(+p[0], +p[1] - 1, +p[2]);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  function today() {
    const n = new Date();
    return new Date(n.getFullYear(), n.getMonth(), n.getDate());
  }
  /** Live age from a birth date. asOf defaults to today. Recalculates every call. */
  function ageOn(birth, asOf) {
    const b = parseDay(birth);
    const a = parseDay(asOf) || today();
    if (!b || a < b) return null;
    let years = a.getFullYear() - b.getFullYear();
    let months = a.getMonth() - b.getMonth();
    let days = a.getDate() - b.getDate();
    if (days < 0) {
      const prev = new Date(a.getFullYear(), a.getMonth(), 0).getDate();
      days += prev;
      months -= 1;
    }
    if (months < 0) { years -= 1; months += 12; }
    const decimal = Math.round(((a - b) / (365.2425 * 24 * 3600 * 1000)) * 10) / 10;
    return {
      years: years,
      months: months,
      days: days,
      decimal: decimal,
      text: years + "y " + months + "m",
    };
  }
  function playerBio(pid, year, asOf) {
    const rec = (BIOS || {})[String(pid)];
    if (!rec) return null;
    const y = year != null ? String(year) : "";
    const age = ageOn(rec.birth, asOf);
    return {
      birth: rec.birth || "",
      college: rec.college || "",
      collegeLogo: rec.collegeLogo || "",
      draftYear: rec.draftYear != null ? rec.draftYear : null,
      draftRound: rec.draftRound != null ? rec.draftRound : null,
      draftPick: rec.draftPick != null ? rec.draftPick : null,
      draftTeam: rec.draftTeam || "",
      breakoutAge: rec.breakoutAge != null ? rec.breakoutAge : null,
      dominator: rec.dominator != null ? rec.dominator : null,
      earlyDeclare: rec.earlyDeclare != null ? rec.earlyDeclare : null,
      combine: rec.combine != null ? rec.combine : null,
      nflDraft: rec.nflDraft != null ? rec.nflDraft : null,
      nfl: (y && rec.nflByYear && rec.nflByYear[y]) || "",
      age: age ? age.decimal : null,
      ageText: age ? age.text : "",
      ageParts: age,
    };
  }
  function onNextMidnight(fn) {
    const n = new Date();
    const next = new Date(n.getFullYear(), n.getMonth(), n.getDate() + 1, 0, 0, 5);
    setTimeout(function tick() {
      fn();
      setTimeout(tick, 86400000);
    }, Math.max(1000, next - n));
  }

  /* CHI-66 — week walk + published PAR baseline (same scale as draft). */
  function weekLog(player) {
    return ((player && player.wk) || []).map((row) => ({
      week: row[0],
      pts: +(row[1] || 0),
      started: +row[2] || 0,
      tid: row[3],
      slot: row[4] || "",
    }));
  }

  function posBaseline(yd, pos) {
    const rows = (yd && yd.draftValue && yd.draftValue.baselines) || [];
    for (let i = 0; i < rows.length; i++) {
      if (rows[i] && rows[i].position === pos && rows[i].baseline != null) return rows[i].baseline;
    }
    return null;
  }

  function afterStart(player, tid, afterWk) {
    let pts = 0, starts = 0;
    weekLog(player).forEach((w) => {
      if (w.week > afterWk && sameId(w.tid, tid) && w.started) {
        pts += w.pts;
        starts += 1;
      }
    });
    return { pts: pts, starts: starts };
  }

  function goTeam(owner, year, extra) {
    const u = new URL("teams.html", location.href);
    if (owner) u.searchParams.set("squad", owner);
    const scope = extra && extra.scope;
    if (scope === "season") {
      u.searchParams.set("scope", "season");
      if (year) u.searchParams.set("year", String(year));
    } else if (scope) {
      u.searchParams.set("scope", scope);
    }
    location.href = u.pathname.split("/").pop() + u.search + u.hash;
  }

  function teamHref(year, tid) {
    return `team.html?year=${year}&tid=${tid}`;
  }

  async function loadJSON(path) {
    return fetch(path + bust(), { cache: "no-store" }).then((r) => r.json());
  }

  return { C, boot, loadYear, loadAllYears, years, yearInfo, teams, memberName, ownerId, ownerTeams,
           MERGE, canon, franchiseName, franchiseTeam, shortTeam, franchiseLogo,
    isLocalLogo,
           squads, squadFromURL, squadInfo, squadYears, squadsForSeason, franchiseYears, franchisePlayedSeason, ownersForSeason, seasonScope, seasonFromURL, seasonSelect, seasonPicker, stampSeason, teamIdFor, sameId, squadPicker, teamSelect, remountTeamSelect, stampNav, clampYear, rememberSquad,
           isHistoric, showFormer, setShowFormer, visibleFranchises, mountHistoricToggle, SHOW_FORMER_KEY,
           CURRENT_2026, mountBrandStrip, FRANCHISE_MARKS,
           goTeam, weekLog, posBaseline, afterStart,
           fmt, initials, logoMarkSize, logoHTML, headshotHTML, nflLogoHTML, nflSlug, esc, collegeSlug, collegeLogoHTML,
           playerHref, playerLink, unresolvedPlayerName, displayPlayerName, resolvePlayerName, hydratePmeta, HYDRATE_PLAYERS,
           loadBios, playerBio, ageOn, today, onNextMidnight, yearPicker, seasonSelect, seasonPicker, seasonFromURL, stampSeason, scopePicker, scopeFromURL, showYearRow,
           chartDefaults, dateStr, notice, teamHref, loadJSON,
           get data() { return DATA; } };
})();
