/* Small stand-in for the dashboard runtime the page was written against:
   loads data/<id>.json, computes calcs, and runs each data-draw function. */
(() => {
  const sources = new Map(); const calcs = new Map(); const draws = new Map(); const listeners = [];
  let queued = false;
  const EMPTY = { status: 'loading', data: [] };

  function data(id) {
    if (sources.has(id)) return sources.get(id);
    const calc = calcs.get(id);
    if (!calc) return { status: 'missing', data: [] };
    const inputs = calc.inputs.map(data);
    const bad = inputs.find((item) => item.status !== 'ok');
    if (bad) return { status: bad.status, data: null };
    if (!calc.result) calc.result = { status: 'ok', data: calc.fn(...inputs.map((item) => item.data)) };
    return calc.result;
  }
  function run(name) {
    const fn = draws.get(name);
    if (!fn) return;
    document.querySelectorAll('[data-draw="' + name + '"]').forEach((el) => {
      if (el.closest('[hidden]')) return;
      try { fn(el); } catch (error) { console.error(name, error); }
    });
  }
  function refresh() {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; listeners.forEach((fn) => fn()); draws.forEach((fn, name) => run(name)); });
  }

  window.dash = {
    data,
    calc: (id, spec) => { calcs.set(id, spec); },
    loader: (id, { fn }) => {
      sources.set(id, EMPTY);
      fetch('data/' + id + '.json')
        .then((response) => { if (!response.ok) throw new Error(id + ' ' + response.status); return response.json(); })
        .then((answer) => sources.set(id, { status: 'ok', data: fn({ answer }) }))
        .catch((error) => { console.error(error); sources.set(id, { status: 'error', data: [] }); })
        .then(refresh);
    },
    draw: (name, fn) => { if (fn) { draws.set(name, fn); refresh(); } else run(name); },
    onData: (fn) => { listeners.push(fn); fn(); },
    setLink: (name) => history.replaceState(null, '', '#' + name),
  };

  let width = document.documentElement.clientWidth;
  window.addEventListener('resize', () => {
    const now = document.documentElement.clientWidth;
    if (now !== width) { width = now; refresh(); }
  });
})();
