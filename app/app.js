// Calendar wheel, Clock design. Draws any year in the browser.
// Wheel coordinates: rim radius 1000, angle 0 at the bottom, positive = clockwise on screen.
// A date's place on the wheel is its "turn" T = (year - 2000) + dayOfYear / daysInYear,
// so years join seamlessly and spinning carries on into the past and future.
const $ = id => document.getElementById(id);
const SVGNS = 'http://www.w3.org/2000/svg';
const R = { rim: 1000, dayIn: 900, weekIn: 800, mmarkIn: 740, monthIn: 560, seasonIn: 380 };
const LEVELS = ['day', 'week', 'month', 'season', 'year'];
const SPAN_DAYS = { day: 5, week: 8.6, month: 33, season: 96 };
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const WD = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const PLACES = {
  lisbon: { name: 'Lisbon', lat: 38.7223, lon: -9.1393, tz: 'Europe/Lisbon' },
  porto: { name: 'Porto', lat: 41.1579, lon: -8.6291, tz: 'Europe/Lisbon' },
  faro: { name: 'Faro', lat: 37.0194, lon: -7.9322, tz: 'Europe/Lisbon' },
  funchal: { name: 'Funchal', lat: 32.6669, lon: -16.9241, tz: 'Atlantic/Madeira' },
  pdelgada: { name: 'Ponta Delgada', lat: 37.7412, lon: -25.6756, tz: 'Atlantic/Azores' },
};
const CFG = window.WHEEL_CFG || { api: null };

// ---------------------------------------------------------------- settings
const DEFAULTS = { weekStart: 'mon', dir: -1, place: 'lisbon', holidays: 'pt', seasons: 'astro', moon: true, weekend: true, theme: 'auto', refresh: 60, hiddenCals: [] };
let set = { ...DEFAULTS };
try { Object.assign(set, JSON.parse(localStorage.getItem('wheel.settings') || '{}')); } catch (e) { /* storage unavailable */ }
const saveSettings = () => { try { localStorage.setItem('wheel.settings', JSON.stringify(set)); } catch (e) { /* ignore */ } };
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
const hhmm = ms => { const p = localParts(ms); return `${String(p.hour).padStart(2, '0')}:${String(p.minute).padStart(2, '0')}`; };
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
  const key = y + set.holidays;
  if (holCache[key]) return holCache[key];
  const H = {};
  if (set.holidays !== 'none') {
    const e = easter(y), add = (dn, pt, en, off = true) => { H[dn] = [pt, en, off]; };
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
const PHASE = ['New moon', 'First quarter', 'Full moon', 'Last quarter'];
function moonOn(dn) {
  const list = phasesBetween(dn - 40, dn + 40);
  const ev = list.find(p => p.dn === dn);
  const news = list.filter(p => p.q === 0), noon = dn * DAY + 432e5;
  const prev = news.filter(p => p.ms <= noon).pop(), next = news.find(p => p.ms > noon);
  const age = prev && next ? (noon - prev.ms) / (next.ms - prev.ms) : 0;
  const names = ['New moon', 'Waxing crescent', 'First quarter', 'Waxing gibbous', 'Full moon', 'Waning gibbous', 'Last quarter', 'Waning crescent'];
  return { ev, name: names[Math.round(age * 8) % 8], illum: Math.round((1 - Math.cos(2 * Math.PI * age)) / 2 * 100) };
}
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
let events = {}, evStatus = CFG.api ? 'Not synced yet' : 'Not connected in this preview', calendars = [];
let lastSync = 0;
async function syncEvents(force) {
  if (!CFG.api) return;
  const c = ymd(curDn()), from = dnOf(c.y - 1, 0, 1), to = dnOf(c.y + 2, 0, 1);
  if (!force && Date.now() - lastSync < set.refresh * 6e4 * .9) return;
  evStatus = 'Syncing…'; paintStatus();
  try {
    const iso = dn => new Date(dn * DAY).toISOString().slice(0, 10);
    const r = await fetch(`${CFG.api}/events?start=${iso(from)}&end=${iso(to)}${force ? "&force=1" : ""}`, { credentials: 'include' });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const j = await r.json();
    calendars = j.calendars || [];
    const map = {};
    for (const e of j.events || []) {
      const s = Date.parse(e.start), en = Date.parse(e.end);
      const sp = e.allDay ? null : localParts(s);
      const d0 = e.allDay ? Math.round(Date.parse(e.start.slice(0, 10)) / DAY) : dnOf(sp.year, sp.month - 1, sp.day);
      const d1 = e.allDay ? Math.round(Date.parse(e.end.slice(0, 10)) / DAY) - 1 : (() => { const p = localParts(en - 1); return dnOf(p.year, p.month - 1, p.day); })();
      for (let dn = d0; dn <= Math.max(d0, d1) && dn - d0 < 60; dn++) (map[dn] = map[dn] || []).push({ ...e, s, en });
    }
    events = map; lastSync = Date.now();
    evStatus = `Synced ${new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })} · ${(j.events || []).length} events`;
    built = null; draw(); paintPanel();
  } catch (err) { evStatus = 'Sync failed: ' + err.message; }
  paintStatus();
}
const eventsOn = dn => (events[dn] || []).filter(e => !set.hiddenCals.includes(e.cal));
let syncTimer = null;
function scheduleSync() { clearInterval(syncTimer); if (CFG.api && set.refresh > 0) syncTimer = setInterval(() => syncEvents(true), set.refresh * 6e4); }
document.addEventListener('visibilitychange', () => { if (!document.hidden) syncEvents(false); });

// ---------------------------------------------------------------- geometry and view
const S = $('stage'), WG = $('wheel'), WIN = $('win'), HUB = $('hub'), CUR = $('cursor');
const rad = a => a * Math.PI / 180, dir = a => [-Math.sin(rad(a)), Math.cos(rad(a))];
const ndiff = a => { a = ((a % 360) + 360) % 360; return a > 180 ? a - 360 : a; };
const angT = T => set.dir * 360 * T;
const st = { k: .2, th: 0 };
let level = 'year', selDn = todayDn(), anim = null, built = null;
let view = { W: 390, H: 844, ax: 195, ay: 800 };
const curT = () => -st.th / (set.dir * 360);
const curDn = () => dnFromTurn(curT() + 1e-9);
const centre = () => [view.ax, view.ay - st.k * R.rim];

function measure() {
  const sb = $('safe').getBoundingClientRect().height;
  view = { W: innerWidth, H: innerHeight, ax: innerWidth / 2, ay: innerHeight - sb - 34 };
}
function kOf(lv) {
  if (lv === 'year') return (view.W - 16) / 2080;
  const a = SPAN_DAYS[lv] / 365.25 * 360;
  return Math.min(view.W * .96 / (2 * R.rim * Math.sin(rad(a / 2))), 9);
}
function snapTurn(lv, dn) {
  if (lv === 'year') return ymd(dn).y - 2000;
  const [a, b] = unitOf(lv, dn); return (a + b) / 2;
}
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
  const c = ymd(curDn()), cm = c.y * 12 + c.m;
  const key = cm + JSON.stringify(set);
  if (built === key) return;
  built = key;
  const m0 = cm - 6, from = dnOf(Math.floor(m0 / 12), m0 % 12, 1), to = dnOf(Math.floor((m0 + 12) / 12), (m0 + 12) % 12, 1);
  const A = dn => angT(turnOf(dn));
  const out = [], wk = [], hol = [], tick = [], tickL = [], dlab = [], wl = [];
  for (let dn = from; dn < to; dn++) {
    const t = ymd(dn), a0 = A(dn), a1 = A(dn + 1), am = (a0 + a1) / 2;
    if (set.weekend && t.wd >= 5) wk.push(sector(R.dayIn, R.rim, a0, a1));
    const h = holOf(dn);
    if (h) hol.push(sector(R.dayIn, R.rim, a0, a1));
    if (t.d !== 1) (dn === weekStartDn(dn) ? tickL : tick).push(radial(R.rim - (dn === weekStartDn(dn) ? 40 : 22), R.rim, a0));
    const cls = (t.wd >= 5 ? ' we' : '') + (h ? ' hol' : '') + (dn === todayDn() ? ' today' : '');
    dlab.push(label(t.d, 948, am, 'dnum' + cls), label('MTWTFSS'[t.wd], 916, am, 'dwd' + cls));
    if (dn === weekStartDn(dn)) {
      wl.push(radial(R.weekIn, R.dayIn, a0));
      const w = weekNo(dn);
      dlab.push(label('W' + w.n, 850, A(dn + 3.5), 'wlab'));
    }
    const ev = eventsOn(dn);
    ev.slice(0, 3).forEach((e, i) => {
      const [x, y] = dir(a0 + (a1 - a0) * (i + 1) / 4).map(v => f1(v * 906));
      out.push(`<circle class="evdot" cx="${x}" cy="${y}" r="3" style="fill:${esc(e.color || 'var(--accent)')}"/>`);
    });
  }
  out.unshift(`<path class="wkend" d="${wk.join('')}"/><path class="holfill" d="${hol.join('')}"/>`);
  out.push(`<path class="tick" d="${tick.join('')}"/><path class="tick mon" d="${tickL.join('')}"/><path class="wline" d="${wl.join('')}"/>`);
  // months
  const ml = [], big = [];
  for (let k = 0; k < 12; k++) {
    const mm = m0 + k, y = Math.floor(mm / 12), m = mm % 12, s = dnOf(y, m, 1), e = dnOf(y, m + 1, 1);
    if (m % 2) out.push(`<path class="mseg" d="${sector(R.monthIn, R.mmarkIn, A(s), A(e))}"/>`);
    ml.push(radial(R.monthIn, R.rim, A(s)));
    big.push(label(m === 0 ? `1 Jan ${y}` : `1 ${MONTHS[m].slice(0, 3)}`, 770, A(s + 1.7), 'mmark' + (m === 0 ? ' ymark' : '')));
    big.push(label(MONTHS[m], 650, (A(s) + A(e)) / 2, 'mlab'));
    if (m === 0) out.push(`<path class="ystart" d="${radial(R.seasonIn, R.rim + 30, A(s))}"/>`);
  }
  out.push(`<path class="mline" d="${ml.join('')}"/>`);
  // seasons
  const T0 = turnOf(from), T1 = turnOf(to), sl = [];
  const sb = seasonBounds(2000 + Math.floor((T0 + T1) / 2));
  for (let i = 0; i < sb.length - 1; i++) {
    const a = Math.max(T0, sb[i].T), b = Math.min(T1, sb[i + 1].T);
    if (b <= a) continue;
    if (sb[i].T > T0) sl.push(radial(R.seasonIn, R.monthIn, angT(sb[i].T)));
    if ((b - a) * 365 > 25) big.push(label(sb[i].name, 470, angT((a + b) / 2), 'slab'));
  }
  out.push(`<path class="sline" d="${sl.join('')}"/>`);
  // moon
  if (set.moon) for (const p of phasesBetween(from, to)) if (p.q % 2 === 0) {
    const [x, y] = dir(A(p.dn) + (A(p.dn + 1) - A(p.dn)) / 2).map(v => f1(v * 982));
    out.push(`<circle class="moon ${p.q ? 'full' : 'new'}" cx="${x}" cy="${y}" r="5"/>`);
  }
  out.push(`<g class="dl">${dlab.join('')}</g><g class="bl">${big.join('')}</g>`);
  WIN.innerHTML = out.join('');
  labels = [...WIN.querySelectorAll('text[data-r]')].map(el => ({ el, r: +el.dataset.r, x: el.getAttribute('x'), y: el.getAttribute('y'), f: false }));
  dots = [...WIN.querySelectorAll('.moon,.evdot')];
  dotR = 0; lodKey = '';
}

let labels = [], dots = [], dotR = 0, lodKey = '', queued = false, hubKey = '';
function render() {
  queued = false;
  build();
  const [cx, cy] = centre();
  WG.setAttribute('transform', `translate(${cx} ${cy}) scale(${st.k}) rotate(${st.th})`);
  HUB.setAttribute('transform', `rotate(${-st.th})`);
  CUR.setAttribute('d', `M${view.ax},${view.ay + 14}L${view.ax},${cy + R.seasonIn * st.k}M${view.ax - 6},${view.ay + 22}L${view.ax},${view.ay + 12}L${view.ax + 6},${view.ay + 22}`);
  const pxDay = st.k * 2 * Math.PI * 948 / 365.25;
  const key = (pxDay > 10 ? 'zd ' : '') + (pxDay > 22 ? 'zw ' : '') + (st.k * 100 > 28 ? 'zk ' : '') + (st.k > .42 ? 'zm' : '');
  if (key !== lodKey) { S.setAttribute('class', key); lodKey = key; }
  for (const L of labels) {
    const flip = Math.abs(ndiff(L.r + st.th)) > 90;
    if (flip !== L.f) { L.f = flip; L.el.setAttribute('transform', `rotate(${L.r + (flip ? 180 : 0)} ${L.x} ${L.y})`); }
  }
  const dr = Math.min(8, 4 / st.k);
  if (Math.abs(dr - dotR) > dotR * .08) { dotR = dr; for (const d of dots) d.setAttribute('r', (d.classList.contains('moon') ? 1.25 : 1) * dr); }
  paintHub(cy);
}
const draw = () => { if (!queued) { queued = true; requestAnimationFrame(render); } };

// ---------------------------------------------------------------- hub and top readout
const fmt = (dn, o) => new Date(dn * DAY).toLocaleDateString('en-GB', { timeZone: 'UTC', ...o });
function unitName(lv, dn) {
  const t = ymd(dn);
  if (lv === 'day') return fmt(dn, { weekday: 'long' });
  if (lv === 'week') { const w = weekNo(dn); return `Week ${w.n}`; }
  if (lv === 'month') return `${MONTHS[t.m]}`;
  if (lv === 'season') return seasonAt(turnOf(dn) + .5 / 365).s.name;
  return String(t.y);
}
function paintHub(cy) {
  const dn = selDn, key = level + dn + (cy > 70);
  const T = turnOf(dn); $('selday').setAttribute('d', sector(R.dayIn, R.rim, angT(T), angT(turnOf(dn + 1))));
  if (key === hubKey) return; hubKey = key;
  const t = ymd(dn);
  $('h1').textContent = WD[t.wd]; $('h2').textContent = t.d; $('h3').textContent = MONTHS[t.m]; $('h4').textContent = t.y;
  $('h5').textContent = level === 'year' ? '' : level === 'day' ? (holOf(dn) ? holOf(dn)[0] : '') : unitName(level, dn);
  const top = $('top');
  top.textContent = `${fmt(dn, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })}${level !== 'day' && level !== 'year' ? '  ·  ' + unitName(level, dn) : ''}`;
  top.classList.toggle('show', cy < 70);
  paintPanel();
}

// ---------------------------------------------------------------- motion
function animateTo(k, th, ms = 380) {
  stop();
  const k0 = st.k, th0 = st.th, t0 = performance.now();
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) ms = 1;
  const step = now => {
    const p = Math.min(1, (now - t0) / ms), e = 1 - Math.pow(1 - p, 3);
    st.k = k0 * Math.pow(k / k0, e); st.th = th0 + (th - th0) * e;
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
  animateTo(kOf(lv), th, ms);
}
const step = n => goTo(level, addUnits(selDn, level, n), 300);
function zoomStep(n) { const i = Math.max(0, Math.min(4, LEVELS.indexOf(level) + n)); goTo(LEVELS[i], level === 'year' ? (ymd(selDn).y === ymd(curDn()).y ? selDn : curDn()) : selDn); }
function nearestLevel() {
  let best = level, bd = 1e9;
  for (const lv of LEVELS) { const d = Math.abs(Math.log(st.k / kOf(lv))); if (d < bd) { bd = d; best = lv; } }
  return best;
}

// ---------------------------------------------------------------- gestures: sideways = time, up/down = zoom
let g = null;
function onDown(e) {
  if (e.target.closest('button,select,input,label,a') && !e.target.closest('[data-dn]')) return;
  if (g) return;
  stop();
  e.currentTarget.setPointerCapture(e.pointerId);
  g = { id: e.pointerId, x0: e.clientX, y0: e.clientY, t0: performance.now(), mode: 'tap', k0: st.k, th0: st.th, T0: curT(), lv0: level, src: e.currentTarget, target: e.target, hist: [] };
}
function onMove(e) {
  if (!g || e.pointerId !== g.id) return;
  const dx = e.clientX - g.x0, dy = e.clientY - g.y0;
  if (g.mode === 'tap' && Math.hypot(dx, dy) > 10) g.mode = Math.abs(dx) > Math.abs(dy) ? 'time' : 'zoom';
  if (g.mode === 'time') {
    st.th = g.th0 - dx / (st.k * 950) * 180 / Math.PI;
    g.hist.push([performance.now(), st.th]); if (g.hist.length > 6) g.hist.shift();
    draw();
  } else if (g.mode === 'zoom') {
    st.k = Math.max(kOf('year') * .8, Math.min(kOf('day') * 1.25, g.k0 * Math.exp(dy * .009)));
    draw();
  }
}
function onUp(e) {
  if (!g || e.pointerId !== g.id) return;
  const G = g; g = null;
  const dx = e.clientX - G.x0, dy = e.clientY - G.y0;
  if (G.mode === 'tap') return performance.now() - G.t0 < 450 && tap(e.clientX, e.clientY, G.src, G.target);
  if (G.mode === 'zoom') {
    let lv = nearestLevel();
    if (lv === G.lv0 && Math.abs(dy) > 28) lv = LEVELS[Math.max(0, Math.min(4, LEVELS.indexOf(lv) + (dy > 0 ? -1 : 1)))];
    const dn = G.lv0 === 'year' ? (ymd(selDn).y === ymd(curDn()).y ? selDn : curDn()) : selDn;
    return goTo(lv, dn);
  }
  // time: follow the throw, then snap to the level's unit; a short flick moves at least one unit
  const h = G.hist, n = h.length;
  let v = 0;
  if (n > 1 && performance.now() - h[n - 1][0] < 90) v = (h[n - 1][1] - h[0][1]) / Math.max(16, h[n - 1][0] - h[0][0]);
  const thEnd = st.th + v * 220, Tend = -thEnd / (set.dir * 360);
  let dn = level === 'year' ? dnOf(2000 + Math.round(Tend), ymd(selDn).m, Math.min(ymd(selDn).d, 28)) : dnFromTurn(Tend + 1e-9);
  const dir = Math.sign(Tend - G.T0);
  if (unitOf(level, dn)[0] === unitOf(level, selDn)[0] && Math.abs(dx) > 30) dn = addUnits(selDn, level, dir);
  else if (level !== 'year' && level !== 'day') dn = clampInto(dn);
  goTo(level, dn, 340);
}
// keep the weekday / day-of-month of the selected date when landing in a new unit
function clampInto(dn) {
  const [a, b] = unitOf(level, dn), s = dnFromTurn(a + 1e-9), e = dnFromTurn(b - 1e-9);
  const off = selDn - dnFromTurn(unitOf(level, selDn)[0] + 1e-9);
  return Math.min(e, s + Math.max(0, off));
}
for (const el of [S, $('panel')]) {
  el.addEventListener('pointerdown', onDown);
  el.addEventListener('pointermove', onMove);
  el.addEventListener('pointerup', onUp);
  el.addEventListener('pointercancel', onUp);
}
document.addEventListener('gesturestart', e => e.preventDefault());
document.addEventListener('touchmove', e => { if (!e.target.closest('#settings')) e.preventDefault(); }, { passive: false });

function tap(x, y, src, target) {
  if (src.id === 'panel') { const t = target.closest('[data-dn]'); if (t) goTo(t.dataset.lv || 'day', +t.dataset.dn); return; }
  const { r, T } = toWheel(x, y), dn = dnFromTurn(T + 1e-9);
  if (r > 1060) return;
  const lv = r >= R.dayIn ? 'day' : r >= R.weekIn ? 'week' : r >= R.monthIn ? 'month' : r >= R.seasonIn ? 'season' : 'year';
  goTo(lv, lv === 'year' ? dnOf(ymd(selDn).y, ymd(selDn).m, ymd(selDn).d) : dn);
  if (lv !== 'year') showPanel(true);
}

// trackpad / mouse: horizontal scroll = time, vertical = zoom
let wAcc = 0, wTimer = null, wMode = null;
S.addEventListener('wheel', e => {
  e.preventDefault(); stop();
  const horiz = Math.abs(e.deltaX) > Math.abs(e.deltaY) || e.shiftKey;
  const d = horiz ? (e.deltaX || e.deltaY) : e.deltaY;
  if (!wMode) wMode = horiz ? 'time' : 'zoom';
  if (wMode === 'time') { st.th -= d / (st.k * 950) * 180 / Math.PI * .6; }
  else { wAcc += d; st.k = Math.max(kOf('year') * .8, Math.min(kOf('day') * 1.25, st.k * Math.exp(-d * .004))); }
  draw();
  clearTimeout(wTimer);
  wTimer = setTimeout(() => {
    const m = wMode; wMode = null;
    if (m === 'zoom') { let lv = nearestLevel(); if (lv === level && Math.abs(wAcc) > 40) lv = LEVELS[Math.max(0, Math.min(4, LEVELS.indexOf(lv) + (wAcc > 0 ? 1 : -1)))]; wAcc = 0; goTo(lv, selDn); }
    else { const dn = level === 'year' ? dnOf(2000 + Math.round(curT()), ymd(selDn).m, Math.min(ymd(selDn).d, 28)) : dnFromTurn(curT() + 1e-9); goTo(level, unitOf(level, dn)[0] === unitOf(level, selDn)[0] ? selDn : (level === 'day' || level === 'year' ? dn : clampInto(dn))); }
  }, 180);
}, { passive: false });
$('panel').addEventListener('wheel', e => S.dispatchEvent(new WheelEvent('wheel', e)), { passive: true });

addEventListener('keydown', e => {
  if (e.target.closest('select,input')) return;
  if (e.key === 'Escape') { closeSettings(); showPanel(false); }
  if (e.key === 'ArrowRight') step(1);
  if (e.key === 'ArrowLeft') step(-1);
  if (e.key === 'ArrowUp') zoomStep(1);
  if (e.key === 'ArrowDown') zoomStep(-1);
  if (e.key === 't') goTo(level, todayDn(), 600);
  if (e.key === 'p' || e.key === '+') showPanel();
});

// ---------------------------------------------------------------- buttons
$('today').addEventListener('click', () => goTo(level, todayDn(), 600));
$('more').addEventListener('click', () => showPanel());
$('gear').addEventListener('click', openSettings);
function showPanel(on) {
  const p = $('panel'), open = on ?? p.classList.contains('hidden');
  p.classList.toggle('hidden', !open); $('more').classList.toggle('on', open);
  $('more').setAttribute('aria-expanded', open);
  if (open) paintPanel();
}

// ---------------------------------------------------------------- detail panel (follows the zoom level)
const hm = mins => `${Math.floor(mins / 60)} h ${String(mins % 60).padStart(2, '0')}`;
const short = { day: 'numeric', month: 'short' };
const link = (dn, txt, lv = 'day') => `<button class="lk" data-dn="${dn}" data-lv="${lv}">${esc(txt)}</button>`;
function workdays(a, b) { let n = 0; for (let d = a; d < b; d++) { const h = holOf(d); if (ymd(d).wd < 5 && !(h && h[2])) n++; } return n; }
function evRows(a, b, max = 4) {
  const rows = [];
  for (let d = a; d < b; d++) for (const e of eventsOn(d)) rows.push(`<li><span class="k">${b - a > 1 ? fmt(d, short) : (e.allDay ? 'All day' : hhmm(e.s))}</span><span><i class="sw" style="background:${esc(e.color || 'var(--accent)')}"></i>${esc(e.title)}</span></li>`);
  if (!rows.length) return '';
  return `<h3>Events</h3><ul>${rows.slice(0, max).join('')}${rows.length > max ? `<li class="more">and ${rows.length - max} more</li>` : ''}</ul>`;
}
function holRows(a, b) {
  const r = []; for (let d = a; d < b; d++) { const h = holOf(d); if (h) r.push(`<li><span class="k">${fmt(d, short)}</span><span class="t"><span class="hol">${esc(h[0])}</span> · ${esc(h[1])}</span></li>`); }
  return r.length ? `<h3>Holidays</h3><ul>${r.join('')}</ul>` : '';
}
function paintPanel() {
  const p = $('panel');
  if (p.classList.contains('hidden')) return;
  const dn = selDn, t = ymd(dn), pl = esc(place().name);
  let h = '';
  if (level === 'day') {
    const s = sunOn(dn), prev = sunOn(dn - 1), mo = moonOn(dn), w = weekNo(dn), hol = holOf(dn), se = seasonAt(turnOf(dn) + .5 / 365);
    const y0 = dnOf(t.y, 0, 1), n = yearLen(t.y), off = utcOffsetH(dn), off0 = utcOffsetH(dn - 1);
    h = `<h2>${fmt(dn, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</h2>
      <p class="sub">Day ${dn - y0 + 1} of ${n} · ${link(dn, 'Week ' + w.n, 'week')} · ${link(dn, se.s.name, 'season')}</p>
      ${hol ? `<p class="hol">${esc(hol[0])} · ${esc(hol[1])}</p>` : ''}${off !== off0 ? `<p>${off > off0 ? 'Clocks go forward an hour today' : 'Clocks go back an hour today'}</p>` : ''}
      <dl><dt>Sun</dt><dd>${hhmm(s.rise)} – ${hhmm(s.set)} in ${pl}</dd>
      <dt>Daylight</dt><dd>${hm(s.len)} (${s.len >= prev.len ? '+' : '−'}${Math.abs(s.len - prev.len)} min)</dd>
      <dt>Moon</dt><dd>${mo.ev ? `${PHASE[mo.ev.q]} at ${hhmm(mo.ev.ms)}` : `${mo.name}, ${mo.illum}% lit`}</dd></dl>${evRows(dn, dn + 1)}`;
  } else if (level === 'week') {
    const s = weekStartDn(dn), w = weekNo(dn);
    let rows = '';
    for (let d = s; d < s + 7; d++) {
      const hol = holOf(d), ev = eventsOn(d);
      rows += `<li class="${d === selDn ? 'cur' : ''}"><span class="k">${link(d, fmt(d, { weekday: 'short', day: 'numeric' }))}</span><span>${hol ? `<span class="hol">${esc(hol[0])}</span> ` : ''}${ev.slice(0, 2).map(e => esc(e.title)).join(' · ')}${ev.length > 2 ? ` +${ev.length - 2}` : ''}</span></li>`;
    }
    h = `<h2>Week ${w.n}, ${w.y}</h2><p class="sub">${fmt(s, short)} – ${fmt(s + 6, { day: 'numeric', month: 'short', year: 'numeric' })} · ${workdays(s, s + 7)} working days</p><ul class="days">${rows}</ul>`;
  } else if (level === 'month') {
    const s = dnOf(t.y, t.m, 1), e = dnOf(t.y, t.m + 1, 1);
    const hd = set.weekStart === 'sun' ? ['S', 'M', 'T', 'W', 'T', 'F', 'S'] : ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
    let grid = hd.map(x => `<span>${x}</span>`).join('') + '<span></span>'.repeat((ymd(s).wd - wsIdx() + 7) % 7);
    for (let d = s; d < e; d++) grid += `<button data-dn="${d}" data-lv="day" class="${ymd(d).wd > 4 ? 'we' : ''}${holOf(d) ? ' h' : ''}${eventsOn(d).length ? ' ev' : ''}${d === selDn ? ' cur' : ''}${d === todayDn() ? ' td' : ''}">${ymd(d).d}</button>`;
    const sa = sunOn(s), sb = sunOn(e - 1);
    h = `<h2>${MONTHS[t.m]} ${t.y}</h2><p class="sub">${e - s} days · ${workdays(s, e)} working days · daylight ${hm(sa.len)} → ${hm(sb.len)}</p><div class="grid">${grid}</div>${holRows(s, e)}`;
  } else if (level === 'season') {
    const se = seasonAt(turnOf(dn) + .5 / 365), a = dnFromTurn(se.s.T), b = dnFromTurn(se.e.T);
    const when = x => x.ms ? `${fmt(dnFromTurn(x.T), { day: 'numeric', month: 'short', year: 'numeric' })}, ${hhmm(x.ms)}` : fmt(x.dn, { day: 'numeric', month: 'short', year: 'numeric' });
    const len = (se.e.T - se.s.T) * 365.2425;
    h = `<h2>${se.s.name} ${ymd(a + 10).y}</h2><p class="sub">${when(se.s)} → ${when(se.e)}</p>
      <dl><dt>Length</dt><dd>${Math.floor(len)} days ${Math.round((len % 1) * 24)} h</dd><dt>Working days</dt><dd>${workdays(a, b)}</dd>
      <dt>Daylight</dt><dd>${hm(sunOn(a).len)} → ${hm(sunOn(b).len)}</dd>
      <dt>Full moons</dt><dd>${phasesBetween(a, b).filter(p => p.q === 2).length}</dd></dl>${holRows(a, b)}`;
  } else {
    const s = dnOf(t.y, 0, 1), e = dnOf(t.y + 1, 0, 1);
    let mx = s, mn = s;
    for (let d = s; d < e; d += 1) { const l = sunOn(d).len; if (l > sunOn(mx).len) mx = d; if (l < sunOn(mn).len) mn = d; }
    const nh = Object.values(holidays(t.y)).filter(x => x[2]).length;
    h = `<h2>${t.y}</h2><p class="sub">${e - s} days · ${WD[ymd(s).wd]} to ${WD[ymd(e - 1).wd]}</p>
      <dl><dt>Working days</dt><dd>${workdays(s, e)}</dd><dt>Holidays</dt><dd>${nh} national</dd>
      <dt>Longest day</dt><dd>${link(mx, fmt(mx, short))} · ${hm(sunOn(mx).len)}</dd><dt>Shortest day</dt><dd>${link(mn, fmt(mn, short))} · ${hm(sunOn(mn).len)}</dd></dl>
      <div class="mgrid">${MONTHS.map((m, i) => link(dnOf(t.y, i, 1), m.slice(0, 3), 'month')).join('')}</div>`;
  }
  p.innerHTML = `<div class="pin">${h}</div>`;
}

// ---------------------------------------------------------------- settings
function openSettings() {
  const opt = (k, v, txt) => `<option value="${v}"${String(set[k]) === String(v) ? ' selected' : ''}>${txt}</option>`;
  const sel = (k, label, opts) => `<label class="row"><span>${label}</span><select data-k="${k}">${opts.map(([v, t]) => opt(k, v, t)).join('')}</select></label>`;
  const chk = (k, label) => `<label class="row"><span>${label}</span><input type="checkbox" data-k="${k}"${set[k] ? ' checked' : ''}></label>`;
  const cals = calendars.map(c => `<label class="row"><span><i class="sw" style="background:${esc(c.color || 'var(--accent)')}"></i>${esc(c.name)}</span><input type="checkbox" data-cal="${esc(c.id)}"${set.hiddenCals.includes(c.id) ? '' : ' checked'}></label>`).join('');
  $('settings').innerHTML = `<div class="sbar"><h2>Settings</h2><button class="x" aria-label="Close">✕</button></div>
    <h3>Calendar</h3>
    ${sel('weekStart', 'Week starts on', [['mon', 'Monday (ISO weeks)'], ['sun', 'Sunday']])}
    ${sel('dir', 'Dates run', [[-1, 'Anticlockwise'], [1, 'Clockwise']])}
    ${sel('seasons', 'Seasons', [['astro', 'Astronomical'], ['meteo', 'Meteorological']])}
    ${sel('holidays', 'Holidays', [['pt', 'Portugal'], ['pt-lisbon', 'Portugal + Lisbon'], ['pt-porto', 'Portugal + Porto'], ['none', 'None']])}
    ${sel('place', 'Sun times for', Object.entries(PLACES).map(([k, v]) => [k, v.name]))}
    <h3>Wheel</h3>
    ${chk('moon', 'Moon phases')}${chk('weekend', 'Shade weekends')}
    ${sel('theme', 'Appearance', [['auto', 'Match device'], ['light', 'Light'], ['dark', 'Dark']])}
    <h3>iCloud calendars</h3>
    <p class="status" id="evstatus">${esc(evStatus)}</p>
    ${sel('refresh', 'Refresh', [[15, 'Every 15 minutes'], [60, 'Every hour'], [0, 'Only by hand']])}
    ${cals}<button class="wide" id="syncnow"${CFG.api ? '' : ' disabled'}>Refresh now</button>`;
  $('settings').classList.remove('hidden');
  $('settings').querySelector('.x').onclick = closeSettings;
  $('syncnow').onclick = () => syncEvents(true);
  $('settings').querySelectorAll('[data-k]').forEach(el => el.addEventListener('change', () => {
    const k = el.dataset.k;
    set[k] = el.type === 'checkbox' ? el.checked : (typeof DEFAULTS[k] === 'number' ? +el.value : el.value);
    if (k === 'dir') { const T = curT(); st.th = -set.dir * 360 * T; }
    applyTheme(); saveSettings(); built = null; hubKey = ''; scheduleSync(); goTo(level, selDn, 1);
  }));
  $('settings').querySelectorAll('[data-cal]').forEach(el => el.addEventListener('change', () => {
    const id = el.dataset.cal; set.hiddenCals = set.hiddenCals.filter(x => x !== id); if (!el.checked) set.hiddenCals.push(id);
    saveSettings(); built = null; draw(); paintPanel();
  }));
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
  st.k = kOf(level); st.th = thOf(snapTurn(level, selDn));
  render(); scheduleSync(); syncEvents(true);
}
addEventListener('resize', () => { measure(); st.k = kOf(level); hubKey = ''; render(); });
start();
window.wheelState = () => ({ level, selDn, T: curT() });
