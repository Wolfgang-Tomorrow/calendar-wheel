// The wheel inside a Claude chat (an "MCP App"). Claude shows this same page in a frame and passes
// messages; there is no sign-in here and nothing is stored. show_wheel says which date and zoom to
// open, and the events come through Claude from wheel_data, a stretch of months at a time.
function startEmbed() {
  const waiting = new Map();
  let seq = 0, ctx = {}, loaded = null, loading = false, got = false, retryAt = 0;
  const post = m => parent.postMessage({ jsonrpc: '2.0', ...m }, '*');
  const ask = (method, params) => new Promise((res, rej) => { const id = ++seq; waiting.set(id, { res, rej }); post({ id, method, params }); });
  const say = (method, params = {}) => post({ method, params });

  addEventListener('message', e => {
    if (e.source !== parent || !e.data || e.data.jsonrpc !== '2.0') return;
    const m = e.data;
    if (m.method === undefined) {
      const w = waiting.get(m.id); if (!w) return;
      waiting.delete(m.id);
      return m.error ? w.rej(new Error(m.error.message)) : w.res(m.result);
    }
    const p = m.params || {};
    if (m.method === 'ui/notifications/tool-input') open(p.arguments || {});
    else if (m.method === 'ui/notifications/tool-result') { if (p.structuredContent) open(p.structuredContent); }
    else if (m.method === 'ui/notifications/host-context-changed') context(p);
    else if (m.id !== undefined) post(m.method === 'ping' || m.method === 'ui/resource-teardown' ? { id: m.id, result: {} } : { id: m.id, error: { code: -32601, message: 'Method not found' } });
  });

  function open(a) {
    const t = /^\d{4}-\d{2}-\d{2}$/.test(a.date || '') ? Math.round(Date.parse(a.date) / DAY) : selDn;
    const lv = LEVELS.includes(a.zoom) ? a.zoom : a.zoom === 'day' ? LEVELS[0] : got ? level : 'month';
    got = true;
    if (t !== selDn || lv !== level) goTo(lv, t, 1);
    fill();
  }
  function context(c) {
    ctx = { ...ctx, ...c };
    set.theme = ctx.theme === 'dark' || ctx.theme === 'light' ? ctx.theme : 'auto'; applyTheme();
    const full = ctx.displayMode === 'fullscreen', ins = ctx.safeAreaInsets || {};
    document.body.classList.toggle('full', full);
    for (const k of ['top', 'right', 'bottom', 'left']) document.body.style.setProperty('--in-' + k, (ins[k] || 0) + 'px');
    $('expand').hidden = full || !(ctx.availableDisplayModes || []).includes('fullscreen');
    if (full) relayout(1); else size();
  }
  // a tall card, within what Claude allows; full screen fills the frame by itself
  function size() {
    const d = ctx.containerDimensions || {}, h = Math.min(640, d.maxHeight || d.height || 640);
    document.documentElement.style.height = h + 'px';
    say('ui/notifications/size-changed', { height: h });
  }

  // Events for the twelve months the wheel draws, plus some to spare; more as it turns.
  const iso = dn => new Date(dn * DAY).toISOString().slice(0, 10);
  async function fill() {
    const need = [selDn - 190, selDn + 190];
    if (loading || Date.now() < retryAt || (loaded && need[0] >= loaded[0] && need[1] <= loaded[1])) return;
    loading = true; note('Loading your events…');
    const a = selDn - 199, b = selDn + 199;
    try {
      let offset = 0, last, list = [];
      do {
        const r = await ask('tools/call', { name: 'wheel_data', arguments: { from: iso(a), to: iso(b), offset } });
        if (r.isError || !r.structuredContent) throw new Error((r.content && r.content[0] && r.content[0].text) || 'no answer');
        last = r.structuredContent; list = list.concat(last.events); offset = last.next;
      } while (offset);
      const conns = {}, seen = new Map();
      for (const c of last.calendars) {
        const k = conns[c.conn] || (conns[c.conn] = { calendars: [], expanded: {} }), cal = c.id.slice(c.conn.length + 1);
        k.calendars.push({ id: cal, name: c.name, color: c.color }); k.expanded[cal] = [];
        seen.set(c.conn, { id: c.conn, type: c.type, source: c.source });
      }
      for (const e of list) { const c = last.calendars.find(x => x.id === e.cal); if (c) conns[c.conn].expanded[c.id.slice(c.conn.length + 1)].push(e); }
      const theme = set.theme, dir0 = set.dir, T = curT();
      Object.assign(set, last.prefs, { theme, hiddenCals: [], primaryCal: '' });   // already applied on the server
      if (set.dir !== dir0) { st.th = -set.dir * 360 * T; st.dx = dxOf(level); }
      account = { email: '', connections: [...seen.values()] };
      store = { state: {}, conns }; loaded = [a, b]; expandedFor = null; hubKey = '';
      expandEvents();
      note(last.errors.length ? 'Could not read: ' + last.errors.join(' · ') : '');
    } catch (e) { note('Your events could not be loaded: ' + e.message); retryAt = Date.now() + 15000; }
    loading = false;
  }
  const note = t => { $('embednote').textContent = t; $('embednote').hidden = !t; };

  // links open through Claude, since a frame may not open windows itself
  const go = url => ask('ui/open-link', { url }).catch(() => {});
  document.addEventListener('click', e => {
    const a = e.target.closest && e.target.closest('a[href^="http"]');
    if (a) { e.preventDefault(); go(a.href); }
  });
  $('expand').onclick = () => ask('ui/request-display-mode', { mode: 'fullscreen' }).then(r => context({ displayMode: r.mode })).catch(() => {});

  document.body.classList.add('embed');
  size();
  ask('ui/initialize', { protocolVersion: '2026-01-26', appInfo: { name: 'Calendar Wheel', version: '1.0.0' }, appCapabilities: { availableDisplayModes: ['inline', 'fullscreen'] } })
    .then(r => { context(r.hostContext || {}); say('ui/notifications/initialized'); setTimeout(fill, 1200); setInterval(() => { if (got) fill(); }, 700); })
    .catch(e => note('The wheel could not start: ' + e.message));
  return { go };
}
