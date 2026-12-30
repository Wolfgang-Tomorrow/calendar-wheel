// Calendar wheel, Clock design. Draws any year in the browser.
// Wheel coordinates: rim radius 975, angle 0 at the bottom, positive = clockwise on screen.
// A date's place on the wheel is its "turn" T = (year - 2000) + dayOfYear / daysInYear,
// so years join seamlessly and spinning carries on into the past and future.
const $ = id => document.getElementById(id);
const SVGNS = 'http://www.w3.org/2000/svg';
// outside in: multi-day events (dayOut..rim), days, months, seasons, hub
const R = { rim: 975, dayOut: 900, dayIn: 852, monthIn: 759, seasonIn: 669 };
const SEASON_LR = 714;   // season label radius (middle of the season ring)
// Zoom levels, closest first; each shows roughly twice the days of the one before.
// The phone leaves out the closest one (too close on a small screen).
const ALL_LEVELS = ['day', 'week', 'fortnight', 'month', 'twomonths', 'season', 'year'];
let LEVELS = ALL_LEVELS;
const SPAN_DAYS = { day: 5, week: 8.6, fortnight: 16, month: 33, twomonths: 60, season: 96 };
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const WD = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const PLACES = {
  lisbon: { name: 'Lisbon', lat: 38.7223, lon: -9.1393, tz: 'Europe/Lisbon', tide: 152 },
  porto: { name: 'Porto', lat: 41.1579, lon: -8.6291, tz: 'Europe/Lisbon', tide: 12 },
  tavira: { name: 'Tavira', lat: 37.1273, lon: -7.6506, tz: 'Europe/Lisbon', tide: 21 },
  faro: { name: 'Faro', lat: 37.0194, lon: -7.9322, tz: 'Europe/Lisbon', tide: 19 },
  funchal: { name: 'Funchal', lat: 32.6669, lon: -16.9241, tz: 'Atlantic/Madeira', tide: 112 },
  pdelgada: { name: 'Ponta Delgada', lat: 37.7412, lon: -25.6756, tz: 'Atlantic/Azores', tide: 211 },
};
const CFG = window.WHEEL_CFG || { api: null };

// ---------------------------------------------------------------- settings
const DEFAULTS = { weekStart: 'mon', dir: -1, place: 'tavira', holidays: 'pt', usHolidays: true, seasons: 'astro', moon: true, weekend: true, theme: 'auto', refresh: 15, hiddenCals: [], primaryCal: '' };
let set = { ...DEFAULTS };
try { Object.assign(set, JSON.parse(localStorage.getItem('wheel.settings') || '{}')); } catch (e) { /* storage unavailable */ }
const saveSettings = () => { try { localStorage.setItem('wheel.settings', JSON.stringify(set)); } catch (e) { /* ignore */ } sharePrefs(); };
const place = () => PLACES[set.place] || PLACES.lisbon;

// ---------------------------------------------------------------- dates (dn = whole days since 1970-01-01)
const DAY = 864e5;
const dnOf = (y, m, d) => Math.round(Date.UTC(y, m, d) / DAY);
const ymd = dn => { const t = new Date(dn * DAY); return { y: t.getUTCFullYear(), m: t.getUTCMonth(), d: t.getUTCDate(), wd: (t.getUTCDay() + 6) % 7 }; };
const yearLen = y => dnOf(y + 1, 0, 1) - dnOf(y, 0, 1);
const turnOf = dn => { const { y } = ymd(dn); return y - 2000 + (dn - dnOf(y, 0, 1)) / yearLen(y); };
const dnFromTurn = T => { const y = 2000 + Math.floor(T); return dnOf(y, 0, 1) + Math.min(yearLen(y) - 1, Math.floor((T - Math.floor(T)) * yearLen(y))); };
const monthsIn = y => y * 12;
const todayDn = () => { const n = new Date(); return dnOf(n.getFullYear(), n.getMonth(), n.getDate()); };

const tzFmt = {};
function localParts(ms, tz = place().tz) {
  const f = tzFmt[tz] || (tzFmt[tz] = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' }));
  const p = {}; for (const x of f.formatToParts(ms)) p[x.type] = +x.value;
  return p;
}
// turn of an exact moment, using local time at the chosen place
function turnOfMoment(ms) {
  const p = localParts(ms), dn = dnOf(p.year, p.month - 1, p.day);
  return turnOf(dn) + (p.hour * 60 + p.minute) / 1440 / yearLen(p.year);
}
// Events are shown on the phone's own clock, so abroad they agree with the clock on the wall; sun, moon
// and tides stay on the chosen place's. Only what is shown changes: the events keep their own time zones.
const phoneTz = () => { try { const z = Intl.DateTimeFormat().resolvedOptions().timeZone; return z && new Intl.DateTimeFormat('en-GB', { timeZone: z }) ? z : ''; } catch (e) { return ''; } };
let myTz = phoneTz();                    // looked up again in newDay()
const evTz = () => myTz || place().tz;
const noonAt = (dn, tz) => { const p = localParts(dn * DAY + 432e5, tz); return dnOf(p.year, p.month - 1, p.day) * 1440 + p.hour * 60 + p.minute; };
const awayOn = dn => evTz() !== place().tz && noonAt(dn, evTz()) !== noonAt(dn, place().tz);   // do the two clocks differ that day?
const zoneOn = dn => awayOn(dn) ? evTz().split('/').pop().replace(/_/g, ' ') : place().name;    // "Budapest"
const evTime = ms => hhmm(ms, evTz());
const hhmm = (ms, tz) => { const p = localParts(ms, tz); return `${String(p.hour).padStart(2, '0')}:${String(p.minute).padStart(2, '0')}`; };
const utcOffsetH = dn => { const p = localParts(dn * DAY + 12 * 36e5); return p.hour - 12; };

// ---------------------------------------------------------------- calendar facts
function easter(y) {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mo = Math.floor((h + l - 7 * m + 114) / 31), da = ((h + l - 7 * m + 114) % 31) + 1;
  return dnOf(y, mo - 1, da);
}
const holCache = {};
function holidays(y) {
  const key = y + set.holidays + set.usHolidays;
  if (holCache[key]) return holCache[key];
  const H = {};
  // two holiday sets can share a day (New Year, Christmas): keep one name when they mean the same day
  const add = (dn, pt, en, off = true, us = false) => {   // us: only a US holiday, so not a day off here
    const h = H[dn];
    if (!h) { H[dn] = [pt, en, off, us]; return; }
    h[3] = h[3] && us;
    if (h[1] !== en && h[1] !== pt) H[dn] = [h[0] + ' · ' + pt, h[1] + ' · ' + en, h[2] || off, h[3]];
    else h[2] = h[2] || off;
  };
  if (set.holidays !== 'none') {
    const e = easter(y);
    add(dnOf(y, 0, 1), 'Ano Novo', "New Year's Day");
    add(e - 47, 'Carnaval', 'Carnival (optional)', false);
    add(e - 2, 'Sexta-feira Santa', 'Good Friday');
    add(e, 'Páscoa', 'Easter Sunday');
    add(dnOf(y, 3, 25), 'Dia da Liberdade', 'Freedom Day');
    add(dnOf(y, 4, 1), 'Dia do Trabalhador', 'Labour Day');
    add(e + 60, 'Corpo de Deus', 'Corpus Christi');
    add(dnOf(y, 5, 10), 'Dia de Portugal', 'Portugal Day');
    add(dnOf(y, 7, 15), 'Assunção', 'Assumption');
    add(dnOf(y, 9, 5), 'Implantação da República', 'Republic Day');
    add(dnOf(y, 10, 1), 'Todos-os-Santos', "All Saints' Day");
    add(dnOf(y, 11, 1), 'Restauração da Independência', 'Restoration of Independence');
    add(dnOf(y, 11, 8), 'Imaculada Conceição', 'Immaculate Conception');
    add(dnOf(y, 11, 25), 'Natal', 'Christmas Day');
    if (set.holidays === 'pt-lisbon') add(dnOf(y, 5, 13), 'Santo António', 'Lisbon municipal holiday');
    if (set.holidays === 'pt-porto') add(dnOf(y, 5, 24), 'São João', 'Porto municipal holiday');
  }
  if (set.usHolidays) {
    // US federal holidays. They count as days off (red) only when Portugal's are switched off; beside those they are blue.
    const off = set.holidays === 'none';
    const nth = (m, wd, n) => { const f = dnOf(y, m, 1); return f + (wd - ymd(f).wd + 7) % 7 + 7 * (n - 1); };
    const last = (m, wd) => { const l = dnOf(y, m + 1, 0); return l - (ymd(l).wd - wd + 7) % 7; };
    const us = (dn, en) => add(dn, en, 'US federal holiday', off, !off);
    us(dnOf(y, 0, 1), "New Year's Day");
    us(nth(0, 0, 3), 'Martin Luther King Jr. Day');
    us(nth(1, 0, 3), "Presidents' Day");
    us(last(4, 0), 'Memorial Day');
    us(dnOf(y, 5, 19), 'Juneteenth');
    us(dnOf(y, 6, 4), 'Independence Day');
    us(nth(8, 0, 1), 'Labor Day');
    us(nth(9, 0, 2), 'Columbus Day');
    us(dnOf(y, 10, 11), 'Veterans Day');
    us(nth(10, 3, 4), 'Thanksgiving');
    us(dnOf(y, 11, 25), 'Christmas Day');
  }
  return (holCache[key] = H);
}
const holOf = dn => holidays(ymd(dn).y)[dn] || null;

const SEASON_NAMES = ['Spring', 'Summer', 'Autumn', 'Winter'];
const seasonCache = {};
// season boundaries around a year: [{T, ms, name}] sorted
function seasonBounds(y) {
  const key = y + set.seasons + set.place;
  if (seasonCache[key]) return seasonCache[key];
  const out = [];
  for (let yy = y - 1; yy <= y + 1; yy++) for (let q = 0; q < 4; q++) {
    if (set.seasons === 'astro') { const ms = Astro.season(yy, q); out.push({ T: turnOfMoment(ms), ms, name: SEASON_NAMES[q] }); }
    else { const dn = dnOf(yy, 2 + 3 * q, 1); out.push({ T: turnOf(dn), ms: null, dn, name: SEASON_NAMES[q] }); }
  }
  return (seasonCache[key] = out);
}
function seasonAt(T) {
  const b = seasonBounds(2000 + Math.floor(T));
  for (let i = 0; i < b.length - 1; i++) if (T >= b[i].T && T < b[i + 1].T) return { s: b[i], e: b[i + 1], i, list: b };
  return { s: b[0], e: b[1], i: 0, list: b };
}

let phaseCache = { from: 0, to: 0, list: [] };
function phasesBetween(fromDn, toDn) {
  if (fromDn < phaseCache.from || toDn > phaseCache.to) {
    const f = fromDn - 400, t = toDn + 400;
    phaseCache = { from: f, to: t, list: Astro.phases(f * DAY, t * DAY).map(p => ({ ...p, dn: (() => { const q = localParts(p.ms); return dnOf(q.year, q.month - 1, q.day); })() })) };
  }
  return phaseCache.list.filter(p => p.dn >= fromDn && p.dn < toDn);
}
// Moon marks, in a circle of radius 10: the full moon as a grey photo-like disc, the new moon as a thin
// crescent on a dark disc of sky. The images (#moon0, #moon2) are in index.html; render() places, turns and sizes them.
const MOON = { 0: '<circle class="sky" r="10"/><use href="#moon0"/>', 2: '<use href="#moon2"/>' };
const PHASE = ['New moon', 'First quarter', 'Full moon', 'Last quarter'];
function moonOn(dn) {
  const list = phasesBetween(dn - 40, dn + 40);
  const ev = list.find(p => p.dn === dn);
  const news = list.filter(p => p.q === 0), noon = dn * DAY + 432e5;
  const prev = news.filter(p => p.ms <= noon).pop(), next = news.find(p => p.ms > noon);
  const age = prev && next ? (noon - prev.ms) / (next.ms - prev.ms) : 0;
  const names = ['New moon', 'Waxing crescent', 'First quarter', 'Waxing gibbous', 'Full moon', 'Waning gibbous', 'Last quarter', 'Waning crescent'];
  return { ev, age, name: names[Math.round(age * 8) % 8], illum: Math.round((1 - Math.cos(2 * Math.PI * age)) / 2 * 100) };
}
// The moon as it looks that day, for the header: the full moon with its dark part shaded. The edge of
// the light is half an ellipse (a thin crescent is brightened to be seen); the lit side is the right while waxing (seen from the north).
function moonIcon(mo) {
  const f = mo.ev ? [0, .5, 1, .5][mo.ev.q] : mo.illum / 100, wax = mo.ev ? mo.ev.q < 2 : mo.age < .5;
  const name = mo.ev ? PHASE[mo.ev.q] : mo.name, r = 9.9, s = wax ? 0 : 1;   // s: which way round the dark side runs
  const shade = f >= 1 ? '' : `<path class="shade" d="M0,${-r}A${r},${r} 0 0 ${s} 0,${r}A${f1(Math.abs(1 - 2 * f) * r)},${r} 0 0 ${f < .5 ? s : 1 - s} 0,${-r}Z"/>`;
  return `<svg class="moon mi" viewBox="-10.5 -10.5 21 21" role="img" aria-label="${name}">${mo.ev && mo.ev.q === 0 ? MOON[0] : `<use href="#moon2"/>${f < .4 ? '<circle class="glow" r="9.8"/>' : ''}${shade}${f < 1 ? '<circle class="edge" r="10"/>' : ''}`}</svg>`;
}
const PHASE_AT = ['New at', 'First quarter at', 'Full at', 'Last quarter at'];
function sunOn(dn) { const p = place(), s = Astro.sun(dn * DAY, p.lat, p.lon); return { rise: s.rise, set: s.set, len: Math.round((s.set - s.rise) / 6e4) }; }

// weeks
const wsIdx = () => set.weekStart === 'sun' ? 6 : 0;
const weekStartDn = dn => dn - ((ymd(dn).wd - wsIdx() + 7) % 7);
function weekNo(dn) {
  if (set.weekStart === 'mon') { // ISO 8601
    const thu = dn - ymd(dn).wd + 3, y = ymd(thu).y;
    return { n: Math.floor((thu - dnOf(y, 0, 1)) / 7) + 1, y };
  }
  const { y } = ymd(dn), j = dnOf(y, 0, 1), off = (ymd(j).wd + 1) % 7;
  return { n: Math.floor((dn - j + off) / 7) + 1, y };
}

// units: [startTurn, endTurn] of the level's unit containing dn
function unitOf(lv, dn) {
  const { y, m } = ymd(dn);
  if (lv === 'day') return [turnOf(dn), turnOf(dn + 1)];
  if (lv === 'week') { const s = weekStartDn(dn); return [turnOf(s), turnOf(s + 7)]; }
  if (lv === 'month') return [turnOf(dnOf(y, m, 1)), turnOf(dnOf(y, m + 1, 1))];
  if (lv === 'season') { const s = seasonAt(turnOf(dn) + .5 / 365); return [s.s.T, s.e.T]; }
  return [y - 2000, y - 1999];
}
function addUnits(dn, lv, n) {
  const { y, m, d } = ymd(dn);
  if (lv === 'day') return dn + n;
  if (lv === 'week') return dn + 7 * n;
  if (lv === 'month') { const last = dnOf(y, m + n + 1, 0); return Math.min(dnOf(y, m + n, d), last); }
  if (lv === 'year') return Math.min(dnOf(y + n, m, d), dnOf(y + n, m + 1, 0));
  // season: same offset into the next/previous season
  let T = turnOf(dn) + .5 / 365, s = seasonAt(T);
  const off = dn - dnFromTurn(s.s.T);
  for (let i = 0; i < Math.abs(n); i++) s = seasonAt(n > 0 ? s.e.T + 1e-6 : s.s.T - 1e-6);
  const start = dnFromTurn(s.s.T), end = dnFromTurn(s.e.T - 1e-9);
  return Math.min(end, start + off);
}

// ---------------------------------------------------------------- events (iCloud via /api/events)
// The wheel is public; calendars appear only for a signed-in person (Cloudflare Access).
let spans = [];   // multi-day events, drawn as arcs in the ring inside the days
let meError = '', events = {}, evStatus = '', calendars = [], account = null, evErrors = [];
let lastSync = 0;
const api = (path, opt = {}) => fetch(CFG.api + path, { credentials: 'same-origin', ...opt, headers: { 'X-Wheel': '1', ...(opt.body ? { 'Content-Type': 'application/json' } : {}), ...(opt.headers || {}) } });
async function loadAccount() {
  if (!CFG.api) return;
  try {
    const r = await api('/me');
    const j = await r.json().catch(() => null);
    account = r.ok && j && j.signedIn ? j : null;
    meError = !r.ok && j && j.error ? j.error : '';
  } catch (e) { account = null; meError = ''; }   // not signed in: Access redirects, which fetch can't follow
  if (!account) { events = {}; calendars = []; built = null; draw(); }
  else { sharePrefs(); await loadStore(); }      // show what the phone already has, before any network sync
  paintAccount();
}
// The server keeps a copy of these settings, so Claude shows the same wheel (functions/api/prefs.js).
let prefsTimer = null, prefsSent = '';
function sharePrefs() {
  if (!CFG.api || !account) return;
  const { theme, refresh, ...look } = set, body = JSON.stringify({ ...look, tz: place().tz });
  if (body === prefsSent) return;
  clearTimeout(prefsTimer);
  prefsTimer = setTimeout(() => api('/prefs', { method: 'PUT', body }).then(r => { if (r.ok) { prefsSent = body; try { localStorage.setItem('wheel.prefsSent', body); } catch (e) { /* ignore */ } } }).catch(() => {}), 1500);
}
try { prefsSent = localStorage.getItem('wheel.prefsSent') || ''; } catch (e) { /* storage unavailable */ }
// ---- events live on the device (IndexedDB); a sync fetches only what changed
// v: what parseCalendar keeps per event; a store from an older page is shown, then fetched again in full
const STORE_V = 2;
let store = { state: {}, conns: {}, v: STORE_V }, expandedFor = null, syncing = false;
const idb = (() => {
  let db = null;
  const open = () => db || (db = new Promise((res, rej) => { const r = indexedDB.open('calendar-wheel', 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }));
  const tx = (mode, fn) => open().then(d => new Promise((res, rej) => { const t = d.transaction('kv', mode), q = fn(t.objectStore('kv')); t.oncomplete = () => res(q && q.result); t.onerror = () => rej(t.error); }));
  return { get: k => tx('readonly', s => s.get(k)).catch(() => null), set: (k, v) => tx('readwrite', s => s.put(v, k)).catch(() => null) };
})();
const storeKey = () => 'events:' + account.email;
async function loadStore() {
  store = (await idb.get(storeKey())) || { state: {}, conns: {}, v: STORE_V };
  if (store.v !== STORE_V) Object.assign(store, { state: {}, v: STORE_V });
  expandedFor = null; expandEvents();
}
// turn the stored items into day-by-day events for a few years around the cursor
function expandEvents() {
  const y = ymd(curDn()).y;
  if (expandedFor === y) return;
  expandedFor = y;
  const from = Date.UTC(y - 2, 0, 1), to = Date.UTC(y + 3, 0, 1), map = {};
  spans = [];
  calendars = [];
  allEvents = [];
  let n = 0;
  for (const [cid, c] of Object.entries(store.conns)) for (const cal of c.calendars || []) {
    const id = cid + ':' + cal.id;
    calendars.push({ ...cal, id });
    const vevents = Object.entries((c.items || {})[cal.id] || {}).flatMap(([k, vs]) => vs.map(v => { v._key = k; return v; }));   // _key: the item it came from
    for (const e of c.expanded ? c.expanded[cal.id] || [] : expand(vevents, from, to)) {   // inside Claude the server has expanded them
      const s = Date.parse(e.start), en = Date.parse(e.end);
      const d0 = e.allDay ? Math.round(s / DAY) : (p => dnOf(p.year, p.month - 1, p.day))(localParts(s, evTz()));
      const d1 = e.allDay ? Math.round(en / DAY) - 1 : (p => dnOf(p.year, p.month - 1, p.day))(localParts(Math.max(s, en - 1), evTz()));
      const ev = { ...e, s, en, d0, cal: id, color: cal.color };
      allEvents.push(ev);
      // multi-day only when it spans days AND lasts 36 hours or more; a shorter event that crosses
      // midnight (a late party, a night flight) stays a single-day event on the day it starts
      const multi = d1 > d0 && en - s >= 36 * 36e5, last = multi ? d1 : d0;
      for (let dn = d0; dn <= last && dn - d0 < 60; dn++) (map[dn] = map[dn] || []).push(ev);
      if (multi) spans.push({ d0, d1: Math.min(d1, d0 + 365), ev });
      n++;
    }
  }
  markDuplicates();
  events = map; built = null; draw(); paintPanel(); refreshEvent();
  return n;
}
// What was just added, changed or deleted here stays as it is on the wheel, even when a sync answers with
// an older picture: one that was already under way, or iCloud taking a moment to catch up.
const LOCAL_MS = 30000;
const localEdits = new Map();              // "conn calendar key" -> { at, item (null = deleted) }
let syncAgain = false, laterSync = null;
const editKey = (conn, cal, key) => conn + '\n' + cal + '\n' + key;
async function applyLocal(conn, cal, key, item) {
  const c = store.conns[conn];
  if (!c) return;
  const items = c.items[cal] = c.items[cal] || {};
  if (item) items[key] = item; else delete items[key];
  localEdits.set(editKey(conn, cal, key), { at: Date.now(), item });
  await idb.set(storeKey(), store);
}
// redraw now, check with iCloud now, and once more when iCloud has surely caught up
function refreshAfterEdit() {
  expandedFor = null; expandEvents();
  syncEvents(true);
  clearTimeout(laterSync); laterSync = setTimeout(() => syncEvents(true), LOCAL_MS + 2000);
}
async function syncEvents(force) {
  if (syncing && force) syncAgain = true;     // run once more when this one is done
  if (!CFG.api || !account || syncing) return;
  if (!account.connections.length) { evStatus = 'No calendars connected yet'; paintStatus(); return; }
  if (!force && Date.now() - lastSync < set.refresh * 6e4 * .9) return;
  syncing = true; evStatus = 'Checking for changes…'; paintStatus();
  const began = Date.now();
  try {
    const r = await api('/sync', { method: 'POST', body: JSON.stringify({ state: store.state }) });
    if (r.status === 401) { account = null; paintAccount(); throw new Error('signed out'); }
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const res = (await r.json()).connections || {};
    let changed = 0;
    const errs = [];
    for (const id of Object.keys(store.conns)) if (!res[id]) { delete store.conns[id]; delete store.state[id]; changed++; }
    for (const [id, c] of Object.entries(res)) {
      if (c.error) { errs.push(c.error); continue; }
      const cur = store.conns[id] || (store.conns[id] = { calendars: [], items: {} });
      cur.calendars = c.calendars;
      for (const k of Object.keys(cur.items)) if (!c.calendars.some(x => x.id === k)) delete cur.items[k];
      for (const [calId, ch] of Object.entries(c.changes || {})) {
        const items = ch.full ? {} : (cur.items[calId] || {});
        for (const k of ch.deleted || []) delete items[k];
        for (const [k, text] of Object.entries(ch.items || {})) items[k] = parseCalendar(text);
        // keep recent changes made here; then forget this calendar's sync mark, so the next sync asks again
        for (const [k, l] of localEdits) {
          const [cn, cl, key] = k.split('\n');
          if (cn !== id || cl !== calId || l.at + LOCAL_MS < began) continue;
          if (l.item) items[key] = l.item; else delete items[key];
          const had = ((store.state[id] || {}).cals || {})[calId];
          if (c.state && c.state.cals) { if (had) c.state.cals[calId] = had; else delete c.state.cals[calId]; }
        }
        cur.items[calId] = items;
        changed += (ch.deleted || []).length + Object.keys(ch.items || {}).length + (ch.full ? 1 : 0);
      }
      store.state[id] = c.state;
    }
    for (const [k, l] of localEdits) if (l.at + LOCAL_MS < began) localEdits.delete(k);
    if (changed) { await idb.set(storeKey(), store); expandedFor = null; expandEvents(); }
    lastSync = Date.now();
    const total = Object.values(events).reduce((a, l) => a + l.length, 0);
    evStatus = `Up to date ${new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })} · ${changed ? changed + ' changes' : 'no changes'}` + errs.map(e => ' · ' + e).join('');
  } catch (err) { evStatus = 'Sync failed: ' + err.message; }
  syncing = false; paintStatus();
  if (syncAgain) { syncAgain = false; syncEvents(true); }
}
// The same event in several calendars is shown once: from the primary calendar if it has it, else from
// the first calendar in the list that does. "The same" = same start, and same title or same event ID.
// Calendars switched off in settings don't count, and repeats within one calendar are left alone.
let allEvents = [], dups = new Set();
function markDuplicates() {
  dups = duplicateEvents(allEvents, calendarOrder(calendars.map(c => c.id), set.primaryCal, set.hiddenCals));   // functions/_lib/dups.js
  markTrips();
}
// The same trip kept in two calendars under different names (yours and, say, TripIt's) gets one bar. "The
// same trip" = in different calendars, the same first and last day, and a telling word in common in their
// titles or places. The bar is the more important calendar's; its popup names the other one and opens it.
let trips = new Map();                   // event -> the events of its trip, the one shown first
const TRIP_WORDS = new Set(('trip travel visit visiting with from para com viagem holiday vacation week weekend possible hotel flight stay days here ' + MONTHS.join(' ')).toLowerCase().split(' '));
const tripWords = e => new Set(`${e.title || ''} ${e.location || ''}`.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().split(/[^\p{L}]+/u).filter(w => w.length > 3 && !TRIP_WORDS.has(w)));
function markTrips() {
  trips = new Map();
  const order = calendarOrder(calendars.map(c => c.id), set.primaryCal, set.hiddenCals), days = new Map();
  for (const x of spans) if (shown(x.ev)) { const k = x.d0 + ' ' + x.d1; days.set(k, [...(days.get(k) || []), x.ev]); }
  for (const list of days.values()) {
    const groups = [];
    for (const e of list.sort((a, b) => order.indexOf(a.cal) - order.indexOf(b.cal))) {
      const w = tripWords(e), to = groups.find(q => q.every(x => x.cal !== e.cal) && [...tripWords(q[0])].some(t => w.has(t)));
      if (to) to.push(e); else groups.push([e]);
    }
    for (const q of groups) if (q.length > 1) for (const e of q) trips.set(e, q);
  }
}
const ownBar = e => shown(e) && (!trips.has(e) || trips.get(e)[0] === e);
const shown = e => !set.hiddenCals.includes(e.cal) && !dups.has(e);
const eventsOn = dn => (events[dn] || []).filter(shown);
// Looking at today or later, the wheel shows past events only from the last 30 days; on a past day, all.
const PAST_DAYS = 30;
const oldestDn = () => selDn < todayDn() ? -Infinity : todayDn() - PAST_DAYS;
let syncTimer = null;
function scheduleSync() { clearInterval(syncTimer); if (CFG.api && set.refresh > 0) syncTimer = setInterval(() => syncEvents(true), set.refresh * 6e4); }
if (window.WHEEL_CFG) document.addEventListener('visibilitychange', () => { if (!document.hidden && !account) loadAccount(); });
document.addEventListener('visibilitychange', () => { if (!document.hidden) { newDay(); syncEvents(false); } });
// The page often stays open overnight. When the date changes, a wheel left on "today" moves on to the
// new day; one left on another day stays there and only the today marks move. Not under someone's finger
// or an open dialog: then it waits for the next look.
let dayWas = todayDn();
function newDay() {
  const now = todayDn(), tz = phoneTz();
  if ((now === dayWas && tz === myTz) || document.hidden || g || curEv || !$('addsheet').classList.contains('hidden')) return;
  const follow = selDn === dayWas;
  dayWas = now;
  if (tz !== myTz) { myTz = tz; expandedFor = null; expandEvents(); }   // another time zone: some events move to another day
  if (follow) goTo(level, now, 600); else { hubKey = ''; draw(); }
}
setInterval(newDay, 3e4);
addEventListener('pageshow', newDay);

// ---------------------------------------------------------------- geometry and view
const S = $('stage'), WG = $('wheel'), WIN = $('win'), HUB = $('hub'), OVER = $('over'), CUR = $('cursor');
const rad = a => a * Math.PI / 180, dir = a => [-Math.sin(rad(a)), Math.cos(rad(a))];
const ndiff = a => { a = ((a % 360) + 360) % 360; return a > 180 ? a - 360 : a; };
const angT = T => set.dir * 360 * T;
const st = { k: .2, th: 0, dx: 0, s: 1, y: 0 };   // scale, rotation, sideways shift of the wheel's middle in px, squeeze, px lower than usual
// The squeeze: at Two months zoom on the phone the half of the wheel with the coming months is narrower
// (st.s times its width), so more of them are on screen. That half is a stretched copy of the drawing
// (#sq); the names and moons (#over) are placed on the squeezed rings one by one, so they keep their shape.
const SQUEEZE = .8;
const sOf = lv => lv === 'twomonths' && !view.wide ? SQUEEZE : 1;
const onSq = x => st.s < 1 && x * set.dir < 0;          // x: from the wheel's middle
const sqX = x => onSq(x) ? x * st.s : x;
const spot = (t, rr) => [sqX(-rr * Math.sin(t)), rr * Math.cos(t)];   // t: angle on screen, from the bottom
const upright = (a, rr) => {                          // where a mark at angle a goes in #over, and how it is turned
  const t = rad(a + st.th), th = rad(-st.th), [x, y] = spot(t, rr), b = onSq(-Math.sin(t)) ? Math.atan2(Math.sin(t), st.s * Math.cos(t)) : t;
  return `translate(${(x * Math.cos(th) - y * Math.sin(th)).toFixed(2)} ${(x * Math.sin(th) + y * Math.cos(th)).toFixed(2)}) rotate(${(b * 180 / Math.PI - st.th).toFixed(2)})`;
};
let level = 'year', selDn = todayDn(), anim = null, built = null;
let view = { W: 390, H: 844, ax: 195, ay: 800 };
const curT = () => -st.th / (set.dir * 360);
const curDn = () => dnFromTurn(curT() + 1e-9);
const centre = () => [view.ax + st.dx, view.ay + st.y - st.k * R.rim];

// Wide screens (Mac, iPad landscape): the detail panel docks on the right and the wheel uses the
// space beside it; zoom levels are fitted to a width no wider than the screen is tall.
const isWide = () => innerWidth >= 900 && innerHeight >= 560;
function measure() {
  LEVELS = isWide() ? ALL_LEVELS : ALL_LEVELS.slice(1);
  if (typeof level !== 'undefined' && !LEVELS.includes(level)) level = LEVELS[0];
  const sb = $('safe').getBoundingClientRect().height, wide = isWide();
  const dock = wide ? Math.min(420, innerWidth * .32) + 24 : 0;   // the panel is always open
  const W = innerWidth - dock;
  // iPhones report the space for the home bar only some time after the page opens, so the wheel's place there
  // doesn't depend on it; the corner buttons' does (see seasonFit and yOf)
  view = { W, H: innerHeight, ax: W / 2, ay: innerHeight - (wide || CFG.embed ? sb : 0) - (wide ? 44 : 34), fw: Math.min(W, innerHeight * 1.3), wide };
  document.body.classList.toggle('wide', wide);
}
function kOf(lv, span) {                 // span: just the days across the screen, without filling the height
  if (lv === 'year') return Math.min(view.W - 16, (view.ay - 76) * 1.03) / 2030;
  const a = SPAN_DAYS[lv] / 365.25 * 360;
  const k = Math.min(view.fw * .96 / (2 * R.rim * Math.sin(rad(a / 2))), 14);
  if (lv === 'day') return Math.min(k, (view.H - 20 - DAY_TOP) / (921 - R.dayIn));   // the days and the first event lane fit the height
  if (lv !== 'season' || view.wide || span) return k;
  return seasonFit(k * R.rim).rim / R.rim;
}
// Season zoom on the phone: as big as fits between the header and the bottom, with the coming months in
// view on one side. The day marker and its lens, the day ring and the first event lane stay clear of the
// corner button (today, or the gear when dates run clockwise). base: the smallest rim; bottom: where it ends.
function seasonFit(base) {
  const b = $('today'), h = b.offsetHeight / 2, by = b.offsetTop + h, bx = b.offsetLeft + h;
  const top = $('safetop').getBoundingClientRect().height + 20 + HEAD_BIG;
  const at = rim => { const x = Math.min(view.W / 2, view.W - RIM_GAP - rim) - bx, d = rim * 924 / R.rim + h + 4; return Math.min(view.ay, by - Math.sqrt(Math.max(0, d * d - x * x)) + rim); };
  let rim = Math.max(base, view.W - RIM_GAP - 88);
  while (rim > base && at(rim) - 2 * rim < top) rim = Math.max(base, rim - 1);
  return { rim, bottom: at(rim) };
}
const DAY_TOP = 84;                  // px kept free above the day ring on wide screens, for the date and the buttons
const RIM_GAP = 4, HEAD_BIG = 116;   // px beside the wheel at Season zoom; height of the header above it in large type
// Season zoom on the phone: the wheel is wider than the screen, so it moves over until the side with
// the coming months is all in view and the past months run off the other edge. Two months zoom: the
// wheel is too big for that; it moves over as far as the header inside it still fits under the arch.
function dxOf(lv) {
  if ((lv !== 'season' && lv !== 'twomonths') || view.wide) return 0;
  return set.dir * Math.max(0, kOf('season', lv === 'twomonths') * R.rim + (lv === 'season' ? RIM_GAP : 8) - view.W / 2);
}
// Two months zoom on the phone: the wheel sits lower, nearer the bottom edge: as far as leaves the day
// ring and the first event lane clear of the today button, and the marker's foot on screen.
// Wide screens: at the closest zooms the rings are so tall that the days would be above the top of the
// window; the wheel sits lower there, and the outer event lanes run off the bottom instead.
function yOf(lv) {
  if (view.wide) return Math.max(0, DAY_TOP - (view.ay - (R.rim - R.dayIn) * kOf(lv)));
  if (lv === 'season') return seasonFit(kOf(lv, true) * R.rim).bottom - view.ay;
  if (lv !== 'twomonths') return 0;
  const b = $('today'), k = kOf(lv), x = view.ax + dxOf(lv) - (set.dir < 0 ? b.offsetLeft + b.offsetWidth / 2 : $('gear').offsetLeft + b.offsetWidth / 2);
  const lane = 924 * k, up = R.rim * k - Math.sqrt(Math.max(0, lane * lane - x * x));   // how far above the wheel's lowest point the lane is there
  return Math.min(b.offsetTop + up, view.H - 24) - view.ay;
}
function relayout(ms = 300) { measure(); hubKey = ''; built = null; goTo(level, selDn, ms); }
// the cursor always rests on the middle of the selected day, at every zoom level
const snapTurn = (lv, dn) => (turnOf(dn) + turnOf(dn + 1)) / 2;
const thOf = T => -angT(T);
function toWheel(x, y) {
  const [cx, cy] = centre(), vx = (x - cx) / st.k, vy = (y - cy) / st.k;
  const a = Math.atan2(-vx, vy) * 180 / Math.PI - st.th, Tc = curT();
  return { r: Math.hypot(vx, vy), T: Tc + ndiff(a - angT(Tc)) / (set.dir * 360) };
}

// ---------------------------------------------------------------- drawing the wheel
const f1 = v => Math.round(v * 10) / 10;
const pt = (r, a) => { const [x, y] = dir(a); return `${f1(x * r)},${f1(y * r)}`; };
function sector(r0, r1, a0, a1) {
  if (a1 < a0) [a0, a1] = [a1, a0];
  const L = a1 - a0 > 180 ? 1 : 0;
  return `M${pt(r1, a0)}A${r1},${r1} 0 ${L} 1 ${pt(r1, a1)}L${pt(r0, a1)}A${r0},${r0} 0 ${L} 0 ${pt(r0, a0)}Z`;
}
const radial = (r0, r1, a) => `M${pt(r0, a)}L${pt(r1, a)}`;
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function label(text, r, a, cls) {
  const [x, y] = dir(a).map(v => f1(v * r));
  return `<text class="${cls}" x="${x}" y="${y}" data-r="${f1(a)}" transform="rotate(${f1(a)} ${x} ${y})">${esc(text)}</text>`;
}

// draws twelve months centred on the cursor's month
function build() {
  if (account && expandedFor !== null && expandedFor !== ymd(curDn()).y) expandEvents();
  const c = ymd(curDn()), cm = c.y * 12 + c.m;
  const curSeasonT = seasonAt(turnOf(selDn) + .5 / 365).s.T;
  const oldest = oldestDn();
  const key = [cm, curSeasonT, oldest, todayDn(), JSON.stringify(set)].join('|');
  if (built === key) return;
  built = key;
  const m0 = cm - 6, from = dnOf(Math.floor(m0 / 12), m0 % 12, 1), to = dnOf(Math.floor((m0 + 12) / 12), (m0 + 12) % 12, 1);
  const A = dn => angT(turnOf(dn));
  const out = [], wk = [], hol = [], usHol = [], tick = [], tickL = [], dlab = [];
  // multi-day events: arcs in lanes between the days and the months, first-come lanes, at most 3
  const vis = spans.filter(x => x.d1 >= from && x.d1 >= oldest && x.d0 < to && ownBar(x.ev)).sort((a, b) => a.d0 - b.d0 || b.d1 - a.d1);
  const spanSet = new Set(vis.map(x => x.ev)), lanes = [[], [], []], arcs = [];
  const laneFor = (d0, d1) => { const i = lanes.findIndex(l => l.every(q => q[1] < d0 || q[0] > d1)); if (i >= 0) lanes[i].push([d0, d1]); return i; };
  for (const x of vis) {
    const i = laneFor(x.d0, x.d1); if (i < 0) continue;
    const r = 912 + i * 24, pad = 11 / r * 180 / Math.PI;
    let a0 = A(x.d0), a1 = A(x.d1 + 1); if (a1 < a0) [a0, a1] = [a1, a0];
    if (a1 - a0 > 2 * pad) { a0 += pad; a1 -= pad; } else a0 = a1 = (a0 + a1) / 2;
    arcs.push(`<path class="evspan" d="M${pt(r, a0)}A${r},${r} 0 ${a1 - a0 > 180 ? 1 : 0} 1 ${pt(r, a1)}" style="stroke:${esc(x.ev.color || 'var(--accent)')}"/>`);
    // the title in the day-number type; if it doesn't fit it is cut, the last letter faded, no "…"
    const fit = Math.floor((r * rad(a1 - a0) + 12) / 7.4), t = x.ev.title || '';
    if (fit >= 2) {
      // cut titles fade out across the last letter with a gradient (a <tspan> sat raised in Safari)
      const cut = t.length > fit, am = (a0 + a1) / 2, [lx, ly] = dir(am).map(v => f1(v * r));
      let fill = '';
      if (cut) {
        const id = `evf${dlab.length}`, st0 = f1(100 - 100 / fit);
        dlab.push(`<linearGradient id="${id}"><stop offset="${st0}%" stop-color="#fff"/><stop offset="100%" stop-color="#fff" stop-opacity=".1"/></linearGradient>`);
        fill = ` style="fill:url(#${id})"`;
      }
      dlab.push(`<text class="evlab" x="${lx}" y="${ly}" data-r="${f1(am)}" transform="rotate(${f1(am)} ${lx} ${ly})"${fill}>${esc(cut ? t.slice(0, fit) : t)}</text>`);
    }
  }
  // all-day events of a single day (birthdays, deadlines): a dot, in the first lane free that day
  for (const e of allEvents) if (e.allDay && e.en - e.s < 36 * 36e5 && e.d0 >= from && e.d0 < to && e.d0 >= oldest && shown(e)) {
    const i = laneFor(e.d0, e.d0); if (i < 0) continue;
    const [x, y] = dir((A(e.d0) + A(e.d0 + 1)) / 2).map(v => f1(v * (912 + i * 24)));
    arcs.push(`<circle class="evdot" cx="${x}" cy="${y}" r="9" style="fill:${esc(e.color || 'var(--accent)')}"/>`);
  }
  for (let dn = from; dn < to; dn++) {
    const t = ymd(dn), a0 = A(dn), a1 = A(dn + 1), am = (a0 + a1) / 2;
    if (set.weekend && t.wd >= 5) wk.push(sector(R.dayIn, R.dayOut, a0, a1));
    const h = holOf(dn);
    if (h) (h[3] ? usHol : hol).push(sector(R.dayIn, R.dayOut, a0, a1));
    if (t.d !== 1) (dn === weekStartDn(dn) ? tickL : tick).push(radial(R.dayOut - (dn === weekStartDn(dn) ? 12 : 7), R.dayOut, a0));
    const cls = (t.wd >= 5 ? ' we' : '') + (h ? ' hol' + (h[3] ? ' us' : '') : '') + (dn === todayDn() ? ' today' : '');
    dlab.push(label(t.d, 877, am, 'dnum' + cls), label('MTWTFSS'[t.wd], 861, am, 'dwd' + cls));
  }
  out.unshift(`<path class="wkend" d="${wk.join('')}"/><path class="holfill" d="${hol.join('')}"/><path class="holfill us" d="${usHol.join('')}"/>`);
  out.push(`<path class="tick" d="${tick.join('')}"/><path class="tick mon" d="${tickL.join('')}"/>${arcs.join('')}`);
  // months
  const ml = [], big = [];
  for (let k = 0; k < 12; k++) {
    const mm = m0 + k, y = Math.floor(mm / 12), m = mm % 12, s = dnOf(y, m, 1), e = dnOf(y, m + 1, 1);
    const isCur = mm === cm;
    if (m % 2 || isCur) out.push(`<path class="mseg${isCur ? ' cur' : ''}" d="${sector(R.monthIn, R.dayIn, A(s), A(e))}"/>`);
    if (m) ml.push(radial(R.monthIn, R.rim, A(s)));
    big.push(label(m === 0 ? `January ${y}` : MONTHS[m], 806, (A(s) + A(e)) / 2, 'mlab' + (isCur ? ' cur' : '')));
    if (m === 0) out.push(`<path class="ystart" d="${radial(R.seasonIn, R.rim + 30, A(s))}"/>`);
  }
  out.push(`<path class="mline" d="${ml.join('')}"/>`);
  // seasons
  const T0 = turnOf(from), T1 = turnOf(to), sl = [];
  const sb = seasonBounds(2000 + Math.floor((T0 + T1) / 2));
  const pieces = [];
  for (let i = 0; i < sb.length - 1; i++) {
    const a = Math.max(T0, sb[i].T), b = Math.min(T1, sb[i + 1].T);
    if (b <= a) continue;
    const sc = sb[i].name.toLowerCase() + (sb[i].T === curSeasonT ? ' cur' : '');
    out.unshift(`<path class="sfill s-${sc}" d="${sector(R.seasonIn, R.monthIn, angT(a), angT(b))}"/>`);
    if (sb[i].T > T0) sl.push(radial(R.seasonIn, R.monthIn, angT(sb[i].T)));
    pieces.push({ a, b, name: sb[i].name, cur: sb[i].T === curSeasonT, k: sb[i].T });
  }
  // The window is one full turn, so the season cut by its far seam shows as two pieces side by side
  // (this year's tail and next year's head): join them so the name is shown only once.
  if (pieces.length > 1 && pieces[0].name === pieces[pieces.length - 1].name) {
    const f = pieces.shift(), l = pieces[pieces.length - 1];
    l.b += f.b - f.a; l.cur = l.cur || f.cur;
  }
  for (const { a, b, name, cur, k } of pieces) if ((b - a) * 365 > 25)
    big.push(label(name, SEASON_LR, angT((a + b) / 2), 'slab' + (cur ? ' cur' : ''))
      .replace('<text ', `<text data-k="${k}" data-s0=""${f1(Math.min(angT(a), angT(b)))}" data-s1="${f1(Math.max(angT(a), angT(b)))}" `));
  out.push(`<path class="sline" d="${sl.join('')}"/>`);
  // moon
  const moons = [];
  if (set.moon) for (const p of phasesBetween(from, to)) if (p.q % 2 === 0) {
    moons.push(`<g class="moon ${p.q ? 'full' : 'new'}" data-a="${f1((A(p.dn) + A(p.dn + 1)) / 2)}">${MOON[p.q]}</g>`);
  }
  out.push(`<g class="dl">${dlab.join('')}</g>`);
  WIN.innerHTML = out.join(''); OVER.innerHTML = moons.join('') + `<g class="bl">${big.join('')}</g>`;
  labels = [...S.querySelectorAll('#win text[data-r],#over text[data-r]')].map(el => ({ el, over: OVER.contains(el), r: +el.dataset.r, x: el.getAttribute('x'), y: el.getAttribute('y'), f: false,
    s0: el.dataset.s0 === undefined ? null : +el.dataset.s0, s1: +el.dataset.s1, mid: +el.dataset.r, hw: el.textContent.length * 10.5 / SEASON_LR * 180 / Math.PI }));
  // a rebuild keeps each season name where it was, so a name riding out with its slice doesn't jump
  for (const L of labels) if (L.s0 !== null && seasonR.has(L.el.dataset.k)) {
    const a = seasonR.get(L.el.dataset.k), [x, y] = dir(a).map(v => (v * SEASON_LR).toFixed(2));
    L.r = a; L.x = x; L.y = y; L.el.setAttribute('x', x); L.el.setAttribute('y', y);
  }
  dots = [...OVER.querySelectorAll('.moon')];
  dotR = 0; lodKey = null;                              // not '': that is Year zoom's own key, and the last zoom's look would stay on
}

const seasonR = new Map();
let labels = [], dots = [], dotR = 0, moonAt = 0, lodKey = '', queued = false, hubKey = '';
let sqWas = false;
function render() {
  queued = false;
  build();
  const [cx, cy] = centre();
  WG.setAttribute('transform', `translate(${cx} ${cy}) scale(${st.k}) rotate(${st.th})`);
  OVER.setAttribute('transform', WG.getAttribute('transform'));
  const sq = st.s < 1;
  if (sq) {
    const right = set.dir < 0, half = on => ({ x: Math.round(cx) - (on ? 0 : 5000), width: 5000 });
    for (const [id, on] of [['sqkeep', !right], ['sqpress', right]]) for (const [k, v] of Object.entries(half(on))) $(id).firstElementChild.setAttribute(k, v);
    WG.parentElement.setAttribute('clip-path', 'url(#sqkeep)');
    $('sq').firstElementChild.setAttribute('transform', `translate(${cx} 0) scale(${st.s} 1) translate(${-cx} 0)`);
  } else if (sqWas) { WG.parentElement.removeAttribute('clip-path'); for (const L of labels) L.f = null; dotR = 0; }
  sqWas = sq;
  HUB.setAttribute('transform', `rotate(${-st.th})`);
  const foot = view.wide ? view.ay + 22 : view.ay + st.y + 22 - Math.min(6, st.y);
  CUR.setAttribute('d', `M${cx},${foot - 8}L${cx},${cy + R.seasonIn * st.k}M${cx - 6},${foot}L${cx},${foot - 10}L${cx + 6},${foot}`);
  const pxDay = st.k * 2 * Math.PI * 877 / 365.25;
  const key = (pxDay > 10 ? 'zd ' : '') + (pxDay > 22 ? 'zw ' : '') + (st.k * 100 > 28 ? 'zk ' : '') + (st.k > .42 ? 'zm ' : '') + (sq ? 'sq' : '');
  if (key !== lodKey) { S.setAttribute('class', key); lodKey = key; }
  // While the wheel or the day list is being scrolled, from one zoom level before the day numbers
  // disappear outward, a glass lens over the selected day shows its number.
  const pxAt = lv => kOf(lv) * 2 * Math.PI * 877 / 365.25, hid = LEVELS.findIndex(lv => pxAt(lv) <= 10);
  const lens = $('lens'), lensOn = pxDay <= 10 || (hid > 0 && LEVELS.indexOf(level) >= hid - 1 && pxDay <= 22);
  lens.classList.toggle('on', lensOn && scrolling);
  if (lensOn) {
    const t = rad(angT(turnOf(selDn) + .5 / 365.25) + st.th), rr = 876 * st.k;
    const lx = cx - rr * Math.sin(t), ly = cy + rr * Math.cos(t);
    lens.style.transform = `translate3d(${f1(lx)}px,${f1(ly)}px,0)`;
    // the wheel beneath, magnified, as if seen through the glass
    const m = 2.4;
    lens.firstElementChild.firstElementChild.setAttribute('transform', `translate(28 28) scale(${m}) translate(${f1(-lx)} ${f1(-ly)})`);
    const d = ymd(selDn), txt = String(d.d);
    if (lens.dataset.k !== txt + d.wd) { lens.dataset.k = txt + d.wd; lens.querySelector('.ln').textContent = txt; lens.querySelector('.lw').textContent = WD[d.wd].slice(0, 3).toUpperCase(); }
  }
  // Season names stay in the middle of their slice while the whole slice is on screen. When part of
  // it is off screen they slide to stay in the part you can see, and once the slice leaves the screen
  // the name rides out with it at its edge (never blinking back to the middle).
  shapePanel(cx, cy);                                   // first: the labels below avoid the panel's current shape
  placeAdd(cy);
  const SR = SEASON_LR * st.k, cur = -st.th, m = 14;
  const covered = panelArc && SR < panelArc.r;          // the phone panel hides the season ring
  const onScreen = a => { const p = spot(rad(a + st.th), SR), x = cx + p[0], y = cy + p[1]; return !covered && x > m && x < view.W - m && y > m && y < view.H - m; };
  let more = false;
  for (const L of labels) if (L.s0 !== null) {
    const N = 48, step = (L.s1 - L.s0) / N, vis = [];
    for (let i = 0; i <= N; i++) vis.push(onScreen(L.s0 + i * step));
    let a = L.mid;
    if (!vis.every(Boolean)) {
      // the visible stretch of the slice nearest the cursor
      let best = null;
      for (let i = 0; i <= N; i++) if (vis[i]) {
        let j = i; while (j < N && vis[j + 1]) j++;
        // the exact edges of the visible stretch (between samples), so the name glides, not steps
        const edge = (inA, outA) => { for (let k = 0; k < 14; k++) { const m2 = (inA + outA) / 2; if (onScreen(m2)) inA = m2; else outA = m2; } return inA; };
        const lo = i > 0 ? edge(L.s0 + i * step, L.s0 + (i - 1) * step) : L.s0;
        const hi = j < N ? edge(L.s0 + j * step, L.s0 + (j + 1) * step) : L.s1;
        const d = L.r < lo ? lo - L.r : L.r > hi ? L.r - hi : 0;   // the stretch the name is on (or nearest)
        if (!best || d < best.d) best = { lo, hi, d };
        i = j;
      }
      const e0 = L.s0 + L.hw, e1 = L.s1 - L.hw;
      // the whole slice has left the screen: ride out with it
      const near = b => { const p = spot(rad(b + st.th), SR), x = cx + p[0], y = cy + p[1]; return x > -60 && x < view.W + 60 && y > -60 && y < view.H + 60; };
      if (!best && near(L.r) && !covered) a = L.r;
      else if (best && best.hi - best.lo >= 2 * L.hw) a = Math.min(best.hi - L.hw, Math.max(best.lo + L.hw, L.mid));
      else a = e0 <= e1 ? Math.min(e1, Math.max(e0, best ? (best.lo + best.hi) / 2 : cur)) : L.mid;
    }
    // never jump: a name that must move further (its stretch left the screen, another part of the
    // slice is still in view) glides there at most 14 px a frame
    const maxD = 14 / Math.max(SR, 1) * 180 / Math.PI;
    if (Math.abs(a - L.r) > maxD && Number.isFinite(L.r)) { a = L.r + Math.sign(a - L.r) * maxD; more = true; }
    if (Math.abs(a - L.r) > .005) {
      const [x, y] = dir(a).map(v => (v * SEASON_LR).toFixed(2));
      L.r = a; L.x = x; L.y = y; L.f = null;
      L.el.setAttribute('x', x); L.el.setAttribute('y', y);
    }
    seasonR.set(L.el.dataset.k, L.r);
  }
  if (more) draw();
  for (const L of labels) {
    const flip = Math.abs(ndiff(L.r + st.th)) > 90;
    if (sq && L.over) L.el.setAttribute('transform', `${upright(L.r, Math.hypot(L.x, L.y))} rotate(${flip ? 180 : 0}) translate(${-L.x} ${-L.y})`);
    else if (flip !== L.f) { L.f = flip; L.el.setAttribute('transform', `rotate(${L.r + (flip ? 180 : 0)} ${L.x} ${L.y})`); }
  }
  // Moon marks: under the number while the day numbers show; without them, larger in the middle of the day ring.
  const nums = pxDay > 10, dr = nums ? Math.min(11, Math.max(6.5, pxDay * .27)) / st.k : Math.min(21, 6.5 / st.k), mr = nums ? 894 : 876;
  if (sq) for (const d of dots) d.setAttribute('transform', `${upright(+d.dataset.a, mr)} scale(${(dr / 10).toFixed(3)})`);
  else if (Math.abs(dr - dotR) > dotR * .04 || mr !== moonAt) {
    dotR = dr; moonAt = mr;
    for (const d of dots) { const a = +d.dataset.a, [x, y] = dir(a).map(v => f1(v * mr)); d.setAttribute('transform', `translate(${x} ${y}) rotate(${f1(a)}) scale(${(dr / 10).toFixed(3)})`); }
  }
  paintHub(cy);
}
// Phone: the panel is always open. It starts at the very top edge and its lower edge is always a
// curve married to the wheel:
//  - bowl: it is cut by the inner circle of the season ring (or the month ring, or the day ring,
//    whichever leaves it a useful height). When that circle is narrower than the screen the panel
//    becomes the oblong framed by the wheel's inner circle, and its text starts lower to fit.
//  - cap: when the whole wheel is on screen (fully zoomed out) the panel fills the top and its lower
//    edge hugs the wheel's rim from above without touching it.
//  - split: when there is room for the header above the wheel and a useful circle inside it (Season
//    zoom), the header fills the top like the cap and only the day list sits inside the wheel.
const HEAD_HW = 129;   // half the width of the header's widest line inside the wheel
const FADE = 34;                      // px over which the day list fades out towards the ring around it
let panelShape = '', panelArc = null, panelCap = null, panelSplit = null;
function shapePanel(cx, cy) {
  const p = $('panel');
  if (isWide()) { if (panelShape) { p.removeAttribute('style'); p.classList.remove('oblong', 'split'); panelShape = ''; panelArc = panelCap = panelSplit = null; panelFade(); } return; }
  const W = view.W, H = view.H;
  const rimR = R.rim * st.k, gap = 10;
  let r = 0;
  panelArc = panelCap = panelSplit = null;
  const inR = R.seasonIn * st.k - 2, headTop = $('safetop').getBoundingClientRect().height + 10, headBot = cy - rimR - gap;
  if (level !== 'year' && inR > 140 && cy + inR < H - 60 && headBot - headTop >= 100) { r = inR; panelSplit = { big: headBot - headTop >= HEAD_BIG - 1 }; }
  else if (cy + rimR <= H - 4 && cy - rimR - gap > H * .3) panelCap = { cx, cy, r: rimR + gap };
  else for (const ring of [R.seasonIn, R.monthIn, R.dayIn]) {
    const rr = ring * st.k - 2, bottom = cy + rr;
    if (rr > 110 && bottom > H * .34 && bottom < H - 120) { r = rr; break; }
  }
  let key, css, oblong = false;
  // the area above the wheel, its lower edge hugging the rim
  const capPath = rg => {
    // each side: where the curve meets the screen edge, or, when it stops short of it, its widest point
    const x0 = Math.max(0, cx - rg), x1 = Math.min(W, cx + rg), yAt = x => cy - Math.sqrt(Math.max(0, rg * rg - (x - cx) ** 2));
    const y0 = yAt(x0), y1 = yAt(x1), hp = Math.max(y0, y1), n = v => v.toFixed(1);
    const path = `M0 0H${W}V${n(y1)}H${n(x1)}A${n(rg)} ${n(rg)} 0 0 0 ${n(x0)} ${n(y0)}H0Z`;
    return { hp, path };
  };
  if (panelSplit) {
    panelArc = { cx, cy, r };
    const { path } = capPath(rimR + gap);
    const circle = `M${(cx - r).toFixed(1)} ${cy.toFixed(1)}a${r.toFixed(1)} ${r.toFixed(1)} 0 1 1 ${(2 * r).toFixed(1)} 0a${r.toFixed(1)} ${r.toFixed(1)} 0 1 1 ${(-2 * r).toFixed(1)} 0Z`;
    key = `split ${Math.round(cy)} ${Math.round(r)} ${Math.round(cx)} ${Math.round(headTop)} ${Math.round(headBot)}`;
    css = { height: (cy + r) + 'px', maxHeight: 'none', clipPath: `path('${path}${circle}')`, padding: `${headTop.toFixed(0)}px 18px 0` };
    p.style.setProperty('--ltop', (cy - r) + 'px'); 
    const half = Math.sqrt((r - FADE) ** 2 - 44 ** 2);   // the selected day's frame ends where the fade begins
    p.style.setProperty('--lleft', Math.max(10, cx - half) + 'px'); p.style.setProperty('--lright', Math.max(10, W - cx - half) + 'px');
  } else if (panelCap) {
    const { r: rg } = panelCap, { hp, path } = capPath(rg);
    key = `cap ${Math.round(hp)} ${Math.round(rg)} ${Math.round(cx)}`;
    css = { height: hp + 'px', maxHeight: 'none', clipPath: `path('${path}')`, padding: '' };
  } else if (r) {
    panelArc = { cx, cy, r };
    // where the header fits inside the circle: the circle's chord must be as wide as the header.
    // Its middle hx is where it can start highest: each line (how far down it is, half its width)
    // has to clear the arch, which is tighter on the squeezed side.
    const dip = x => r - Math.sqrt(Math.max(0, r * r - x * x)), top0 = cy - r;   // x = distance from the wheel's middle
    // oblong: when the arch is tight, the header goes on two lines that fill it ("Week n" alone at
    // the top, then month, season and year), if that lets it start clearly higher
    const one = Math.max(headTop, top0 + dip(Math.abs(W / 2 - cx) + Math.min(W - 36, 340) / 2) + 6);
    const [sl, sr] = set.dir < 0 ? [1, st.s] : [st.s, 1];
    Object.assign(panelArc, { sl, sr });
    let two = Infinity, hx = W / 2;
    for (let x = 12 + HEAD_HW; x <= Math.max(W - 12 - HEAD_HW, 12 + HEAD_HW); x += 2) {
      const at = Math.max(headTop, ...[[2, 46], [29, 116], [58, 122], [80, HEAD_HW]].map(([y, w]) => top0 + dip(Math.min(r, Math.max((cx - x + w) / sl, (x + w - cx) / sr))) + 7 - y));
      if (at < two - .5 || (at < two + .5 && Math.abs(x - cx) < Math.abs(hx - cx))) { two = at; hx = x; }
    }
    panelArc.head = hx + HEAD_HW;
    oblong = one - two > 24 || st.s < 1;
    const ptop = oblong ? two : one;
    const padL = Math.max(18, cx - r + 12), padR = Math.max(18, W - cx - r + 12);
    p.style.setProperty('--hdx', (oblong ? hx - (padL + W - padR) / 2 : 0).toFixed(1) + 'px');
    key = `bowl ${Math.round(cy + r)} ${Math.round(r)} ${Math.round(cx)} ${Math.round(ptop)} ${st.s.toFixed(2)}${oblong ? ' o' : ''}`;
    css = { height: (cy + r) + 'px', maxHeight: 'none', clipPath: st.s < 1 ? `path('M${f1(cx)} ${f1(cy - r)}A${f1(r * sr)} ${f1(r)} 0 0 1 ${f1(cx)} ${f1(cy + r)}A${f1(r * sl)} ${f1(r)} 0 0 1 ${f1(cx)} ${f1(cy - r)}Z')` : `circle(${r.toFixed(1)}px at ${cx.toFixed(1)}px ${cy.toFixed(1)}px)`, padding: `${ptop.toFixed(0)}px ${padR.toFixed(0)}px 0 ${padL.toFixed(0)}px` };
  } else {
    key = 'card';
    css = { height: '', maxHeight: '', clipPath: '', padding: '' };
  }
  if (key !== panelShape) {
    Object.assign(p.style, css); p.classList.toggle('oblong', oblong); p.classList.toggle('split', !!panelSplit);
    panelShape = key; if (pBase !== null) paintPanel(); else panelFade();
  }
}
const draw = () => { if (!queued) { queued = true; requestAnimationFrame(render); } };

// ---------------------------------------------------------------- hub and top readout
const fmt = (dn, o) => new Date(dn * DAY).toLocaleDateString('en-GB', { timeZone: 'UTC', ...o });
function unitName(lv, dn) {
  const t = ymd(dn);
  if (lv === 'day') return fmt(dn, { weekday: 'long' });
  if (lv === 'week' || lv === 'fortnight') { const w = weekNo(dn); return `Week ${w.n}`; }
  if (lv === 'month' || lv === 'twomonths') return `${MONTHS[t.m]}`;
  if (lv === 'season') return seasonAt(turnOf(dn) + .5 / 365).s.name;
  return String(t.y);
}
function paintHub(cy) {
  const dn = selDn, key = level + dn + (cy > 70);
  const T = turnOf(dn); $('selday').setAttribute('d', sector(R.dayIn, R.dayOut, angT(T), angT(turnOf(dn + 1))));
  if (key === hubKey) return; hubKey = key;
  const t = ymd(dn);
  $('h1').textContent = WD[t.wd]; $('h2').textContent = t.d; $('h3').textContent = MONTHS[t.m]; $('h4').textContent = t.y;
  $('h5').textContent = holOf(dn) ? holOf(dn)[0] : '';   // only a holiday name, never month or season
  const top = $('top');
  top.textContent = `${fmt(dn, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })}${level !== 'day' && level !== 'year' ? '  ·  ' + unitName(level, dn) : ''}`;
  top.classList.toggle('show', cy < 70 && isWide());   // on the phone the panel shows the date itself
  paintPanel();
}

// ---------------------------------------------------------------- motion
// The lens shows while a finger, the trackpad, the arrow keys or a flick turns the wheel, and fades shortly after.
let scrolling = false, scrollTimer = null;
function scrolled() {
  scrolling = true; clearTimeout(scrollTimer);
  scrollTimer = setTimeout(() => { if (g && g.mode === 'time') return scrolled(); scrolling = false; draw(); }, 600);
}
function scrollEnd() { clearTimeout(scrollTimer); scrolling = false; }
// + sits at the wheel's top right as today and the gear sit at its bottom corners: at the same height
// above the wheel's middle as they are below it (wide screens: the top corner). Where that is off the screen it stops at the top edge;
// on the phone, when the panel's header is up there, just under the year. At Year zoom it is always there:
// beside the small wheel it would cover the day list and its bars.
function placeAdd(cy) {
  const b = $('add'); if (b.hidden) return;
  if (view.wide) { b.style.top = '18px'; return; }
  const low = $('today').offsetTop;
  let min = $('safetop').getBoundingClientRect().height + 6, beside = false;
  if (!panelSplit && !$('panel').classList.contains('oblong')) {
    const h = $('panel').querySelector('h2'), hb = h ? h.offsetTop + h.offsetHeight + 4 : 0;
    if (hb > min) min = hb;
    beside = !!panelCap || 2 * cy - low - b.offsetHeight < hb + 50;
  }
  if (panelSplit) for (const t of $('panel').querySelectorAll('.sub:not([hidden])')) min = Math.max(min, t.getBoundingClientRect().bottom + 6);   // below the header
  b.style.top = (panelCap ? min : Math.max(min, 2 * cy - low - b.offsetHeight)).toFixed(1) + 'px';
  if ($('panel').classList.contains('beside') !== beside) { $('panel').classList.toggle('beside', beside); hubKey = ''; }   // the sun and tide lines leave room for it
}
function animateTo(k, th, dx, s, y, ms = 380) {
  stop();
  const k0 = st.k, th0 = st.th, dx0 = st.dx, s0 = st.s, y0 = st.y, t0 = performance.now();
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) ms = 1;
  const step = now => {
    const p = Math.max(0, Math.min(1, (now - t0) / ms)), e = 1 - Math.pow(1 - p, 3);   // rAF time can be before t0
    st.k = k0 * Math.pow(k / k0, e); st.th = th0 + (th - th0) * e; st.dx = dx0 + (dx - dx0) * e; st.s = s0 + (s - s0) * e; st.y = y0 + (y - y0) * e;
    render();
    anim = p < 1 ? requestAnimationFrame(step) : null;
  };
  anim = requestAnimationFrame(step);
}
function stop() { if (anim) cancelAnimationFrame(anim); anim = null; }
function goTo(lv, dn, ms) {
  level = lv; selDn = dn; hubKey = '';
  let T = snapTurn(lv, dn), th = thOf(T);
  // long jumps: start one quarter turn away so the spin stays short
  if (Math.abs(th - st.th) > 400) { st.th = th + Math.sign(st.th - th) * 90; built = null; }
  animateTo(kOf(lv), th, dxOf(lv), sOf(lv), yOf(lv), ms);
}
const step = n => { scrolled(); goTo(level, selDn + n, 220); };
function zoomStep(n) { const i = Math.max(0, Math.min(LEVELS.length - 1, LEVELS.indexOf(level) + n)); if (LEVELS[i] !== level) goTo(LEVELS[i], selDn, 1); }

// ---------------------------------------------------------------- gestures
// Phone and Mac alike: one finger or the mouse drags the wheel round (any direction, following the
// pointer in circles; a flick coasts on, then it settles on a whole day). Two fingers pinch to zoom,
// one snapped level per step; on a Mac the trackpad pinch and the scroll wheel zoom (see below).
// One finger zooms too, as in Apple Maps: tap the wheel or the panel, touch again and slide, up = in, down = out.
let g = null;
const pts = new Map();                       // touch points down on the wheel or panel
const PINCH_STEP = Math.log(1.35);           // spread or squeeze by 35% = one zoom level
const SLIDE_STEP = 48;                       // double-tap and slide: this many px = one zoom level
const DOUBLE_MS = 300, DOUBLE_PX = 40;       // how soon and how near the second touch must follow the tap
let lastTap = null;                          // the last quick tap, while a second may follow
let tapTimer = null;                         // what that tap opens waits until no second touch has come
function zoomFrom(lv0, n) {                  // n levels in from where the gesture began
  const i = Math.max(0, Math.min(LEVELS.length - 1, lv0 - n));
  if (LEVELS[i] !== level) goTo(LEVELS[i], selDn, 1);
}
const pinchDist = () => { const [a, b] = [...pts.values()]; return Math.hypot(a.x - b.x, a.y - b.y) || 1; };
function onDown(e) {
  if (e.target.closest('button,select,input,label,a') && !e.target.closest('[data-dn]')) return;
  const touch = e.pointerType === 'touch';
  if (touch) {
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch (_) { /* ignore */ }
    const first = lastTap; lastTap = null; clearTimeout(tapTimer);
    if (pts.size === 2) {                    // second finger: stop spinning, start pinching
      scrollEnd();
      if (g && g.mode === 'time') { selDn = curDn(); goTo(level, selDn, 160); }
      g = { mode: 'pinch', d0: pinchDist(), n: 0, lv0: LEVELS.indexOf(level) };
      return;
    }
    if (pts.size > 2 || g) return;
    if (first && performance.now() - first.t < DOUBLE_MS && Math.hypot(e.clientX - first.x, e.clientY - first.y) < DOUBLE_PX) {
      stop();
      g = { id: e.pointerId, mode: 'slide', x0: e.clientX, y0: e.clientY, far: false, open: first.open, n: 0, lv0: LEVELS.indexOf(level) };
      return;
    }
  } else if (g) return;
  const moving = !!anim;                     // a touch that stops the turning wheel is not a first tap
  stop();
  if (!touch) e.currentTarget.setPointerCapture(e.pointerId);
  g = { id: e.pointerId, touch, x0: e.clientX, y0: e.clientY, t0: performance.now(), mode: 'tap', moving, src: e.currentTarget, target: e.target };
  const evEl = e.target.closest && e.target.closest('#panel [data-ev]');
  if (evEl) {                                  // hold an event to open it in the calendar app
    const G = g;
    G.lp = setTimeout(() => { if (g === G && G.mode === 'tap') { G.mode = 'long'; const ev = evById.get(evEl.dataset.ev); if (ev) { if (navigator.vibrate) navigator.vibrate(12); openInCalendar(ev); } } }, 550);
  }
}
const DAYS_PER_CIRCLE = { day: 14, week: 49, fortnight: 80, month: 120, twomonths: 180, season: 240, year: 365.25 };
function pivot() {
  const [cx, cy] = centre();
  return cy > 0 ? [cx, cy] : [view.W / 2, view.H * .45];
}
// the day list in the panel moves one row per day: scrolling it turns the wheel by that many days
const rowPx = () => Math.max(36, ($('panel').querySelector('.day.cur') || {}).offsetHeight || 48);
const turnDays = days => { st.th -= days * set.dir * 360 / 365.25; };
const fingerAng = (x, y, p) => Math.atan2(-(x - p[0]) / (onSq(x - p[0]) ? st.s : 1), y - p[1]) * 180 / Math.PI;
function onMove(e) {
  if (pts.has(e.pointerId)) pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (!g) return;
  if (g.mode === 'pinch') {
    if (pts.size < 2) return;
    const n = Math.trunc(Math.log(pinchDist() / g.d0) / PINCH_STEP);   // + = spread = zoom in
    if (n !== g.n) {
      g.n = n; zoomFrom(g.lv0, n);
    }
    return;
  }
  if (e.pointerId !== g.id) return;
  if (g.mode === 'slide') {
    if (Math.hypot(e.clientX - g.x0, e.clientY - g.y0) > 10) g.far = true;
    const n = Math.trunc((g.y0 - e.clientY) / SLIDE_STEP);   // + = up = zoom in, as in Apple Maps
    if (n !== g.n) { g.n = n; zoomFrom(g.lv0, n); }
    return;
  }
  const x = e.clientX, y = e.clientY, dx = x - g.x0, dy = y - g.y0;
  if (g.mode === 'tap' && Math.hypot(dx, dy) > 10) {
    g.mode = 'time';
    g.piv = pivot(); g.last = fingerAng(g.x0, g.y0, g.piv);
    g.list = g.src.id === 'panel'; g.ly = g.y0;      // on the panel the drag scrolls the day list, like any list
  }
  if (g.mode === 'time') {
    scrolled();
    if (g.list) { const d = y - g.ly; g.ly = y; turnDays(-d / rowPx()); }   // finger up = later days
    else {
      const a = fingerAng(x, y, g.piv), d = ndiff(a - g.last); g.last = a;
      st.th += d * DAYS_PER_CIRCLE[level] / 365.25;
    }
    const now = performance.now();
    (g.hist = g.hist || []).push([now, st.th]);
    while (g.hist.length > 2 && now - g.hist[0][0] > 100) g.hist.shift();
    const dn = curDn();
    if (dn !== selDn) { selDn = dn; hubKey = ''; }
    draw();
  }
}
function onUp(e) {
  pts.delete(e.pointerId);
  if (!g) return;
  if (g.mode === 'pinch' || g.mode === 'done') {   // after a pinch, wait for every finger to lift
    g = pts.size ? { mode: 'done' } : null;
    return;
  }
  if (e.pointerId !== g.id) return;
  const G = g; g = null;
  clearTimeout(G.lp);
  if (G.mode === 'long') return;
  if (G.mode === 'slide') return !G.far && e.type === 'pointerup' && G.open && G.open();   // a double tap without a slide is a tap
  if (G.mode === 'tap') {
    const ms = performance.now() - G.t0, x = e.clientX, y = e.clientY;
    const open = G.src.id === 'panel' && ms < 450 ? () => tap(x, y, G.src, G.target) : null;
    if (G.touch && !G.moving && e.type === 'pointerup' && ms < DOUBLE_MS) {
      lastTap = { t: performance.now(), x, y, open };
      if (open) tapTimer = setTimeout(() => { lastTap = null; open(); }, DOUBLE_MS);
    } else if (open && e.type === 'pointerup') open();
    return;
  }
  if (G.mode === 'time') fling(G.hist || []);
}
// Momentum: after a quick flick the wheel keeps turning and slows down like a real dial,
// the date following along, then settles on a whole day. Touching the wheel again stops it.
function fling(hist) {
  const last = hist[hist.length - 1], first = hist[0];
  const dt = last && first ? last[0] - first[0] : 0;
  let v = dt > 8 && performance.now() - last[0] < 60 ? (last[1] - first[1]) / dt : 0;   // degrees per ms
  const vmax = 3; v = Math.max(-vmax, Math.min(vmax, v));
  if (Math.abs(v) < .03 || matchMedia('(prefers-reduced-motion: reduce)').matches) return goTo(level, selDn, 160);
  stop();
  let t0 = performance.now();
  const stepF = now => {
    const ms = Math.min(40, now - t0); t0 = now;
    scrolled();
    st.th += v * ms; v *= Math.exp(-ms / 350);
    const dn = curDn();
    if (dn !== selDn) { selDn = dn; hubKey = ''; }
    render();
    if (Math.abs(v) > .012) anim = requestAnimationFrame(stepF);
    else { anim = null; goTo(level, selDn, 220); }
  };
  anim = requestAnimationFrame(stepF);
}
for (const el of [S, $('panel')]) {
  el.addEventListener('pointerdown', onDown);
  el.addEventListener('pointermove', onMove);
  el.addEventListener('pointerup', onUp);
  el.addEventListener('pointercancel', onUp);
}
// Safari would show its text magnifier on a double-tap that stays down
for (const el of [S, $('panel')]) el.addEventListener('touchstart', e => { if (g && g.mode === 'slide' && e.cancelable) e.preventDefault(); }, { passive: false });
document.addEventListener('gesturestart', e => e.preventDefault());
document.addEventListener('touchmove', e => { if (!e.target.closest('#settings,#evsheet .card,#addsheet .card,#confirm .card')) e.preventDefault(); }, { passive: false });

// taps on the wheel do nothing by themselves; in the detail panel a date opens that day
function tap(x, y, src, target) {
  const ev = target.closest('[data-ev]');
  if (ev && evById.has(ev.dataset.ev)) return showEvent(evById.get(ev.dataset.ev));
  const t = target.closest('[data-dn]');
  if (t) goTo(LEVELS.includes(t.dataset.lv) ? t.dataset.lv : LEVELS[0], +t.dataset.dn);
}

// trackpad / mouse wheel: sideways scroll turns the wheel (the trackpad's own momentum carries it,
// then it settles on a whole day); pinch, or scrolling up and down, zooms one snapped level at a time
let zAcc = 0, zLock = 0, settle = null;
S.addEventListener('wheel', e => {
  e.preventDefault();
  const sideways = !e.ctrlKey && (Math.abs(e.deltaX) > Math.abs(e.deltaY) || e.shiftKey);
  if (sideways) {
    stop(); scrolled();
    const days = (e.deltaX || e.deltaY) / 30 * Math.sqrt(DAYS_PER_CIRCLE[level] / DAYS_PER_CIRCLE.day);   // 30 px a day at Day zoom, faster when zoomed out
    st.th -= days * set.dir * 360 / 365.25;
    const dn = curDn();
    if (dn !== selDn) { selDn = dn; hubKey = ''; }
    draw();
    clearTimeout(settle); settle = setTimeout(() => goTo(level, selDn, 180), 140);
  } else {
    if (performance.now() < zLock) return;
    zAcc += e.deltaY * (e.ctrlKey ? 2.5 : 1);           // a pinch sends small steps
    if (Math.abs(zAcc) >= 60) { zoomStep(zAcc > 0 ? 1 : -1); zAcc = 0; zLock = performance.now() + 380; }
  }
}, { passive: false });
// over the panel, scrolling up and down scrolls the day list (later days come up from below), like any
// list; sideways scroll and pinch still go to the wheel
$('panel').addEventListener('wheel', e => {
  if (e.ctrlKey || Math.abs(e.deltaX) > Math.abs(e.deltaY) || e.shiftKey) { e.preventDefault(); return S.dispatchEvent(new WheelEvent('wheel', e)); }
  e.preventDefault(); stop(); scrolled();
  turnDays(e.deltaY * (e.deltaMode === 1 ? 16 : 1) / rowPx());
  const dn = curDn();
  if (dn !== selDn) { selDn = dn; hubKey = ''; }
  draw();
  clearTimeout(settle); settle = setTimeout(() => goTo(level, selDn, 180), 140);
}, { passive: false });

addEventListener('keydown', e => {
  if (!$('confirm').classList.contains('hidden')) { if (e.key === 'Escape') closeConfirm(); return; }
  if (e.target.closest('select,input,textarea') || !$('addsheet').classList.contains('hidden')) return;
  if (curEv) {                                // the details popup is up: the arrows roll through events
    if (e.key === 'ArrowDown' || e.key === 'ArrowRight') { e.preventDefault(); rollEvent(1); }
    if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') { e.preventDefault(); rollEvent(-1); }
    if (e.key === 'Escape') closeEvent();
    return;
  }
  if (e.key === 'Escape') { closeSettings(); showHelp(false); }
  if (e.key === 'ArrowRight') step(1);
  if (e.key === 'ArrowLeft') step(-1);
  if (e.key === 'ArrowUp') zoomStep(1);
  if (e.key === 'ArrowDown') zoomStep(-1);
  if (e.key === 't') goTo(level, todayDn(), 600);
});

// ---------------------------------------------------------------- date and time dials
// A date or time input in a form becomes a button that opens two scrolling dials under its row: month and
// day, or hour and minute (in quarter hours). Double-tap a time to type it. The input stays, unseen, as the value: read and set it as usual. A turn of a
// dial fires its input and change events; after setting a value from code, call the returned function.
const DIAL_H = 36;
function dial(name, onPick) {
  const el = document.createElement('div');
  el.className = 'dial'; el.tabIndex = 0;
  el.setAttribute('role', 'spinbutton'); el.setAttribute('aria-label', name);
  let items = [], n = 0, loop = false, mid = 0, at = -1, aim = null, rest = null;
  const mark = i => {
    if (i === at) return false;
    if (el.children[at]) el.children[at].classList.remove('on');
    at = i; el.children[i].classList.add('on');
    el.setAttribute('aria-valuenow', items[i % n].v); el.setAttribute('aria-valuetext', items[i % n].t);
    return true;
  };
  const clamp = i => Math.max(0, Math.min(el.children.length - 1, i));
  const go = (i, smooth) => {
    i = clamp(i); mark(i);
    aim = Math.abs(el.scrollTop - i * DIAL_H) < 1 ? null : i;
    el.scrollTo({ top: i * DIAL_H, behavior: smooth && !matchMedia('(prefers-reduced-motion: reduce)').matches ? 'smooth' : 'instant' });
  };
  // an endless dial is many copies of its numbers; once it rests it hops back to the middle copy
  const settle = () => { aim = null; if (loop && Math.floor(at / n) !== mid) go(mid * n + at % n); };
  el.addEventListener('scroll', () => {
    clearTimeout(rest); rest = setTimeout(settle, 160);
    const i = clamp(Math.round(el.scrollTop / DIAL_H));
    if (aim !== null) { if (i === aim) aim = null; return; }        // turning by itself to a chosen value
    if (mark(i)) onPick(items[i % n].v);
  }, { passive: true });
  for (const t of ['pointerdown', 'wheel', 'touchstart']) el.addEventListener(t, () => { aim = null; }, { passive: true });
  const pick = i => { i = clamp(i); if (i !== at) { go(i, true); onPick(items[i % n].v); } };
  el.addEventListener('click', e => { const i = [...el.children].indexOf(e.target.closest('span')); if (i >= 0) pick(i); });
  el.addEventListener('keydown', e => {
    const d = { ArrowDown: 1, ArrowUp: -1, PageDown: 5, PageUp: -5 }[e.key];
    if (d) { e.preventDefault(); pick(at + d); }
  });
  return {
    el,
    fill(list, endless) {
      items = list; n = list.length; loop = !!endless; at = -1;
      mid = loop ? Math.max(3, Math.ceil(84 / n)) : 0;
      el.innerHTML = Array(2 * mid + 1).fill(list.map(x => `<span>${esc(x.t)}</span>`).join('')).join('');
    },
    has: v => items.some(x => x.v === v),
    show(v, smooth) { const i = items.findIndex(x => x.v === v); if (i >= 0) go(mid * n + i, smooth); },
  };
}
const two = v => String(v).padStart(2, '0');
// a typed time: 13:05, 13.05, 1305, 930, 9, 1:30 pm; null if it isn't one
function readTime(t) {
  const m = /^(\d{1,2})(?:[:.,h ]?(\d{2}))?\s*([ap])?\.?m?\.?$/i.exec(t.trim());
  if (!m) return null;
  let h = +m[1]; const mi = +(m[2] || 0);
  if (m[3]) { if (h < 1 || h > 12) return null; h = h % 12 + (/p/i.test(m[3]) ? 12 : 0); }
  return h < 24 && mi < 60 ? `${two(h)}:${two(mi)}` : null;
}
function attachDials(form) {
  let open = null;                                   // {inp, btn, box}
  const inputs = [...form.querySelectorAll('.dt input[type=date],.dt input[type=time]')], btns = new Map();
  const text = inp => {
    if (!inp.value) return inp.type === 'date' ? 'Date' : 'Time';
    if (inp.type === 'time') return inp.value.slice(0, 5);
    const dn = Math.round(Date.parse(inp.value) / DAY);
    return fmt(dn, { weekday: 'short', day: 'numeric', month: 'short', ...(ymd(dn).y !== ymd(todayDn()).y ? { year: 'numeric' } : {}) }).replace(',', '');
  };
  const close = () => { if (!open) return; open.box.remove(); open.btn.setAttribute('aria-expanded', false); open = null; };
  const paint = () => {
    for (const [inp, b] of btns) { const t = text(inp); b.textContent = t; b.setAttribute('aria-label', `${inp.getAttribute('aria-label')}, ${t}`); }
    if (open && open.inp.hidden) close();
  };
  const put = (inp, v) => {
    if (inp.value === v) return;
    inp.value = v;
    for (const t of ['input', 'change']) inp.dispatchEvent(new Event(t, { bubbles: true }));
  };
  function show(inp, btn) {
    close();
    if (document.activeElement && document.activeElement.matches('input,textarea')) document.activeElement.blur();   // put the keyboard away
    const box = document.createElement('div'), pair = document.createElement('div'), acts = document.createElement('div');
    box.className = 'dials'; pair.className = 'pair ' + inp.type; acts.className = 'dacts';
    acts.innerHTML = `<button type="button">${inp.type === 'date' ? 'Today' : 'Now'}</button><button type="button">Done</button>`;
    let set2;                                        // turns both dials to the input's value
    if (inp.type === 'date') {
      let mk, d;                                     // month as year * 12 + month; day
      const days = () => { const y = Math.floor(mk / 12), m = mk % 12, f = dnOf(y, m, 1), c = dnOf(y, m + 1, 1) - f;
        dayD.fill(Array.from({ length: c }, (_, i) => ({ v: i + 1, t: `${WD[ymd(f + i).wd].slice(0, 3)} ${i + 1}` }))); return c; };
      const save = () => put(inp, isoDay(dnOf(Math.floor(mk / 12), mk % 12, Math.min(d, dnOf(Math.floor(mk / 12), mk % 12 + 1, 1) - dnOf(Math.floor(mk / 12), mk % 12, 1)))));
      const dayD = dial('Day', v => { d = v; save(); });
      // a shorter month shows its last day, but going on to a longer one brings the chosen day back
      const monD = dial('Month', v => { mk = v; dayD.show(Math.min(d, days())); save(); });
      set2 = smooth => {
        const t = ymd(inp.value ? Math.round(Date.parse(inp.value) / DAY) : todayDn()), old = mk;
        mk = t.y * 12 + t.m; d = t.d;
        if (!monD.has(mk)) { monD.fill(Array.from({ length: 241 }, (_, i) => { const k = mk - 120 + i; return { v: k, t: `${MONTHS[k % 12]} ${Math.floor(k / 12)}` }; })); smooth = false; }
        monD.show(mk, smooth);
        if (mk !== old) { days(); smooth = false; }
        dayD.show(d, smooth);
      };
      pair.append(monD.el, dayD.el);
    } else {
      let h, m;
      const save = () => put(inp, `${two(h)}:${two(m)}`), list = a => a.map(v => ({ v, t: two(v) }));
      const hD = dial('Hour', v => { h = v; save(); }), mD = dial('Minute', v => { m = v; save(); });
      hD.fill(list([...Array(24).keys()]), true);
      // quarter hours, plus the minute the time already has: opening the dials never changes a 13:05
      set2 = smooth => {
        [h, m] = (inp.value || '09:00').split(':').map(Number);
        if (!mD.has(m)) { mD.fill(list([...new Set([0, 15, 30, 45, m])].sort((a, b) => a - b)), true); smooth = false; }
        hD.show(h, smooth); mD.show(m, smooth);
      };
      pair.append(hD.el, mD.el);
    }
    acts.firstChild.onclick = () => {
      const now = localParts(Date.now(), evTz()), q = Math.min(95, Math.round((now.hour * 60 + now.minute) / 15));   // the nearest quarter hour, still today
      put(inp, inp.type === 'date' ? isoDay(dnOf(now.year, now.month - 1, now.day)) : `${two(Math.floor(q / 4))}:${two(q % 4 * 15)}`);
      set2(true);
    };
    acts.lastChild.onclick = () => { close(); btn.focus(); };
    box.append(pair, acts); inp.closest('.row').after(box);
    set2(false);
    open = { inp, btn, box }; btn.setAttribute('aria-expanded', true);
    box.scrollIntoView({ block: 'nearest' });
  }
  // the field itself becomes a text box; leaving it or Enter takes the time, Escape keeps the old one
  function type(inp, btn) {
    close();
    const el = document.createElement('input');
    el.type = 'text'; el.inputMode = 'numeric'; el.enterKeyHint = 'done'; el.autocomplete = 'off'; el.maxLength = 8;
    el.className = 'dtype'; el.value = text(inp); el.setAttribute('aria-label', inp.getAttribute('aria-label'));
    let done = false;
    const end = keep => {
      if (done) return; done = true;
      const v = keep && readTime(el.value);
      el.remove(); btn.hidden = false;
      if (v) put(inp, v);
    };
    el.addEventListener('input', () => el.classList.remove('bad'));
    el.addEventListener('blur', () => end(true));
    el.addEventListener('keydown', e => {
      if (e.key === 'Enter') { e.preventDefault(); if (readTime(el.value)) { end(true); btn.focus(); } else el.classList.add('bad'); }
      if (e.key === 'Escape') { e.stopPropagation(); end(false); btn.focus(); }
    });
    btn.hidden = true; btn.after(el); el.focus(); el.setSelectionRange(0, el.value.length);
  }
  // The second tap is caught wherever it lands: the first one may have closed other dials and moved the row.
  let last = null;                                   // {inp, btn, t, x, y}: the latest tap on a time
  form.addEventListener('click', e => {
    const l = last; last = null;
    if (l && e.detail && e.timeStamp - l.t < 400 && Math.hypot(e.clientX - l.x, e.clientY - l.y) < 30) {
      e.preventDefault(); e.stopPropagation(); return type(l.inp, l.btn);
    }
    for (const [inp, btn] of btns) if (inp.type === 'time' && e.target === btn) last = { inp, btn, t: e.timeStamp, x: e.clientX, y: e.clientY };
  }, true);
  for (const inp of inputs) {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'dfield'; b.setAttribute('aria-expanded', false);
    b.onclick = () => open && open.inp === inp ? close() : show(inp, b);
    inp.after(b); btns.set(inp, b);
  }
  form.addEventListener('change', paint);            // the form may move the end along with the start
  form.addEventListener('keydown', e => { if (e.key !== 'Escape') e.stopPropagation(); });   // arrows and T don't turn the wheel behind
  paint();
  return paint;
}

// ---------------------------------------------------------------- buttons
$('today').addEventListener('click', () => goTo(level, todayDn(), 600));
$('gear').addEventListener('click', openSettings);
// Help card (wide screens): opens by itself the first time, closes with its ×, reopens with ⓘ.
function showHelp(on) {
  $('hint').classList.toggle('hidden', !on);
  $('info').setAttribute('aria-expanded', on);
  if (!on) try { localStorage.setItem('wheel.helpSeen', '1'); } catch (e) { /* ignore */ }
}
$('info').addEventListener('click', () => showHelp($('hint').classList.contains('hidden')));
$('hint').querySelector('.x').addEventListener('click', () => showHelp(false));
try { if (!localStorage.getItem('wheel.helpSeen')) showHelp(true); } catch (e) { showHelp(true); }

// ---------------------------------------------------------------- event details
// Tap an event in the panel for everything about it; hold it to open it in your calendar app.
const evIds = new WeakMap(), evById = new Map();
let evSeq = 0;
function evKey(e) { let k = evIds.get(e); if (!k) { k = 'e' + (++evSeq); evIds.set(e, k); evById.set(k, e); } return k; }
const connOf = e => account && account.connections.find(c => String(e.cal).startsWith(c.id + ':'));
function whenText(e) {
  const d = ms => new Date(ms).toLocaleDateString('en-GB', { timeZone: evTz(), weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  if (e.allDay) {
    const a = Math.round(e.s / DAY), b = Math.round(e.en / DAY) - 1;
    return a >= b ? `${fmt(a, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })} · all day` : `${fmt(a, { weekday: 'long', day: 'numeric', month: 'long' })} – ${fmt(b, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}`;
  }
  const same = d(e.s) === d(e.en - 1);
  return (same ? `${d(e.s)} · ${evTime(e.s)}–${evTime(e.en)}` : `${d(e.s)} ${evTime(e.s)} – ${d(e.en)} ${evTime(e.en)}`) + (awayOn(e.d0) ? ` (${zoneOn(e.d0)} time)` : '');
}
// Web links open in the browser. On the iPhone and iPad a wheel started from the Home Screen would show
// them in a browser sheet of its own; a page can't ask for the default browser there, only for Safari
// (x-safari-https, iOS 17 and later). Everywhere else a new tab does it. Map links are left to Apple Maps.
const homeApp = (navigator.standalone === true || matchMedia('(display-mode: standalone)').matches)
  && (/iPhone|iPad/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1))
  && +(navigator.userAgent.match(/(?:Version\/| OS )(\d+)/) || [])[1] >= 17;
function openWeb(url) { if (homeApp) location.href = 'x-safari-' + url; else window.open(url, '_blank', 'noopener'); }
if (homeApp) document.addEventListener('click', e => {
  const a = e.target.closest && e.target.closest('a[href^="http"]');
  if (!a || e.defaultPrevented || a.hostname === 'maps.apple.com') return;
  e.preventDefault(); openWeb(a.href);
});
// Repeat rule in words
function repeatText(rule) {
  const x = Object.fromEntries(rule.split(';').map(v => v.split('='))), n = +x.INTERVAL || 1;
  const unit = { DAILY: 'day', WEEKLY: 'week', MONTHLY: 'month', YEARLY: 'year' }[x.FREQ];
  if (!unit) return 'Yes';
  const D = { MO: 0, TU: 1, WE: 2, TH: 3, FR: 4, SA: 5, SU: 6 }, ord = { 1: 'first ', 2: 'second ', 3: 'third ', 4: 'fourth ', 5: 'fifth ', '-1': 'last ' };
  const days = (x.BYDAY || '').split(',').map(v => v.match(/^([+-]?\d+)?(\w\w)$/)).filter(m => m && m[2] in D).map(m => (m[1] ? ord[+m[1]] || '' : '') + WD[D[m[2]]]);
  const u = x.UNTIL && x.UNTIL.match(/^(\d{4})(\d\d)(\d\d)/);
  return `Every ${n > 1 ? n + ' ' + unit + 's' : unit}${days.length ? ' on ' + (days.length > 1 ? days.slice(0, -1).join(', ') + ' and ' : '') + days[days.length - 1] : ''}`
    + (u ? `, until ${fmt(dnOf(+u[1], u[2] - 1, +u[3]), { day: 'numeric', month: 'long', year: 'numeric' })}` : x.COUNT ? `, ${x.COUNT} times` : '');
}
function alertText(a, e) {
  if (typeof a === 'string') return `${new Date(a).toLocaleDateString('en-GB', { timeZone: evTz(), day: 'numeric', month: 'long' })} at ${evTime(Date.parse(a))}`;
  if (e.allDay && a % 1440) {                 // counted from midnight: say the clock time instead
    const d = Math.ceil(a / 1440), t = d * 1440 - a, at = `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
    return at + (d === 0 ? ' on the day' : d === 1 ? ' the day before' : d > 0 ? (d % 7 ? ` ${d} days before` : d === 7 ? ' a week before' : ` ${d / 7} weeks before`) : ` ${-d} days after`);
  }
  if (!a) return 'At the start';
  const m = Math.abs(a), [n, u] = m % 10080 === 0 ? [m / 10080, 'week'] : m % 1440 === 0 ? [m / 1440, 'day'] : m % 60 === 0 ? [m / 60, 'hour'] : [m, 'minute'];
  return `${n} ${u}${n > 1 ? 's' : ''} ${a > 0 ? 'before' : 'after'}`;
}
const REPLY = { ACCEPTED: 'accepted', DECLINED: 'declined', TENTATIVE: 'maybe', 'NEEDS-ACTION': 'no answer yet' };
const webLinks = t => esc(t).replace(/https?:\/\/(?:(?!&lt;|&gt;|&quot;|&#39;)[^\s])+/g, u => { const [, a, z] = u.match(/^(.*?)([.,;:!?)\]]*)$/); return `<a href="${a}" target="_blank" rel="noopener">${a}</a>${z}`; });
const sourceName = c => c.source === 'google' ? 'Google' : c.type === 'caldav' ? 'iCloud' : 'iCal link';
// why this event can't be changed here, or '' if it can
function lockedWhy(e) {
  const cal = calendars.find(c => c.id === e.cal), conn = connOf(e);
  if (embed || !conn || !cal) return 'Events can be changed on the wheel\'s own page.';
  if (conn.type !== 'caldav') return `This calendar comes from ${conn.source === 'google' ? 'a Google link' : 'an iCal link'}, which can only be read.`;
  if (cal.readOnly) return `"${cal.name}" is read-only in iCloud.`;
  return e.key ? '' : 'Refresh your calendars to change this event.';
}
// other calendars holding the same event: they show it once this one is deleted or no longer matches
const copiesOf = e => [...new Set(allEvents.filter(x => dups.has(x) && x.cal !== e.cal && x.allDay === e.allDay && x.s === e.s && (x.uid === e.uid || (x.title || '').trim().toLowerCase() === (e.title || '').trim().toLowerCase())).map(x => (calendars.find(c => c.id === x.cal) || {}).name))].filter(Boolean);

// small calendar-app button at the top left of the event dialogs, showing the event's day
const canOpen = e => !embed || (connOf(e) || {}).source === 'google';
const calButton = e => canOpen(e) ? `<button type="button" class="calapp" aria-label="Open in calendar" title="Open in calendar"><span aria-hidden="true"><i>${fmt(e.d0, { month: 'short' })}</i><b>${ymd(e.d0).d}</b></span></button>` : '';
let curEv = null, evHtml = '';                // the event in the popup
const evSame = e => [e.cal, e.key, e.uid, e.rid || (e.uid && e.key ? '' : e.start)].join('|');
function eventHtml(e) {
  const cal = calendars.find(c => c.id === e.cal), conn = connOf(e), why = lockedWhy(e);
  const url = e.url && /^https?:\/\//i.test(e.url) ? e.url : null;
  const row = (t, d) => d ? `<dt>${t}</dt><dd>${d}</dd>` : '';
  const person = p => esc(p.name) + (REPLY[p.status] ? ` <small>(${REPLY[p.status]})</small>` : '');
  const people = e.people || [], alerts = e.alerts || [];
  return `<div class="hd">${calButton(e)}<h2>${sw(e)}${esc(e.title || '(no title)')}</h2><button class="x" aria-label="Close"><svg viewBox="0 0 24 24"><path d="M7 7l10 10M17 7L7 17"/></svg></button></div><p class="when">${esc(whenText(e))}</p>
    <dl>${row('Calendar', cal && esc(cal.name) + (conn ? ` <small>(${sourceName(conn)})</small>` : ''))}
    ${row('Same trip', (trips.get(e) || []).filter(x => x !== e).map(x => `<button type="button" class="other" data-other="${evKey(x)}">${sw(x)}${esc(x.title || '(no title)')}</button>`).join(''))}
    ${row('Repeats', e.repeat && esc(repeatText(e.repeat)) + (e.moved ? ' <small>(this one was changed)</small>' : ''))}
    ${row('Where', e.location && `<a href="https://maps.apple.com/?q=${encodeURIComponent(e.location)}" target="_blank" rel="noopener">${esc(e.location)}</a>`)}
    ${row('Link', url && `<a href="${esc(url)}" target="_blank" rel="noopener">${esc(url)}</a>`)}
    ${row(alerts.length > 1 ? 'Alerts' : 'Alert', alerts.map(a => esc(alertText(a, e))).join('<br>'))}
    ${row('Organizer', e.organizer && esc(e.organizer.name))}
    ${row('Invited', people.map(person).join('<br>'))}
    ${row('Status', e.status && e.status !== 'CONFIRMED' && esc(e.status[0] + e.status.slice(1).toLowerCase()))}
    ${row('Notes', e.description && `<span class="desc">${webLinks(e.description)}</span>`)}</dl>
    ${why ? `<p class="why">${esc(why)}</p>` : ''}
    ${why ? '' : '<div class="acts"><button class="edit go">Edit</button></div>'}`;
}
function paintEvent(e) {
  const card = $('evsheet').querySelector('.card'), html = eventHtml(e);
  curEv = e;
  if (html === evHtml) return;
  evHtml = html; card.innerHTML = html;
  card.querySelector('.x').onclick = closeEvent;
  const on = (q, fn) => { const b = card.querySelector(q); if (b) b.onclick = fn; };
  on('.calapp', () => openInCalendar(curEv));
  on('.edit', () => openEdit(curEv));
  for (const b of card.querySelectorAll('[data-other]')) b.onclick = () => { const x = evById.get(b.dataset.other); if (x) { paintEvent(x); card.scrollTop = 0; } };
}
function showEvent(e) {
  evHtml = ''; paintEvent(e);
  $('evsheet').querySelector('.card').scrollTop = 0;
  $('evsheet').setAttribute('aria-label', 'Event details');
  $('evsheet').classList.remove('hidden'); shownAt = performance.now();
  pull(0);
}
function closeEvent() { curEv = null; $('evsheet').classList.add('hidden'); }
// after a sync or a new year of events, keep the popup on the same event; close it if the event is gone
function refreshEvent() {
  if (!curEv) return;
  const k = evSame(curEv), e = allEvents.find(x => evSame(x) === k);
  if (e) paintEvent(e); else if ($('addsheet').classList.contains('hidden')) closeEvent();
}
// the tap that opened the popup also ends in a click, which would land on whatever the popup put there
let shownAt = 0;
$('evsheet').addEventListener('click', e => { if (performance.now() - shownAt < 350) { e.preventDefault(); e.stopPropagation(); } }, true);
$('evsheet').addEventListener('click', e => { if (!e.target.closest('.card')) closeEvent(); });

// ---- rolling to the previous or next event, like a rocker switch: the card gives a little and springs
// back, and only a longer pull tips it over. Scrolling on (finger up) = the next event.
const ROLL_PX = 90, ROLL_WHEEL = 170;          // finger travel, or trackpad / wheel scroll, that tips it over
let rolling = false;
function neighbour(e, n) {
  const from = oldestDn(), order = (a, b) => a.d0 - b.d0 || b.allDay - a.allDay || a.s - b.s || (a.title || '').localeCompare(b.title || '') || evSame(a).localeCompare(evSame(b));
  let best = null;
  for (const x of allEvents) {
    if (x === e || !shown(x) || x.d0 < from || order(x, e) * n <= 0) continue;
    if (!best || order(x, best) * n < 0) best = x;
  }
  return best;
}
// p: how far it is pulled, -1..1 = tips over; negative = towards the next event
let peekN = 0, peekEv = null;
function pull(p, ms = 0) {
  const box = $('evsheet'), card = box.querySelector('.card'), n = p < 0 ? 1 : p > 0 ? -1 : 0;
  if (n && (n !== peekN || !peekEv || peekEv.from !== curEv)) {
    const x = neighbour(curEv, n), el = box.querySelector(n > 0 ? '.peek.down' : '.peek.up');
    peekEv = { from: curEv, to: x };
    el.innerHTML = x ? `<b>${esc(x.title || '(no title)')}</b> ${esc(fmt(x.d0, { weekday: 'short', day: 'numeric', month: 'short' }))}` : `No ${n > 0 ? 'later' : 'earlier'} events`;
  }
  peekN = n;
  const end = n && !peekEv.to, q = Math.abs(p), dy = Math.sign(p) * 58 * (1 - Math.exp(-q * (end ? .5 : 1.1)));
  card.style.transition = ms ? `transform ${ms}ms cubic-bezier(.3,1.5,.6,1)` : 'none';
  card.style.transform = p ? `translateY(${dy.toFixed(1)}px)` : '';
  for (const [q2, m] of [['.peek.up', -1], ['.peek.down', 1]]) {
    const el = box.querySelector(q2);
    el.style.opacity = m === n ? Math.min(1, q * 1.4) : 0;
    el.classList.toggle('ready', m === n && !end && q >= 1);
  }
  return !!n && !end && q >= 1;
}
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
function rollEvent(n) {
  if (rolling || !curEv) return;
  const x = neighbour(curEv, n), card = $('evsheet').querySelector('.card');
  if (!x) { pull(-n * .8, 90); setTimeout(() => { if (!rolling) pull(0, 220); }, 100); return; }
  rolling = true;
  if (navigator.vibrate) navigator.vibrate(8);
  const slide = (y, o, ms, ease) => { card.style.transition = ms ? `transform ${ms}ms ${ease},opacity ${ms}ms` : 'none'; card.style.transform = y ? `translateY(${y}px)` : ''; card.style.opacity = o; };
  for (const el of $('evsheet').querySelectorAll('.peek')) { el.style.opacity = 0; el.classList.remove('ready'); }
  peekN = 0;
  const arrive = () => {
    if (!curEv) { slide(0, '', 0); rolling = false; return; }     // closed on the way
    paintEvent(x); card.scrollTop = 0;
    slide(calm() ? 0 : n * 130, calm() ? '' : 0, 0);
    card.offsetHeight;                          // start the way in from there
    slide(0, '', calm() ? 0 : 230, 'cubic-bezier(.2,1.25,.5,1)');
    goTo(level, x.d0, 320);                     // the wheel turns along to that day
    setTimeout(() => { rolling = false; }, calm() ? 0 : 200);
  };
  if (calm()) return arrive();
  slide(-n * 150, 0, 120, 'ease-in');
  setTimeout(arrive, 120);
}
(() => {
  const card = $('evsheet').querySelector('.card');
  // a long event scrolls by itself first; the rocker takes over from its top or bottom edge
  const canScroll = down => down ? card.scrollTop + card.clientHeight < card.scrollHeight - 1 : card.scrollTop > 0;
  let t = null;
  card.addEventListener('touchstart', e => { t = e.touches.length === 1 && !rolling ? { x: e.touches[0].clientX, y: e.touches[0].clientY, mode: '' } : null; if (!t && !rolling) pull(0, 220); }, { passive: true });
  card.addEventListener('touchmove', e => {
    if (!t) { if (e.cancelable) e.preventDefault(); return; }
    const dy = e.touches[0].clientY - t.y, dx = e.touches[0].clientX - t.x;
    if (!t.mode) {
      if (Math.hypot(dx, dy) < 6) return;
      t.mode = Math.abs(dy) >= Math.abs(dx) && !canScroll(dy < 0) && e.cancelable ? 'rock' : 'scroll';
    }
    if (t.mode === 'rock') { e.preventDefault(); t.over = pull(dy / ROLL_PX); }
  }, { passive: false });
  const lift = ok => { const G = t; t = null; if (!G || G.mode !== 'rock' || !curEv) return; if (ok && G.over) rollEvent(peekN); else pull(0, 260); };
  card.addEventListener('touchend', () => lift(true));
  card.addEventListener('touchcancel', () => lift(false));
  // trackpad and mouse wheel: no lift to wait for, so it tips over as soon as it is pulled far enough;
  // then it waits for the scroll to run out (or a clear new push) before it can move again
  let acc = 0, idle = null, spent = false, last = 0, since = 0, own = false, seen = 0;
  $('evsheet').addEventListener('wheel', e => {
    if (e.ctrlKey) return e.preventDefault();
    const d = e.deltaY * (e.deltaMode === 1 ? 16 : 1);
    // a pause starts a new scroll; judged by when the events happened, as a busy page handles them late
    // (right after a roll the page is busiest, so a gap there means nothing)
    if (e.timeStamp - seen > 320 && !(spent && e.timeStamp - since < 600)) { acc = 0; spent = own = false; last = 0; }
    seen = e.timeStamp;
    clearTimeout(idle);
    idle = setTimeout(() => { if (curEv && !rolling) pull(0, 260); }, 220);
    if (spent) {
      const push = e.timeStamp - since > 450 && Math.abs(d) > last * 1.6 + 12;
      last = Math.abs(d);
      e.preventDefault();
      if (!push || rolling) return;
      spent = false; acc = 0;
    }
    if (!acc && canScroll(d > 0)) { own = true; return; }        // the card's own scrolling
    e.preventDefault();
    if (own || rolling || !curEv) return;                        // reached the edge in this same scroll: stop there
    acc += d;
    if (pull(-acc / ROLL_WHEEL)) { const n = peekN; spent = true; since = e.timeStamp; last = Math.abs(d); acc = 0; rollEvent(n); }
  }, { passive: false });
})();

// ---- a small question on top of everything; each choice: { text, danger, go } or a plain Cancel
function askFirst(title, text, choices) {
  const box = $('confirm'), back = document.activeElement;
  box.innerHTML = `<div class="card" role="alertdialog" aria-modal="true" aria-labelledby="c-t" aria-describedby="c-d"><h2 id="c-t">${esc(title)}</h2><div id="c-d">${text.filter(Boolean).map(t => `<p>${esc(t)}</p>`).join('')}</div><p class="err" role="alert"></p>
    <div class="acts${choices.length > 1 ? '' : ' two'}">${choices.length > 1 ? '' : '<button class="x">Cancel</button>'}${choices.map((c, i) => `<button data-i="${i}" class="${c.danger ? 'danger' : 'go'}">${esc(c.text)}</button>`).join('')}${choices.length > 1 ? '<button class="x">Cancel</button>' : ''}</div></div>`;
  box.classList.remove('hidden');
  const all = [...box.querySelectorAll('button')], err = box.querySelector('.err');
  let busy = false;
  askClose = () => { if (busy) return; box.classList.add('hidden'); box.innerHTML = ''; if (back && back.isConnected) back.focus(); };
  box.querySelector('.x').onclick = closeConfirm;
  for (const b of box.querySelectorAll('[data-i]')) b.onclick = async () => {
    const was = b.textContent;
    busy = true; err.textContent = ''; b.textContent = choices[b.dataset.i].danger ? 'Deleting…' : 'Saving…'; for (const x of all) x.disabled = true;
    try { await choices[b.dataset.i].go(); busy = false; closeConfirm(); }
    catch (x) { busy = false; err.textContent = x.message; b.textContent = was; for (const y of all) y.disabled = false; }
  };
  box.onkeydown = e => {                      // Tab stays inside
    if (e.key !== 'Tab') return;
    const i = all.indexOf(document.activeElement);
    e.preventDefault(); all[(i + (e.shiftKey ? -1 : 1) + all.length) % all.length].focus();
  };
  box.querySelector('.x').focus();
}
let askClose = () => {};
function closeConfirm() { askClose(); }
$('confirm').addEventListener('click', e => { if (e.target.id === 'confirm') closeConfirm(); });

// Send a change or deletion to iCloud, then show the result at once; the next sync brings the same.
async function changeEvent(method, e, body) {
  const conn = connOf(e), cal = e.cal.slice(conn.id.length + 1);
  let r;
  try { r = await api('/events', { method, body: JSON.stringify({ connection: conn.id, calendar: cal, key: e.key, rid: e.rid, ...body }) }); }
  catch (_) { throw new Error('Couldn\'t reach the server. Check your connection, or sign in again in settings, then try again.'); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'HTTP ' + r.status);
  if (j.deleted || j.key !== e.key) await applyLocal(conn.id, cal, e.key, null);
  if (j.text) await applyLocal(conn.id, body.to || cal, j.key, parseCalendar(j.text));
  return j;
}
const othersNote = e => (e.people || []).length ? 'Other people are on this event. iCloud may tell them about this.' : '';
function copiesNote(e) { const c = copiesOf(e); return c.length ? `A copy in ${c.map(n => `"${n}"`).join(' and ')} stays, and will show on the wheel instead.` : ''; }
function askDelete(e) {
  const go = scope => async () => {
    await changeEvent('DELETE', e, { scope });
    closeAdd(); closeEvent();
    refreshAfterEdit();
  };
  const what = `"${e.title || '(no title)'}", ${whenText(e)}`;
  if (e.repeat && e.rid) askFirst('Delete repeating event?', [what, copiesNote(e), othersNote(e), 'This can\'t be undone here.'], [
    { text: 'Only this one', danger: true, go: go('one') }, { text: 'This and all later ones', danger: true, go: go('future') }, { text: 'All of them, past ones too', danger: true, go: go('all') }]);
  else askFirst('Delete this event?', [what, copiesNote(e), othersNote(e), 'This can\'t be undone here.'], [{ text: 'Delete event', danger: true, go: go(e.rid ? 'one' : 'all') }]);
}
// A web page can't open one exact event in another app, so: Google events open Google Calendar on
// that day; on iPhone, iPad and Mac the calshow: link opens Apple Calendar at the event's date and
// time; anywhere else you get the event as an .ics file, which your calendar app opens.
function openInCalendar(e) {
  const conn = connOf(e), t = ymd(Math.floor((e.s + (e.allDay ? 0 : 0)) / DAY));
  if (embed) { if (conn && conn.source === 'google') embed.go(`https://calendar.google.com/calendar/r/day/${t.y}/${t.m + 1}/${t.d}`); return; }
  if (conn && conn.source === 'google') { openWeb(`https://calendar.google.com/calendar/r/day/${t.y}/${t.m + 1}/${t.d}`); return; }
  if (/iPhone|iPad|Macintosh/.test(navigator.userAgent)) { location.href = 'calshow:' + Math.round(e.s / 1000 - 978307200); return; }
  const z = ms => new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
  const dd = ms => new Date(ms).toISOString().slice(0, 10).replace(/-/g, '');
  const icsEsc = v => String(v).replace(/[\\;,]/g, m => '\\' + m).replace(/\n/g, '\\n');
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Calendar Wheel//EN', 'BEGIN:VEVENT', 'UID:' + (e.uid || evKey(e)) + '@calendar-wheel', 'DTSTAMP:' + z(Date.now()),
    e.allDay ? 'DTSTART;VALUE=DATE:' + dd(e.s) : 'DTSTART:' + z(e.s), e.allDay ? 'DTEND;VALUE=DATE:' + dd(e.en) : 'DTEND:' + z(e.en),
    'SUMMARY:' + icsEsc(e.title || ''), ...(e.location ? ['LOCATION:' + icsEsc(e.location)] : []), 'END:VEVENT', 'END:VCALENDAR'];
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([lines.join('\r\n')], { type: 'text/calendar' }));
  a.download = (e.title || 'event').replace(/[^\w -]+/g, '').slice(0, 40) + '.ics';
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

// ---------------------------------------------------------------- new event
// Saved straight to iCloud. Google and iCal links are read-only, so only iCloud calendars are offered.
const canAdd = () => !!account && account.connections.some(c => c.type === 'caldav');
// calendars an event can go in: shown on the wheel and not read-only
function writableCals() {
  const out = [];
  for (const c of account ? account.connections : []) if (c.type === 'caldav')
    for (const cal of (store.conns[c.id] || {}).calendars || []) if (!cal.readOnly && !set.hiddenCals.includes(c.id + ':' + cal.id)) out.push({ id: c.id + ':' + cal.id, conn: c.id, cal: cal.id, name: cal.name });
  return out;
}
// the primary calendar, else the one used last, else the first one
function defaultCal(cals) {
  let last = null; try { last = localStorage.getItem('wheel.lastCal'); } catch (e) { /* ignore */ }
  const has = id => cals.find(c => c.id === id);
  return has(set.primaryCal) || has(last) || cals[0];
}
const isoDay = dn => new Date(dn * DAY).toISOString().slice(0, 10);
const NEW_TITLE = 'New Event';
// The alert choices, in minutes before the start. An all-day event starts at midnight, so its alerts are at 9:00.
const ALERT_AT = { timed: [0, 5, 10, 15, 30, 60, 120, 1440, 2880, 10080], allDay: [-540, 900, 2340, 9540] };
const ALERT_ROW = ['Alert', 'Second alert', 'Third alert', 'Fourth alert', 'Fifth alert'];
// Fills `box` with one row per alert and an empty one while there are fewer than two. Alerts set elsewhere
// that aren't among the choices are offered as they are. Returns { list(), allDay(on) }.
function alertRows(box, had, allDay) {
  let now = [...new Set(had)], other = null;     // other: the list before All day was switched, and what it became
  const paint = () => {
    const ev = { allDay }, std = ALERT_AT[allDay ? 'allDay' : 'timed'], all = [...new Set([...std, ...had, ...now])];
    const odd = all.filter(a => !std.includes(a) && (now.includes(a) || allDay === other0));
    const opts = [...std, ...odd].sort((a, b) => (typeof a === 'string') - (typeof b === 'string') || a - b);
    box.innerHTML = [...now, ...(now.length < 2 ? [null] : [])].map((v, i) => `<label class="row"><span>${ALERT_ROW[i] || 'Alert ' + (i + 1)}</span><select data-i="${i}"><option value="">None</option>${opts.filter(a => a === v || !now.includes(a)).map(a => `<option value="${esc(String(a))}"${a === v ? ' selected' : ''}>${esc(alertText(a, ev))}</option>`).join('')}</select></label>`).join('');
    for (const s of box.querySelectorAll('select')) s.onchange = () => {
      const i = +s.dataset.i, v = opts.find(a => String(a) === s.value);
      if (v === undefined) now.splice(i, 1); else now[i] = v;
      paint(); (box.querySelector(`[data-i="${i}"]`) || box.querySelector('select')).focus();
    };
  };
  const other0 = allDay;                         // the kind of event `had` belongs to
  // "1 day before" becomes 9:00 the day before, anything closer 9:00 on the day; and back
  const turn = a => typeof a === 'string' ? a : allDay ? Math.max(0, Math.floor(a / 1440)) * 1440 - 540 : a <= 0 ? 0 : Math.ceil(a / 1440) * 1440;
  paint();
  return { list: () => now.slice(), allDay(on) {
    if (on === allDay) return;
    const was = now;
    allDay = on;
    now = other && other.became.join() === was.join() ? other.list : [...new Set(was.map(turn))];
    other = { list: was, became: now.slice() };
    paint();
  } };
}
const openEdit = e => openAdd(e);
function openAdd(old) {                      // old: the event to edit, or none for a new one
  // an event can move to another calendar of the same iCloud account
  const cals = writableCals().filter(c => !old || c.conn === connOf(old).id), sheet = $('addsheet');
  sheet.setAttribute('aria-label', old ? 'Edit event' : 'New event');
  if (!old && !cals.length) {
    sheet.innerHTML = '<div class="card"><h2>New event</h2><p class="note">There is no calendar to add to: your iCloud calendars haven\'t loaded yet, are all switched off in settings, or can\'t be changed.</p><div class="acts"><button type="button" class="x">Close</button></div></div>';
    sheet.querySelector('.x').onclick = closeAdd; sheet.classList.remove('hidden');
    return;
  }
  const def = old ? cals.find(c => c.id === old.cal) : defaultCal(cals), uid = crypto.randomUUID();     // one id per form: trying again can't save it twice
  // today: the next full hour; any other day: 9:00
  const now = localParts(Date.now(), evTz()), isToday = selDn === dnOf(now.year, now.month - 1, now.day);
  const iso = ms => new Date(ms).toISOString(), clock = ms => { const p = localParts(ms, evTz()); return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute); };
  const all0 = !!old && old.allDay, def0 = selDn * DAY + (isToday ? Math.min(now.hour + 1, 23) : 9) * 36e5;
  // an all-day event switched to a set time starts at 9:00
  const t0 = !old ? def0 : all0 ? old.s + 9 * 36e5 : clock(old.s), t1 = !old ? t0 + 36e5 : all0 ? old.en - DAY + 10 * 36e5 : clock(old.en);
  sheet.innerHTML = `<form class="card" novalidate>${old ? `<div class="hd">${calButton(old)}<h2>Edit event</h2></div>` : ''}
    <input id="a-title" type="text" placeholder="Title" aria-label="Title" maxlength="300" autocomplete="off" enterkeyhint="done" value="${old ? esc(old.title === '(no title)' ? '' : old.title) : NEW_TITLE}">
    <label class="row"><span>All day</span><input id="a-all" type="checkbox"${all0 ? ' checked' : ''}></label>
    <div class="row"><span>Starts</span><span class="dt"><input id="a-d0" type="date" aria-label="Start date" value="${iso(t0).slice(0, 10)}"><input id="a-t0" type="time" aria-label="Start time" value="${iso(t0).slice(11, 16)}"></span></div>
    <div class="row"><span>Ends</span><span class="dt"><input id="a-d1" type="date" aria-label="End date" value="${iso(t1).slice(0, 10)}"><input id="a-t1" type="time" aria-label="End time" value="${iso(t1).slice(11, 16)}"></span></div>
    ${cals.length > 1 ? `<label class="row"><span>Calendar</span><select id="a-cal">${cals.map(c => `<option value="${esc(c.id)}"${c === def ? ' selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label>` : ''}
    <div id="a-alerts"></div>
    ${old ? `<label class="row"><span>Where</span><input id="a-loc" type="text" maxlength="500" autocomplete="off" value="${esc(old.location || '')}"></label>
    <label class="col"><span>Notes</span><textarea id="a-notes" rows="3" maxlength="5000">${esc(old.description || '')}</textarea></label>` : ''}
    <p class="note" id="a-note">Times are ${esc(zoneOn(old ? old.d0 : selDn))} time.</p><p class="note err" id="a-err" role="alert"></p>
    <div class="acts"><button type="button" class="x">Cancel</button><button type="submit" class="go">${old ? 'Save' : 'Add'}</button></div>${old ? '<button type="button" class="del">Delete event</button>' : ''}</form>`;
  const wall = i => Date.parse(`${$('a-d' + i).value}T${$('a-all').checked ? '00:00' : $('a-t' + i).value}Z`);
  // moving the start moves the end along, keeping the length
  let len = Math.max(0, all0 ? old.en - old.s - DAY : t1 - t0);
  const moved = () => { const s = wall(0); if (!isNaN(s)) { $('a-d1').value = iso(s + len).slice(0, 10); if (!$('a-all').checked) $('a-t1').value = iso(s + len).slice(11, 16); } };
  const ended = () => { const l = wall(1) - wall(0); if (l >= 0) len = l; };
  $('a-d0').onchange = $('a-t0').onchange = moved;
  $('a-d1').onchange = $('a-t1').onchange = ended;
  const alerts = alertRows($('a-alerts'), old ? old.alerts || [] : [], all0);
  $('a-all').onchange = () => {
    const all = $('a-all').checked;
    alerts.allDay(all);
    $('a-t0').hidden = $('a-t1').hidden = $('a-note').hidden = all;
    if (!all && wall(1) <= wall(0)) { len = 36e5; moved(); } else ended();
  };
  $('a-t0').hidden = $('a-t1').hidden = $('a-note').hidden = all0;
  const form = sheet.querySelector('form'), first = old && { s: wall(0), en: wall(1) };
  if (old) {
    form.querySelector('.del').onclick = () => askDelete(old);
    const b = form.querySelector('.calapp'); if (b) b.onclick = () => openInCalendar(old);
  }
  attachDials(form);
  form.querySelector('.x').onclick = closeAdd;
  form.oninput = () => { $('a-err').textContent = ''; };
  form.onsubmit = async e => {
    e.preventDefault();
    const err = m => { $('a-err').textContent = m; }, all = $('a-all').checked, s = wall(0), en = wall(1);
    const title = $('a-title').value.trim(), cal = $('a-cal') ? cals.find(c => c.id === $('a-cal').value) : def;
    if (!title) { err('Give the event a title.'); $('a-title').focus(); return; }
    if (isNaN(s) || isNaN(en)) return err('Check the date and time.');
    if (all ? en < s : en <= s) return err('The end must be after the start.');
    if (old) return saveEdit(old, form, first, all, s, en, title, cal, alerts.list()).catch(x => err(x.message));
    const go = form.querySelector('.go'), n = all ? 10 : 16;
    const saving = on => { go.disabled = on; go.textContent = on ? 'Saving…' : 'Add'; };
    saving(true); err('');
    try {
      let r;
      try {
        r = await api('/events', { method: 'POST', body: JSON.stringify({ connection: cal.conn, calendar: cal.cal, uid, title, allDay: all, start: iso(all ? s : homeWall(s)).slice(0, n), end: iso(all ? en : homeWall(en)).slice(0, n), tz: place().tz, alerts: alerts.list() }) });
      } catch (_) { throw new Error('Couldn\'t reach the server. Check your connection, or sign in again in settings, then press Add again.'); }
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || 'HTTP ' + r.status);
      try { localStorage.setItem('wheel.lastCal', cal.id); } catch (_) { /* ignore */ }
      // show it now; the next sync brings the same item under the same key
      await applyLocal(cal.conn, cal.cal, j.key, parseCalendar(j.text));
      if (form.isConnected) closeAdd();
      goTo(level, Math.floor(s / DAY), 400);
      refreshAfterEdit();
    } catch (x) { if (form.isConnected) { err(x.message); saving(false); } }
  };
  sheet.classList.remove('hidden');
  if (old) return;
  // the first thing typed replaces the default title; any other title keeps the cursor where you click
  const t = $('a-title'), all = () => { if (t.value === NEW_TITLE) t.setSelectionRange(0, t.value.length); };
  t.onfocus = t.onclick = all;
  if (matchMedia('(pointer: fine)').matches) t.focus();     // on a phone this would bring the keyboard up
}
// a form time is on the phone's clock; the server is told the same moment on the chosen place's clock
const homeWall = ms => { const p = localParts(toUtc(msWall(ms), evTz())); return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute); };
// Only what was changed is sent, so anything edited meanwhile on another device stays.
async function saveEdit(old, form, first, all, s, en, title, cal, alerts) {
  const n = all ? 10 : 16, iso = ms => new Date(ms).toISOString().slice(0, n), b = {};
  const loc = $('a-loc').value.trim(), notes = $('a-notes').value.trim();
  if (title !== old.title) b.title = title;
  if (loc !== (old.location || '')) b.location = loc;
  if (notes !== (old.description || '').trim()) b.notes = notes;
  const moved = all !== old.allDay || s !== first.s || en !== first.en;
  if (moved) Object.assign(b, { allDay: all, start: iso(all ? s : homeWall(s)), end: iso(all ? en : homeWall(en)), tz: place().tz });
  const newCal = !!cal && cal.id !== old.cal;
  if (newCal) b.to = cal.cal;
  const more = Object.keys(b).length > 0, had = old.alerts || [];
  const add = alerts.filter(a => !had.includes(a)), remove = had.filter(a => !alerts.includes(a));
  if (add.length || remove.length) b.alerts = { add, remove };
  if (!Object.keys(b).length) return closeAdd();
  const others = more ? othersNote(old) : '';      // alerts are your own: nobody else is told
  const copies = more && copiesOf(old).map(n => `"${n}"`).join(' and '), copyNote = copies && `The copy in ${copies} won't change, and may show on the wheel too.`;
  const save = scope => async () => {
    const j = await changeEvent('PUT', old, { scope, ...b });
    closeAdd();
    curEv = null;                                // find it again below: its time may have changed
    refreshAfterEdit();
    const list = allEvents.filter(x => x.cal === (newCal ? cal.id : old.cal) && x.key === j.key && x.uid === old.uid);
    const e = list.find(x => scope === 'one' && old.rid ? x.rid === old.rid : moved ? x.d0 === Math.floor(s / DAY) : x.s === old.s) || list[0];
    if (e) { if (shown(e)) showEvent(e); else closeEvent(); if (moved) goTo(level, e.d0, 400); } else closeEvent();
  };
  if (newCal && old.rid) {                      // a series sits in one calendar as a whole
    if (moved && (all !== old.allDay || Math.floor(s / DAY) !== Math.floor(first.s / DAY)) || old.moved && Object.keys(b).length > 1) throw new Error('Changing the calendar applies to every event in the series, the other change to this one only. Save them one at a time.');
    return askFirst('Move the whole series?', [`Every event in this series moves to "${cal.name}"${Object.keys(b).length > 1 ? ', with your other changes' : ''}.`, copyNote, others], [{ text: 'Move all of them', go: save('all') }]);
  }
  if (old.repeat && old.rid) {
    // a whole series keeps its days here; an occurrence that was changed before no longer follows the series
    const newDay = moved && (all !== old.allDay || Math.floor(s / DAY) !== Math.floor(first.s / DAY));
    const oneOnly = old.moved ? 'This one was already changed separately from the others, so the change applies to it alone.' : newDay ? 'Moving it to another day, or to or from all day, applies to this one only.' : '';
    return askFirst('Save repeating event', [oneOnly || 'Change only this one, or every one in the series?', copyNote, others],
      [{ text: 'Only this one', go: save('one') }, ...(oneOnly ? [] : [{ text: 'All of them', go: save('all') }])]);
  }
  if (others || copyNote) return askFirst('Save changes?', [copyNote, others], [{ text: 'Save', go: save(old.rid ? 'one' : 'all') }]);
  const go = form.querySelector('.go'), del = form.querySelector('.del');
  go.disabled = del.disabled = true; go.textContent = 'Saving…';
  try { await save(old.rid ? 'one' : 'all')(); }
  finally { if (form.isConnected) { go.disabled = del.disabled = false; go.textContent = 'Save'; } }
}
function closeAdd() { $('addsheet').classList.add('hidden'); $('addsheet').innerHTML = ''; }
$('add').addEventListener('click', () => openAdd());
$('addsheet').addEventListener('keydown', e => { if (e.key === 'Escape') { e.stopPropagation(); closeAdd(); } });

// ---------------------------------------------------------------- tides
// Official high and low water times from the Instituto Hidrográfico, for the nearest of its tide
// stations (Tavira uses Vila Real de Santo António, 22 km east). Fetched a week at a time through
// this site's /tides (their service can't be called from a page directly), kept for the visit.
const TIDE_STATION = { 152: 'Lisboa', 12: 'Leixões', 21: 'Vila Real de S. António', 19: 'Faro-Olhão', 112: 'Funchal', 211: 'Ponta Delgada' };
const tideWeeks = new Map();             // "port/startDn" -> list of {dn, ms, hi} | 'loading' | 'error'
const tideStart = dn => dn - ((dn % 7) + 7) % 7;   // weeks start on a Thursday here; any fixed grid will do
function tideWeek(port, s0) {
  const key = port + '/' + s0;
  if (tideWeeks.has(key)) return tideWeeks.get(key);
  tideWeeks.set(key, 'loading');
  const d = new Date(s0 * DAY).toISOString().slice(0, 10);
  fetch(`${CFG.site || ''}/tides?port=${port}&start=${d}`).then(r => r.ok ? r.json() : Promise.reject(r.status)).then(j => {
    tideWeeks.set(key, j.tides.map(x => { const ms = Date.parse(x.t), p = localParts(ms); return { dn: dnOf(p.year, p.month - 1, p.day), ms, hi: x.hi }; }));
    hubKey = ''; draw();
  }).catch(() => { tideWeeks.set(key, 'error'); hubKey = ''; draw(); });
  return 'loading';
}
function tidesAround(port, dn) {      // the tide turns for dn-1 .. dn+1, or a status word
  const out = [];
  for (const s0 of new Set([tideStart(dn - 1), tideStart(dn), tideStart(dn + 1)])) {
    const w = tideWeek(port, s0);
    if (typeof w === 'string') return w;
    out.push(...w);
  }
  return out.sort((a, b) => a.ms - b.ms);
}
function tideLine(dn) {
  const port = place().tide;
  if (!(CFG.api || CFG.site) || !port) return '';                // the preview has no server to ask
  const all = tidesAround(port, dn);
  if (all === 'loading') return 'Tide: loading…';
  if (all === 'error') return 'Tide: not available just now';
  const day = all.filter(e => e.dn === dn);
  const H = day.filter(e => e.hi).map(e => hhmm(e.ms)), L = day.filter(e => !e.hi).map(e => hhmm(e.ms));
  let now = '';
  if (dn === todayDn()) { const next = all.find(e => e.ms > Date.now()); if (next) now = next.hi ? '↑ ' : '↓ '; }
  return `Tide ${now}high ${H.join(', ') || '–'} · low ${L.join(', ') || '–'}`;
}

// ---------------------------------------------------------------- detail panel (the same at every zoom level)
// Top: the selected date with sun and moon. Then a list of days around the selected one, which is bold
// in a thin red box. Multi-day events run down the right of the list as bars, from their first to their
// last day, with the name along the bar. It follows the wheel as you spin.
const link = (dn, txt, lv = 'day') => `<button class="lk" data-dn="${dn}" data-lv="${lv}">${esc(txt)}</button>`;
const sw = e => `<i class="sw" style="background:${esc(e.color || 'var(--accent)')}"></i>`;
// The day list is built once for a stretch of days and only re-centred as the date changes, gliding
// (not jumping) to the selected day; it is rebuilt when the date leaves that stretch or events change.
const PANEL_SPAN = 21;                 // days built on each side of the centre
let pBase = null, pEv = null, pSet = '', pPos = 0, pTarget = 0, pAnim = null;
// Bars side by side: each multi-day event keeps one lane for its whole length, the outermost that is
// free on its first day. Beyond barMax() lanes an event is listed on each of its days instead.
const barMax = () => isWide() ? 3 : 2;
function barLanes() {
  const ends = [];
  return spans.filter(x => ownBar(x.ev)).sort((x, y) => x.d0 - y.d0 || y.d1 - x.d1).map(x => {
    let lane = ends.findIndex(e => e < x.d0); if (lane < 0) lane = ends.length;
    ends[lane] = x.d1;
    return { ...x, lane };
  });
}
function panelDay(d, row, dn, multiSet, lanes) {
  const on = lanes.filter(x => x.d0 <= d && d <= x.d1), bars = on.filter(x => x.lane < barMax());
  const t = ymd(d), hol = holOf(d), ev = eventsOn(d).filter(e => !multiSet.has(e)).sort((x, y) => (y.allDay - x.allDay) || x.s - y.s);
  const li = (e, k) => `<li data-ev="${evKey(e)}"><span class="k">${k}</span><span class="t">${sw(e)}${esc(e.title || '(no title)')}</span></li>`;
  const rows = on.filter(x => x.lane >= barMax()).map(x => li(x.ev, '<span class="to"></span>' + fmt(x.d1, { day: 'numeric', month: 'short' }))).join('') + ev.map(e => li(e, e.allDay ? 'All day' : evTime(e.s))).join('');
  return `<section class="day${d === dn ? ' cur' : ''}${d === todayDn() ? ' td' : ''}${t.wd >= 5 ? ' we' : ''}${bars.length ? ' hb' : ''}" data-day="${d}" style="grid-row:${row};--bars:${Math.max(0, ...bars.map(x => x.lane + 1))}">
    <div class="dh"><button class="lk" data-dn="${d}" data-lv="day"><span class="n">${t.d}</span>${WD[t.wd]}</button>${d === todayDn() ? '<span class="tag">Today</span>' : ''}${awayOn(d) ? `<span class="tz">${esc(zoneOn(d))} time</span>` : ''}${hol ? `<span class="hol${hol[3] ? ' us' : ''}">${esc(hol[0])}</span>` : ''}</div>
    ${rows ? `<ul>${rows}</ul>` : bars.length ? '<p class="none">&nbsp;</p>' : ''}</section>`;
}
function panelBar(x, from, to) {
  const name = esc(x.ev.title || '(no title)');
  return `<div class="bar" role="button" data-ev="${evKey(x.ev)}" title="${name}" aria-label="${name}" data-d0="${Math.max(x.d0, from)}" data-d1="${Math.min(x.d1, to)}" data-lane="${x.lane}" style="--lane:${x.lane};--c:${esc(x.ev.color || 'var(--accent)')}"><b>${name}</b></div>`;
}
// The bars lie in a layer of their own over the day list and move with it, so the outer one can run on
// upward beside the header where there is room (panelArc.ext); the others end at the top of the list.
// The name stays in view while its bar scrolls past: it starts at the top of the part of the bar you
// can see, and leaves only with the bar's end.
let pBars = [];
function measureBars() {
  const p = $('panel'), L = p.querySelector('.dlist'), B = p.querySelector('.bars'), b = L.getBoundingClientRect(), up = b.top - B.getBoundingClientRect().top;
  const row = d => L.querySelector(`[data-day="${d}"]`);
  const els = [...B.querySelectorAll('.bar')], at = els.map(el => { const u = row(el.dataset.d0), v = row(el.dataset.d1); return [u.offsetTop + 3, v.offsetTop + v.offsetHeight - 5]; });
  els.forEach((el, i) => { el.style.top = at[i][0] + up + 'px'; el.style.height = at[i][1] - at[i][0] + 'px'; });
  pBars = els.map((el, i) => {
    const name = el.firstElementChild, ext = !!(panelArc && panelArc.ext) && el.dataset.lane === '0';
    let top = ext ? -Infinity : 10;                              // from the top of the list
    if (panelArc) { const { cx, cy, r, sr = 1 } = panelArc, x = (B.getBoundingClientRect().left + el.offsetLeft + 20 - cx) / sr; top = Math.max(top, cy - b.top - Math.sqrt(Math.max(0, (r - 16) ** 2 - x * x))); }
    name.classList.toggle('cut', name.scrollHeight > name.clientHeight + 1);
    return { el, name, ext, y: at[i][0], top, max: el.clientHeight - name.offsetHeight - 10, m: '' };
  });
  placeBars();
}
function placeBars() {
  const B = $('panel').querySelector('.bars-in');
  if (B) B.style.transform = `translate3d(0,${-pPos.toFixed(1)}px,0)`;
  for (const x of pBars) {
    x.name.style.transform = `translateY(${Math.max(10, Math.min(x.max, pPos + x.top - x.y)).toFixed(1)}px)`;
    const y = pPos - x.y, m = x.ext || y < -1 ? '' : y.toFixed(1);   // how far the top of the list cuts into the bar
    if (m === x.m) continue;
    x.m = m; x.el.style.clipPath = m && `inset(${m}px 0 0 0)`;
    for (const k of ['maskImage', 'webkitMaskImage']) x.el.style[k] = m && `linear-gradient(#0000 ${m}px,#000 ${+m + 16}px)`;
  }
}
function fitLine(el, max, min) {      // one line, never wrapping: shrink the type until it fits
  let f = max; el.style.fontSize = f + 'px';
  const over = () => el.scrollWidth > el.clientWidth + 1 || [...el.children].some(c => c.scrollWidth > c.clientWidth + 1);
  while (over() && f > min) { f -= 1; el.style.fontSize = f + 'px'; }
}
function glide() {
  const inner = $('panel').querySelector('.dl-in');
  if (!inner) { pAnim = null; return; }
  const d = pTarget - pPos;
  if (Math.abs(d) < .4 || matchMedia('(prefers-reduced-motion: reduce)').matches) { pPos = pTarget; pAnim = null; }
  else { pPos += d * .2; pAnim = requestAnimationFrame(glide); }
  inner.style.transform = `translate3d(0,${-pPos.toFixed(1)}px,0)`;
  placeBars();
}
function paintPanel() {
  const p = $('panel');
  const dn = selDn;
  const s = sunOn(dn), mo = moonOn(dn), w = weekNo(dn), se = seasonAt(turnOf(dn) + .5 / 365);
  const off = utcOffsetH(dn), off0 = utcOffsetH(dn - 1);
  if (!p.querySelector('.pin')) { p.innerHTML = '<div class="pin"><h2></h2><p class="sub"></p><p class="sub tide"></p><div class="dlist"><div class="dl-in"></div></div><div class="bars"><div class="bars-in"></div></div></div>'; pBase = null; }
  // title rows: always one line each
  const h2 = p.querySelector('h2'), sub = p.querySelector('.sub');
  // fixed columns, so the parts never move as the date changes; year on the right. The type size is
  // fitted once per panel width to the longest date, so it doesn't change from day to day either.
  // Header: week, month, season, year in fixed columns (the day itself is in the list below)
  const hd = (wk, m, sn, y, dd) => `<span class="w">${dd ? link(dd, 'Week ' + wk, 'week') : 'Week ' + wk}</span><span class="m">${m}</span><span class="s">${dd ? link(dd, sn, 'season') : sn}</span><span class="y">${y}</span>`;
  const fitKey = h2.clientWidth + (isWide() ? 'w' : 'n') + (p.classList.contains('oblong') ? 'o' : '') + (panelSplit ? panelSplit.big ? 'S' : 's' : '');
  if (h2.dataset.fit !== fitKey) { h2.innerHTML = hd(53, 'September', 'Summer', 2026); fitLine(h2, isWide() || (panelSplit && panelSplit.big) ? 26 : 21, 14); h2.dataset.fit = fitKey; }
  h2.innerHTML = hd(w.n, MONTHS[ymd(dn).m], se.s.name, ymd(dn).y, dn);
  const len = Math.round(s.len);
  const home = awayOn(dn) ? esc(place().name) + ' ' : '';      // away: say whose sun and tides these are
  sub.innerHTML = `☀ ${home}${hhmm(s.rise)}–${hhmm(s.set)} · <span class="len">${Math.floor(len / 60)} h ${String(len % 60).padStart(2, '0')} · </span>${moonIcon(mo)} ${mo.ev ? `${PHASE_AT[mo.ev.q]} ${hhmm(mo.ev.ms)}` : `${mo.illum}%`}${off !== off0 ? ` · ${off > off0 ? 'Clocks go forward' : 'Clocks go back'}` : ''}`;
  const tl = tideLine(dn), te = p.querySelector('.tide');
  te.innerHTML = home + (home ? tl.replace(/^T/, 't') : tl); te.title = place().tide ? 'Official prediction, Instituto Hidrográfico: ' + TIDE_STATION[place().tide] : ''; te.hidden = !tl;
  const fs = p.classList.contains('oblong') ? 14 : 15;
  // inside the wheel the line has only the header's width: on the days it says more (a moon phase's time,
  // the clocks changing) the length of the day gives way
  if (p.classList.contains('oblong')) for (const el of [sub, te]) {
    const g = document.createRange(); g.selectNodeContents(el);
    const wide = () => g.getBoundingClientRect().width > 2 * HEAD_HW + 4 + (el === te ? 10 : 0), len = el.querySelector('.len');
    let f = fs; el.style.fontSize = f + 'px';
    if (len && wide()) len.remove();
    while (wide() && f > 10) el.style.fontSize = --f + 'px';
  } else { fitLine(sub, fs, 11); fitLine(te, fs, 11); }
  // the day list
  const L = p.querySelector('.dlist'), inner = L.querySelector('.dl-in'), sk = JSON.stringify(set) + evTz() + todayDn() + barMax();
  let fresh = false;
  if (pBase === null || Math.abs(dn - pBase) > PANEL_SPAN - 8 || pEv !== events || pSet !== sk) {
    const keep = pBase !== null && inner.querySelector(`[data-day="${prevPanelDn}"]`);
    const keepOff = keep ? keep.offsetTop - pPos : null;           // where the old day sat on screen
    pBase = dn; pEv = events; pSet = sk;
    const from = dn - PANEL_SPAN, to = dn + PANEL_SPAN, multiSet = new Set(spans.map(x => x.ev)), lanes = barLanes().filter(x => x.d1 >= from && x.d0 <= to);
    let h = ''; for (let d = from; d <= to; d++) h += panelDay(d, d - from + 1, dn, multiSet, lanes);
    inner.innerHTML = h;
    p.querySelector('.bars-in').innerHTML = lanes.filter(x => x.lane < barMax()).map(x => panelBar(x, from, to)).join('');
    const back = keepOff !== null && inner.querySelector(`[data-day="${prevPanelDn}"]`);
    if (back) pPos = back.offsetTop - keepOff;                      // same picture as before, then glide
    else fresh = true;
    inner.style.transform = `translate3d(0,${-pPos.toFixed(1)}px,0)`;
  }
  inner.querySelectorAll('.day.cur').forEach(el => el.classList.remove('cur'));
  const c = inner.querySelector(`[data-day="${dn}"]`);
  c.classList.add('cur');
  // centre the day in the part of the list you can see (above the wheel's top in the cap shape)
  let vis = L.clientHeight;
  if (panelCap) vis = Math.min(vis, panelCap.cy - panelCap.r - L.getBoundingClientRect().top - 6);
  pTarget = Math.max(0, c.offsetTop - (Math.max(60, vis) - c.offsetHeight) / 2);
  if (fresh) { pPos = pTarget; inner.style.transform = `translate3d(0,${-pPos}px,0)`; }
  prevPanelDn = dn;
  if (!pAnim) pAnim = requestAnimationFrame(glide);
  panelFade(); measureBars();
}
// The list fades out at the very bottom of what you can see: along the curve on the phone.
function panelFade() {
  const p = $('panel'), L = p.querySelector('.dlist');
  if (!L) return;
  const B = p.querySelector('.bars'), oblong = p.classList.contains('oblong'), px = v => v.toFixed(1) + 'px';
  let bi = 0;
  // oblong: the day rows end before the fade at the curve, measured at the selected day's height
  let ml = '', mr = '';
  if (panelArc && oblong) {
    const { cx, cy, r, sl, sr } = panelArc, q = L.parentElement.getBoundingClientRect(), top = L.getBoundingClientRect().top;
    const dy = Math.min(r * .62, Math.abs((top + cy + r) / 2 - cy) + 22), half = Math.sqrt((r - FADE) ** 2 - dy * dy);
    ml = Math.max(0, cx - half * sl - q.left).toFixed(0) + 'px'; mr = Math.max(0, q.right - cx - half * sr).toFixed(0) + 'px';
  }
  if (L.style.marginLeft !== ml) L.style.marginLeft = ml;
  if (L.style.marginRight !== mr) L.style.marginRight = mr;
  const b = L.getBoundingClientRect(), pb = p.getBoundingClientRect(), box = { left: b.left, top: b.top, width: b.width, bottom: b.bottom };
  if (panelArc) {
    const { cx, cy, r, sr = 1, head } = panelArc;
    // the bars stand far enough in that the curve doesn't cut them beside the selected day; in the small
    // circle at Season zoom further still, where the circle is taller, so more of each bar shows
    const dy = Math.min(r * .62, Math.abs((Math.max(b.top, cy - r) + cy + r) / 2 - cy) + 44), reach = rr => cx + sr * Math.sqrt(Math.max(0, (r - rr) ** 2 - dy * dy));
    bi = Math.max(0, Math.round(b.right - (panelSplit ? reach(28) - 24 : reach(FADE))));
    if (oblong) {
      // beside the header, when a bar fits between it and the curve: then the outer bar runs up there
      const right = head + 5 + 26;
      panelArc.ext = right <= Math.min(view.W - 6, cx + sr * Math.sqrt(Math.max(0, (r - 10) ** 2 - (cy - b.top) ** 2)));
      if (panelArc.ext) bi = Math.round(b.right - right);
      if (panelArc.ext) box.top = cy - r;
    }
  }
  L.parentElement.style.setProperty('--bi', bi + 'px');
  const place = `left:${px(box.left - pb.left)};top:${px(box.top - pb.top)};width:${px(box.width + 40)};height:${px(box.bottom - box.top)}`;   // 40 px spare on the right
  if (B.dataset.place !== place) { B.dataset.place = place; B.style.cssText += ';' + place; }
  fadeAt(L, b, true); fadeAt(B, box, false);
}
// the fade of the list or the bars along the curve; the list also fades at its top
function fadeAt(el, b, top) {
  const px = v => v.toFixed(1) + 'px', at = [];          // layers: [image, position, size, how it joins the ones below]
  if (top && (panelArc || panelCap)) at.push(['linear-gradient(#0000, #000 16px)', '0 0', '100% 100%', 'intersect']);
  if (panelArc) {
    const { cx, cy, r, sl = 1, sr = 1 } = panelArc, x = cx - b.left, y = cy - b.top;
    // an eased fade, not a line: words and bars thin out as they go behind the ring (the bars later than the words)
    const len = top ? FADE : 22, soft = [[0, 1], [.2, .9], [.4, .65], [.6, .35], [.8, .1], [1, 0]].map(([p, o]) => `rgba(0,0,0,${o}) ${((r - len + p * (len - 1)) / r * 100).toFixed(2)}%`).join(',');
    const g = (sx, gx) => `radial-gradient(${px(r * sx)} ${px(r)} at ${px(gx)} ${px(y)}, ${soft})`;
    if (sl === sr) at.push([g(1, x), '0 0', '100% 100%', 'add']);
    else at.push([g(sl, x), '0 0', `${px(x + .5)} 100%`, 'add'], [g(sr, 0), `${px(x)} 0`, '1000px 100%', 'add']);
  } else if (panelCap) {
    const { cx, cy, r } = panelCap;
    at.push([`radial-gradient(circle ${px(r + 40)} at ${px(cx - b.left)} ${px(cy - b.top)}, #0000 ${px(r)}, #000 ${px(r + 34)})`, '0 0', '100% 100%', 'add']);
  }
  const key = JSON.stringify(at);
  if (el.dataset.mask === key) return;
  el.dataset.mask = key;
  const col = i => at.map(l => l[i]).join(',');
  for (const k of ['mask', 'webkitMask']) { el.style[k + 'Image'] = col(0); el.style[k + 'Position'] = col(1); el.style[k + 'Size'] = col(2); el.style[k + 'Repeat'] = at.length ? 'no-repeat' : ''; }
  el.style.webkitMaskComposite = at.map(l => l[3] === 'add' ? 'source-over' : 'source-in').join(',');
  el.style.maskComposite = col(3);
}
let prevPanelDn = null;

// ---------------------------------------------------------------- settings
function openSettings() {
  const opt = (k, v, txt) => `<option value="${v}"${esc(set[k]) === String(v) ? ' selected' : ''}>${txt}</option>`;
  const sel = (k, label, opts) => `<label class="row"><span>${label}</span><select data-k="${k}">${opts.map(([v, t]) => opt(k, v, t)).join('')}</select></label>`;
  const chk = (k, label) => `<label class="row"><span>${label}</span><input type="checkbox" data-k="${k}"${set[k] ? ' checked' : ''}></label>`;
  const calName = c => { const conn = connOf({ cal: c.id }); return esc(c.name + (conn && conn.label && conn.label !== c.name ? ` (${conn.label})` : '')); };
  const primary = calendars.length > 1 ? sel('primaryCal', 'Primary calendar', [['', 'First in the list'], ...calendars.map(c => [esc(c.id), calName(c)])])
    + '<p class="status">An event that is in several calendars is shown once, from the primary calendar.</p>' : '';
  const cals = calendars.map(c => `<label class="row"><span><i class="sw" style="background:${esc(c.color || 'var(--accent)')}"></i>${esc(c.name)}</span><input type="checkbox" data-cal="${esc(c.id)}"${set.hiddenCals.includes(c.id) ? '' : ' checked'}></label>`).join('');
  $('settings').innerHTML = `<div class="sbar"><h2>Settings</h2><button class="x" aria-label="Close">✕</button></div>
    <h3>Calendar</h3>
    ${sel('weekStart', 'Week starts on', [['mon', 'Monday (ISO weeks)'], ['sun', 'Sunday']])}
    ${sel('dir', 'Dates run', [[-1, 'Anticlockwise'], [1, 'Clockwise']])}
    ${sel('seasons', 'Seasons', [['astro', 'Astronomical'], ['meteo', 'Meteorological']])}
    ${sel('holidays', 'Portugal holidays', [['pt', 'National'], ['pt-lisbon', 'National + Lisbon'], ['pt-porto', 'National + Porto'], ['none', 'Off']])}
    ${chk('usHolidays', 'US holidays')}
    ${sel('place', 'Sun times for', Object.entries(PLACES).map(([k, v]) => [k, v.name]))}
    <h3>Wheel</h3>
    ${chk('moon', 'Moon phases')}${chk('weekend', 'Shade weekends')}
    ${sel('theme', 'Appearance', [['auto', 'Match device'], ['light', 'Light'], ['dark', 'Dark']])}
    <h3>Your calendars</h3><div id="acct"></div>
    ${sel('refresh', 'Refresh', [[15, 'Every 15 minutes'], [60, 'Every hour'], [0, 'Only by hand']])}
    ${primary}${cals}`;
  paintAccount();
  $('settings').classList.remove('hidden');
  $('settings').querySelector('.x').onclick = closeSettings;
  $('settings').querySelectorAll('[data-k]').forEach(el => el.addEventListener('change', () => {
    const k = el.dataset.k;
    set[k] = el.type === 'checkbox' ? el.checked : (typeof DEFAULTS[k] === 'number' ? +el.value : el.value);
    if (k === 'dir') { const T = curT(); st.th = -set.dir * 360 * T; }
    if (k === 'primaryCal') markDuplicates();
    applyTheme(); saveSettings(); built = null; hubKey = ''; scheduleSync(); goTo(level, selDn, 1);
  }));
  $('settings').querySelectorAll('[data-cal]').forEach(el => el.addEventListener('change', () => {
    const id = el.dataset.cal; set.hiddenCals = set.hiddenCals.filter(x => x !== id); if (!el.checked) set.hiddenCals.push(id);
    markDuplicates(); saveSettings(); built = null; draw(); paintPanel();
  }));
}
function paintAccount() {
  $('add').hidden = !canAdd(); draw();
  const el = $('acct');
  if (!el) return;
  if (!CFG.api) { el.innerHTML = '<p class="status">Calendars work on the hosted site, after you sign in.</p>'; return; }
  if (!account) {
    el.innerHTML = `<p class="status">The wheel is public. Sign in to add your own calendars; only you can see them.</p>${meError ? `<p class="status err">Server: ${esc(meError)}</p>` : ''}<a class="wide btn" href="${CFG.api}/login">Sign in</a>
      <p class="status"><a href="${CFG.api}/logout">Sign out</a> (if a sign-in is still active)</p>`;
    return;
  }
  const list = account.connections.map(c => `<div class="row"><span>${esc(c.label)} <small>${c.type === 'caldav' ? 'iCloud' : c.source === 'google' ? 'Google' : 'iCal link'} · ${esc(c.detail)}</small></span><button class="mini" data-del="${esc(c.id)}">Remove</button></div>`).join('');
  el.innerHTML = `<p class="status">Signed in as ${esc(account.email)}</p>
    ${list}
    <details class="add"><summary>Add a calendar</summary>
      <label class="row"><span>Type</span><select id="ctype"><option value="caldav">iCloud account</option><option value="google">Google Calendar</option><option value="ics">iCal link (.ics / webcal)</option></select></label>
      <label class="row"><span>Name</span><input id="clabel" placeholder="Home" maxlength="60"></label>
      <div id="f-caldav"><label class="row"><span>Apple ID</span><input id="cuser" type="email" autocomplete="off" placeholder="you@icloud.com"></label>
        <label class="row"><span>App-specific password</span><input id="cpass" type="password" autocomplete="new-password" placeholder="xxxx-xxxx-xxxx-xxxx"></label>
        <p class="status">Make one at account.apple.com › Sign-In and Security › App-Specific Passwords. Never use your normal Apple password. It is stored encrypted and only used to read your calendars and to save events you add.</p></div>
      <div id="f-ics" hidden><label class="row"><span>Link</span><input id="curl" type="url" placeholder="webcal://…"></label></div>
      <div id="f-google" hidden><label class="row"><span>Secret address</span><input id="gurl" type="url" autocomplete="off" placeholder="https://calendar.google.com/calendar/ical/…"></label>
        <p class="status">On a computer, open calendar.google.com › ⚙ Settings › pick the calendar under "Settings for my calendars" › Integrate calendar › copy "Secret address in iCal format". Add each calendar you want separately. Keep the address private: anyone with it can read that calendar. It is stored encrypted. Google can take a few hours to update this feed.</p></div>
      <p class="status err" id="cerr"></p><button class="wide" id="cadd">Connect</button></details>
    <p class="status" id="evstatus">${esc(evStatus)}</p><button class="wide" id="syncnow">Refresh now</button>
    <p class="status"><a href="${CFG.api}/assistants">Connected assistants</a>: let Claude or Duet use this calendar, or disconnect them.</p>
    <a class="wide btn" href="${CFG.api}/logout">Sign out</a>`;
  $('syncnow').onclick = () => syncEvents(true);
  $('ctype').onchange = () => { for (const t of ['caldav', 'ics', 'google']) $('f-' + t).hidden = $('ctype').value !== t; };
  $('cadd').onclick = async () => {
    const type = $('ctype').value, body = { type, label: $('clabel').value };
    if (type === 'caldav') { body.username = $('cuser').value; body.password = $('cpass').value; } else body.url = (type === 'google' ? $('gurl') : $('curl')).value;
    $('cadd').disabled = true; $('cerr').textContent = 'Checking…';
    try {
      const r = await api('/connections', { method: 'POST', body: JSON.stringify(body) }), j = await r.json();
      if (!r.ok) throw new Error(j.error || 'HTTP ' + r.status);
      account.connections = j.connections; paintAccount(); syncEvents(true);
    } catch (e) { $('cerr').textContent = e.message; $('cadd').disabled = false; }
  };
  el.querySelectorAll('[data-del]').forEach(b => b.onclick = async () => {
    const r = await api('/connections/' + encodeURIComponent(b.dataset.del), { method: 'DELETE' });
    if (r.ok) { account.connections = (await r.json()).connections; paintAccount(); syncEvents(true); }
  });
}
function closeSettings() { $('settings').classList.add('hidden'); }
function paintStatus() { const el = $('evstatus'); if (el) el.textContent = evStatus; }
function applyTheme() {
  const dark = set.theme === 'dark' || (set.theme === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.mode = dark ? 'dark' : 'light';
}
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);

// ---------------------------------------------------------------- start
function start() {
  applyTheme(); measure();
  selDn = todayDn(); level = 'month';
  const q = new URLSearchParams(location.search);        // links from Claude: /?date=2027-03-14&zoom=season
  if (/^\d{4}-\d{2}-\d{2}$/.test(q.get('date') || '') && !Number.isNaN(Date.parse(q.get('date')))) selDn = Math.round(Date.parse(q.get('date')) / DAY);
  if (LEVELS.includes(q.get('zoom'))) level = q.get('zoom');
  st.k = kOf(level); st.dx = dxOf(level); st.s = sOf(level); st.y = yOf(level); st.th = thOf(snapTurn(level, selDn));
  render(); scheduleSync();
  if (location.search.includes('signedin')) history.replaceState(null, '', location.pathname);
  loadAccount().then(() => syncEvents(true));
}
addEventListener('resize', () => relayout(1));
// the safe areas can arrive, or change, without a resize: the buttons move, so lay the wheel out again
{ let first = true; const o = new ResizeObserver(() => { if (first) first = false; else relayout(1); }); o.observe($('safe')); o.observe($('safetop')); }
let embed = null;
start();
if (CFG.embed) embed = startEmbed();
window.wheelState = () => ({ level, selDn, T: curT() });
