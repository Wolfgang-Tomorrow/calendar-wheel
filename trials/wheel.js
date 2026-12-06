// Interaction layer for the calendar wheel. Wheel coordinates: rim radius 1000,
// angle 0 at the bottom, increasing clockwise on screen. The wheel group is drawn
// with translate(tx,ty) scale(k) rotate(th).
const $ = id => document.getElementById(id);
const S = $('stage'), WG = $('wheel'), HUB = $('hub'), SEL = $('sel'), CUR = $('cursor'), CAP = $('cursorcap');
const N = DATA.n, PSI = CFG.psi, SG = CFG.dir, R = CFG.radii, D = DATA.days;
document.body.classList.add('sheet-' + CFG.sheet);

const LEVELS = ['week', 'month', 'season', 'year'];
const SPAN = { week: 7 * 360 / N, month: 30, season: 90 };
const RIN = { week: R.weekIn - 12, month: R.monthIn - 12, season: R.seasonIn - 12 };
const UNITS = {
  day: D.map((d, i) => [i, i + 1]),
  week: DATA.weeks.map(w => [w.s, w.e]),
  month: DATA.months.map(m => [m.s, m.e]),
  season: DATA.seasons.map(s => [s.s, s.e]),
};
const STEP = CFG.snap === 'same'
  ? { week: 'week', month: 'month', season: 'season', year: null }
  : { week: 'day', month: 'week', season: 'month', year: null };

const st = { k: .2, tx: 0, ty: 0, th: 0 };
let level = 'year', sel = null, anim = null;

// ---------------------------------------------------------------- geometry
const rad = a => a * Math.PI / 180;
const dir = a => [-Math.sin(rad(a)), Math.cos(rad(a))];
const norm = a => ((a % 360) + 360) % 360;
const ndiff = a => { a = norm(a); return a > 180 ? a - 360 : a; };
const dayAng = x => SG * x / N * 360;
const angDay = a => norm(SG * a) / 360 * N;
function sector(r0, r1, a0, a1) {
  if (a1 < a0) [a0, a1] = [a1, a0];
  const L = a1 - a0 > 180 ? 1 : 0, p = (r, a) => dir(a).map(v => (v * r).toFixed(1)).join(',');
  return `M${p(r1, a0)}A${r1},${r1} 0 ${L} 1 ${p(r1, a1)}L${p(r0, a1)}A${r0},${r0} 0 ${L} 0 ${p(r0, a0)}Z`;
}
function avail() {
  const top = document.querySelector('header').getBoundingClientRect().bottom;
  const bot = document.querySelector('nav').getBoundingClientRect().top;
  return { x: 10, y: top + 6, w: innerWidth - 20, h: bot - top - 12 };
}
function fit(lv, phic) {
  const av = avail();
  if (lv === 'year') {
    const k = Math.min(av.w, av.h) / (2 * 1045);
    return { k, tx: av.x + av.w / 2, ty: av.y + av.h / 2, th: 0 };
  }
  const span = SPAN[lv], r0 = RIN[lv], r1 = 1035;
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  for (let i = 0; i <= 24; i++) {
    const [dx, dy] = dir(PSI - span / 2 + span * i / 24);
    for (const r of [r0, r1]) {
      x0 = Math.min(x0, dx * r); x1 = Math.max(x1, dx * r);
      y0 = Math.min(y0, dy * r); y1 = Math.max(y1, dy * r);
    }
  }
  const k = Math.min(av.w / (x1 - x0), av.h / (y1 - y0));
  return { k, tx: av.x + av.w / 2 - k * (x0 + x1) / 2, ty: av.y + av.h / 2 - k * (y0 + y1) / 2, th: PSI - phic };
}
// angle (wheel coords) and radius under a screen point
function toWheel(x, y) {
  const vx = (x - st.tx) / st.k, vy = (y - st.ty) / st.k;
  const r = Math.hypot(vx, vy);
  return { r, a: norm(Math.atan2(-vx, vy) * 180 / Math.PI - st.th) };
}
const screenAng = (x, y) => Math.atan2(-(x - st.tx), y - st.ty) * 180 / Math.PI;
const cursorDay = (th = st.th) => Math.min(N - 1, Math.floor(angDay(PSI - th)));
function unitAt(type, x) {
  const u = UNITS[type];
  for (let i = 0; i < u.length; i++) if (x >= u[i][0] && x < u[i][1]) return i;
  return x < u[0][0] ? 0 : u.length - 1;
}
const unitCentre = (type, i) => dayAng((UNITS[type][i][0] + UNITS[type][i][1]) / 2);

// ---------------------------------------------------------------- render
const labels = [...WG.querySelectorAll('text[data-r]')].map(el => ({
  el, r: +el.dataset.r, x: el.getAttribute('x'), y: el.getAttribute('y'), f: false }));
const MOONS = [...WG.querySelectorAll('.moon')];
let moonR = 7, lodKey = '', roKey = '', queued = false;
function render() {
  queued = false;
  WG.setAttribute('transform', `translate(${st.tx} ${st.ty}) scale(${st.k}) rotate(${st.th})`);
  HUB.setAttribute('transform', `rotate(${-st.th})`);
  const [dx, dy] = dir(PSI), a = st.k * (R.seasonIn), b = st.k * 1050;
  CUR.setAttribute('x1', st.tx + dx * a); CUR.setAttribute('y1', st.ty + dy * a);
  CUR.setAttribute('x2', st.tx + dx * b); CUR.setAttribute('y2', st.ty + dy * b);
  CAP.setAttribute('cx', st.tx + dx * b); CAP.setAttribute('cy', st.ty + dy * b);
  // level of detail
  const pxDay = st.k * 2 * Math.PI * 948 / N;
  const key = (pxDay > 10 ? 'zd ' : '') + (pxDay > 22 ? 'zw ' : '') + (st.k * 100 > 30 ? 'zk ' : '') + (st.k > .42 ? 'zm' : '');
  if (key !== lodKey) { S.setAttribute('class', key); lodKey = key; }
  // keep labels upright
  for (const L of labels) {
    const s = ndiff(L.r + st.th), flip = Math.abs(s) > 90;
    if (flip !== L.f) { L.f = flip; L.el.setAttribute('transform', `rotate(${L.r + (flip ? 180 : 0)} ${L.x} ${L.y})`); }
  }
  const mr = Math.min(9, 5.5 / st.k);
  if (Math.abs(mr - moonR) / moonR > .08) { moonR = mr; for (const c of MOONS) c.setAttribute('r', mr.toFixed(1)); }
  readout();
}
const draw = () => { if (!queued) { queued = true; requestAnimationFrame(render); } };

const fmt = (iso, o) => new Date(iso + 'T12:00:00').toLocaleDateString('en-GB', o);
const short = { day: 'numeric', month: 'short' };
function readout() {
  const i = cursorDay(), d = D[i];
  const k = level + i;
  if (k === roKey) return; roKey = k;
  const w = DATA.weeks[unitAt('week', i)], m = DATA.months[d.m], s = DATA.seasons[unitAt('season', i)];
  let t1 = String(DATA.year);
  if (level === 'week') t1 = `Week ${w.iw}  ·  ${fmt(w.mon, short)} – ${fmt(w.sun, short)}`;
  if (level === 'month') t1 = `${m.name} ${DATA.year}`;
  if (level === 'season') t1 = `${s.name} ${DATA.year}`;
  $('ro1').textContent = t1;
  $('ro2').textContent = level === 'year' ? 'Pinch to zoom · drag to turn · tap for detail'
    : fmt(d.iso, { weekday: 'long', day: 'numeric', month: 'long' }) + `  ·  week ${d.iw}  ·  ${s.name.toLowerCase()}`;
  for (const b of document.querySelectorAll('nav [data-lv]')) b.classList.toggle('on', b.dataset.lv === level);
  $('prev').disabled = $('next').disabled = level === 'year';
}

// ---------------------------------------------------------------- animation
function animateTo(t, ms = 420) {
  stop();
  const f = { ...st }, t0 = performance.now();
  t = { ...t, th: f.th + ndiff(t.th - f.th) };
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) ms = 1;
  const step = now => {
    const p = Math.min(1, (now - t0) / ms), e = 1 - Math.pow(1 - p, 3);
    st.k = f.k * Math.pow(t.k / f.k, e);
    st.tx = f.tx + (t.tx - f.tx) * e; st.ty = f.ty + (t.ty - f.ty) * e; st.th = f.th + (t.th - f.th) * e;
    render();
    anim = p < 1 ? requestAnimationFrame(step) : null;
  };
  anim = requestAnimationFrame(step);
}
function stop() { if (anim) cancelAnimationFrame(anim); anim = null; }

// go to a level, centring the unit around day x (fractional day index)
function goLevel(lv, x) {
  level = lv; roKey = '';
  if (lv === 'year') return animateTo(fit('year'));
  const type = STEP[lv], i = unitAt(type, x);
  animateTo(fit(lv, unitCentre(type, i)));
}
function snapRotation(thEnd) {
  if (level === 'year') return animateTo({ ...st, th: thEnd }, 380);
  goLevel(level, cursorDay(thEnd) + .5);
}
function nearestLevel() {
  let best = 'year', bd = 1e9;
  for (const lv of LEVELS) {
    const d = Math.abs(Math.log(st.k / fit(lv, 0).k));
    if (d < bd) { bd = d; best = lv; }
  }
  return best;
}
function stepBy(n) {
  if (level === 'year') return;
  const type = STEP[level], u = UNITS[type];
  const i = (unitAt(type, cursorDay() + .5) + n + u.length) % u.length;
  roKey = '';
  animateTo(fit(level, unitCentre(type, i)), 360);
}

// ---------------------------------------------------------------- gestures
const ptrs = new Map();
let g = null;
const mid = () => { const p = [...ptrs.values()]; return [(p[0].x + p[1].x) / 2, (p[0].y + p[1].y) / 2]; };
const span2 = () => { const p = [...ptrs.values()]; return Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y); };
const twist = () => { const p = [...ptrs.values()]; return Math.atan2(p[1].y - p[0].y, p[1].x - p[0].x) * 180 / Math.PI; };

S.addEventListener('pointerdown', e => {
  S.setPointerCapture(e.pointerId);
  ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
  stop();
  if (ptrs.size === 1) g = { t: 'tap', x0: e.clientX, y0: e.clientY, t0: performance.now(), last: screenAng(e.clientX, e.clientY), hist: [] };
  else if (ptrs.size === 2) {
    const [mx, my] = mid();
    g = { t: 'pinch', d0: span2(), a0: twist(), m0: [mx, my], s0: { ...st }, focus: toWheel(mx, my).a };
  }
});
S.addEventListener('pointermove', e => {
  if (!ptrs.has(e.pointerId) || !g) return;
  ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (g.t === 'tap' && Math.hypot(e.clientX - g.x0, e.clientY - g.y0) > 8) g.t = 'drag';
  if (g.t === 'drag') {
    const a = screenAng(e.clientX, e.clientY);
    st.th += ndiff(a - g.last); g.last = a;
    g.hist.push([performance.now(), st.th]); if (g.hist.length > 6) g.hist.shift();
    draw();
  } else if (g.t === 'pinch' && ptrs.size === 2) {
    const [mx, my] = mid(), s0 = g.s0;
    const kMin = fit('year').k * .75, kMax = fit('week', 0).k * 1.8;
    const s = Math.max(kMin / s0.k, Math.min(kMax / s0.k, span2() / g.d0));
    const da = ndiff(twist() - g.a0), c = Math.cos(rad(da)), sn = Math.sin(rad(da));
    const vx = s0.tx - g.m0[0], vy = s0.ty - g.m0[1];
    st.k = s0.k * s; st.th = s0.th + da;
    st.tx = mx + s * (c * vx - sn * vy); st.ty = my + s * (sn * vx + c * vy);
    draw();
  }
});
function endPointer(e) {
  if (!ptrs.has(e.pointerId)) return;
  ptrs.delete(e.pointerId);
  if (!g) return;
  if (g.t === 'pinch') {
    finishZoom(g.focus);
    g = { t: 'none' };
    return;
  }
  if (ptrs.size || g.t === 'none') { if (!ptrs.size) g = null; return; }
  if (g.t === 'tap' && performance.now() - g.t0 < 400) tap(g.x0, g.y0);
  else if (g.t === 'drag') {
    const h = g.hist, n = h.length;
    let v = 0;
    if (n > 1 && performance.now() - h[n - 1][0] < 80) v = (h[n - 1][1] - h[0][1]) / Math.max(16, h[n - 1][0] - h[0][0]);
    snapRotation(st.th + v * 260);
  }
  g = null;
}
S.addEventListener('pointerup', endPointer);
S.addEventListener('pointercancel', endPointer);
document.addEventListener('gesturestart', e => e.preventDefault());

function finishZoom(focusAng) {
  const lv = nearestLevel();
  const finer = LEVELS.indexOf(lv) < LEVELS.indexOf(level);
  level = lv; roKey = '';
  const x = finer && focusAng != null ? angDay(focusAng) : cursorDay() + .5;
  goLevel(lv, x);
}

// trackpad / mouse wheel (Mac): scroll turns the wheel, pinch (ctrl+wheel) zooms
let wheelTimer = null, wheelFocus = null;
S.addEventListener('wheel', e => {
  e.preventDefault(); stop();
  if (e.ctrlKey) {
    const s = Math.exp(-e.deltaY * .012);
    wheelFocus = toWheel(e.clientX, e.clientY).a;
    st.tx = e.clientX + (st.tx - e.clientX) * s; st.ty = e.clientY + (st.ty - e.clientY) * s; st.k *= s;
    draw();
    clearTimeout(wheelTimer); wheelTimer = setTimeout(() => finishZoom(wheelFocus), 220);
  } else {
    const d = Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
    st.th -= SG * d / (st.k * 950) * 180 / Math.PI;
    draw();
    clearTimeout(wheelTimer); wheelTimer = setTimeout(() => snapRotation(st.th), 160);
  }
}, { passive: false });

addEventListener('keydown', e => {
  if (e.key === 'Escape') return closeSheet();
  if (['ArrowRight', 'ArrowDown'].includes(e.key)) stepBy(1);
  if (['ArrowLeft', 'ArrowUp'].includes(e.key)) stepBy(-1);
  const li = LEVELS.indexOf(level);
  if ((e.key === '+' || e.key === '=') && li > 0) goLevel(LEVELS[li - 1], cursorDay() + .5);
  if (e.key === '-' && li < 3) goLevel(LEVELS[li + 1], cursorDay() + .5);
});
document.querySelectorAll('nav [data-lv]').forEach(b => b.addEventListener('click', () => {
  const x = sel && sel.type !== 'year' ? selCentre(sel) : cursorDay() + .5;
  goLevel(b.dataset.lv, x);
}));
$('prev').addEventListener('click', () => stepBy(-1));
$('next').addEventListener('click', () => stepBy(1));

// ---------------------------------------------------------------- selection and detail
function tap(x, y) {
  const { r, a } = toWheel(x, y), dx = angDay(a), i = Math.min(N - 1, Math.floor(dx));
  if (r > 1070) return closeSheet();
  if (r >= R.dayIn) return select('day', i);
  if (r >= R.weekIn) return select('week', unitAt('week', dx));
  if (r >= R.monthIn) return select('month', D[i].m);
  if (r >= R.seasonIn) return select('season', unitAt('season', dx));
  select('year', 0);
}
function selCentre(s) {
  if (s.type === 'day') return s.i + .5;
  const u = UNITS[s.type][s.i]; return (u[0] + u[1]) / 2;
}
const RING = { day: [R.dayIn, R.rim], week: [R.weekIn, R.dayIn], month: [R.monthIn, R.weekIn], season: [R.seasonIn, R.monthIn] };
function select(type, i, move) {
  sel = { type, i };
  if (type === 'year') SEL.setAttribute('d', `M0,-${R.seasonIn}A${R.seasonIn},${R.seasonIn} 0 1 1 0,${R.seasonIn}A${R.seasonIn},${R.seasonIn} 0 1 1 0,-${R.seasonIn}Z`);
  else { const u = UNITS[type][i]; SEL.setAttribute('d', sector(RING[type][0], RING[type][1], dayAng(u[0]), dayAng(u[1]))); }
  openSheet(detail(type, i));
  if (move && level !== 'year') {
    const t = STEP[level], j = unitAt(t, selCentre(sel));
    animateTo(fit(level, unitCentre(t, j)), 380);
  }
}
const sheet = $('sheet');
function openSheet(html) {
  sheet.innerHTML = html; sheet.classList.remove('hidden'); sheet.scrollTop = 0;
  sheet.querySelectorAll('[data-go]').forEach(b => b.addEventListener('click', () => {
    const [t, i] = b.dataset.go.split(':'); select(t, +i, true);
  }));
  sheet.querySelector('.x').addEventListener('click', closeSheet);
}
function closeSheet() { sheet.classList.add('hidden'); SEL.setAttribute('d', ''); sel = null; }

const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const hm = mins => `${Math.floor(mins / 60)} h ${String(mins % 60).padStart(2, '0')} min`;
const WD = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const go = (t, i, txt) => `<button class="lk" data-go="${t}:${i}">${esc(txt)}</button>`;
function moonName(age) {
  const n = ['New moon', 'Waxing crescent', 'First quarter', 'Waxing gibbous', 'Full moon', 'Waning gibbous', 'Last quarter', 'Waning crescent'];
  return n[Math.round(age * 8) % 8];
}
function head(title, sub, type, i) {
  const nav = type === 'year' ? '' : `<button aria-label="Previous" data-go="${type}:${(i - 1 + UNITS[type].length) % UNITS[type].length}">‹</button><button aria-label="Next" data-go="${type}:${(i + 1) % UNITS[type].length}">›</button>`;
  return `<div class="bar"><h2>${esc(title)}</h2>${nav}<button class="x" aria-label="Close">✕</button></div><p class="sub">${sub}</p>`;
}
function workdays(a, b) { let n = 0; for (let i = a; i < b; i++) if (D[i].wd < 5 && !(D[i].hol && D[i].hol[2])) n++; return n; }
function holList(a, b) {
  const h = []; for (let i = a; i < b; i++) if (D[i].hol) h.push(`<li><span class="k">${fmt(D[i].iso, short)}</span><span>${go('day', i, D[i].hol[0])} · ${esc(D[i].hol[1])}</span></li>`);
  return h.length ? `<h3>Holidays (Portugal)</h3><ul>${h.join('')}</ul>` : '';
}
function moonList(a, b) {
  const h = []; for (let i = a; i < b; i++) if (D[i].phase) h.push(`<li><span class="k">${fmt(D[i].iso, short)}</span><span>${esc(D[i].phase[1])}, ${D[i].phase[2]}</span></li>`);
  return h.length ? `<h3>Moon</h3><ul>${h.join('')}</ul>` : '';
}

function detail(type, i) {
  const Y = DATA.year, place = esc(DATA.place);
  if (type === 'day') {
    const d = D[i], wk = unitAt('week', i), si = unitAt('season', i), s = DATA.seasons[si];
    const prev = i ? D[i].len - D[i - 1].len : null;
    const sFull = DATA.seasonsAll.find(x => i + .5 >= x.s_real && i + .5 < x.e_real);
    const sDay = Math.floor(i + .5 - sFull.s_real) + 1, sLen = Math.round(sFull.e_real - sFull.s_real);
    return head(fmt(d.iso, { weekday: 'long', day: 'numeric', month: 'long' }),
      `${Y} · day ${i + 1} of ${N} · ${N - i - 1} to go`, 'day', i) +
      `<dl>
        ${d.hol ? `<dt>Holiday</dt><dd class="hol">${esc(d.hol[0])} · ${esc(d.hol[1])}</dd>` : ''}
        ${d.dst ? `<dt>Clocks</dt><dd>${esc(d.dst)}</dd>` : ''}
        <dt>Week</dt><dd>${go('week', wk, `ISO week ${d.iw}${d.iy !== Y ? ' of ' + d.iy : ''}`)} · ${WD[d.wd]}</dd>
        <dt>Month</dt><dd>${go('month', d.m, DATA.months[d.m].name)} · day ${d.d} of ${DATA.months[d.m].e - DATA.months[d.m].s}</dd>
        <dt>Season</dt><dd>${go('season', si, s.name)} · day ${sDay} of ${sLen}</dd>
        <dt>Sunrise</dt><dd>${d.rise}</dd><dt>Sunset</dt><dd>${d.set}</dd>
        <dt>Daylight</dt><dd>${hm(d.len)}${prev !== null ? ` (${prev >= 0 ? '+' : '−'}${Math.abs(prev)} min)` : ''}</dd>
        <dt>Moon</dt><dd>${d.phase ? `${esc(d.phase[1])} at ${d.phase[2]}` : `${moonName(d.moon)}, ${d.illum}% lit`}</dd>
      </dl><p class="note">Sun times for ${place}, local time (UTC${d.utc ? '+' + d.utc : ''}). Moon from Meeus' algorithm.</p>`;
  }
  if (type === 'week') {
    const w = DATA.weeks[i], rows = [];
    for (let j = w.s; j < w.e; j++) {
      const d = D[j];
      rows.push(`<li><span class="k">${go('day', j, fmt(d.iso, { weekday: 'short', day: 'numeric', month: 'short' }))}</span><span>${d.rise}–${d.set}${d.hol ? ` · <span class="hol">${esc(d.hol[0])}</span>` : ''}${d.phase ? ` · ${esc(d.phase[1])}` : ''}</span></li>`);
    }
    const part = w.e - w.s < 7 ? `<p class="note">${7 - (w.e - w.s)} day(s) of this week fall in ${w.iy === Y ? Y + 1 : w.iy}.</p>` : '';
    return head(`Week ${w.iw}${w.iy !== Y ? ' of ' + w.iy : ''}`,
      `${fmt(w.mon, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })} – ${fmt(w.sun, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })}`, 'week', i) +
      `<dl><dt>Working days</dt><dd>${workdays(w.s, w.e)}</dd><dt>Daylight</dt><dd>${hm(D[w.s].len)} → ${hm(D[w.e - 1].len)}</dd></dl>
      <h3>Days · sunrise–sunset in ${place}</h3><ul>${rows.join('')}</ul>${part}`;
  }
  if (type === 'month') {
    const m = DATA.months[i], first = D[m.s];
    let grid = WD.map(x => `<span>${x[0]}</span>`).join('') + '<span></span>'.repeat(first.wd);
    for (let j = m.s; j < m.e; j++) grid += `<button class="${D[j].wd > 4 ? 'we' : ''} ${D[j].hol ? 'h' : ''}" data-go="day:${j}">${D[j].d}</button>`;
    const w0 = D[m.s].iw, w1 = D[m.e - 1].iw;
    return head(`${m.name} ${Y}`, `${m.e - m.s} days · starts on a ${WD[first.wd]} · weeks ${w0}–${w1}`, 'month', i) +
      `<div class="grid">${grid}</div>
      <dl style="margin-top:12px"><dt>Working days</dt><dd>${workdays(m.s, m.e)}</dd>
      <dt>Daylight</dt><dd>${hm(D[m.s].len)} → ${hm(D[m.e - 1].len)}</dd></dl>${holList(m.s, m.e)}${moonList(m.s, m.e)}`;
  }
  if (type === 'season') {
    const s = DATA.seasons[i], full = DATA.seasonsAll.find(x => x.s === s.s && x.e === s.e) || s;
    const t = iso => new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Lisbon' });
    const len = full.e_real - full.s_real, a = Math.max(0, Math.floor(s.s)), b = Math.min(N, Math.ceil(s.e));
    const months = [...new Set(D.slice(a, b).map(d => d.m))].map(mm => go('month', mm, DATA.months[mm].name.slice(0, 3))).join(', ');
    return head(`${s.name} ${Y}`, `${t(full.start)} → ${t(full.end)}`, 'season', i) +
      `<dl><dt>Length</dt><dd>${Math.floor(len)} days ${Math.round((len % 1) * 24)} h</dd>
      ${b - a < Math.round(len) ? `<dt>In ${Y}</dt><dd>${b - a} days of it</dd>` : ''}
      <dt>Months</dt><dd>${months}</dd><dt>Working days</dt><dd>${workdays(a, b)}</dd>
      <dt>Daylight</dt><dd>${hm(D[a].len)} → ${hm(D[b - 1].len)}</dd></dl>${holList(a, b)}
      <p class="note">Astronomical season: starts at the equinox or solstice (Meeus), shown in ${place} time.</p>`;
  }
  // year
  const lens = D.map(d => d.len), mx = lens.indexOf(Math.max(...lens)), mn = lens.indexOf(Math.min(...lens));
  const nh = D.filter(d => d.hol && d.hol[2]).length;
  return head(String(Y), `${N} days · ${WD[D[0].wd]} to ${WD[D[N - 1].wd]}`, 'year', 0) +
    `<dl><dt>ISO weeks</dt><dd>${DATA.weeks.filter(w => w.iy === Y).length}, plus ${D[0].iy !== Y ? 'the end of week ' + D[0].iw + ' of ' + D[0].iy : ''}</dd>
    <dt>Working days</dt><dd>${workdays(0, N)}</dd><dt>Holidays</dt><dd>${nh} national (Portugal)</dd>
    <dt>Longest day</dt><dd>${go('day', mx, fmt(D[mx].iso, short))} · ${hm(D[mx].len)}</dd>
    <dt>Shortest day</dt><dd>${go('day', mn, fmt(D[mn].iso, short))} · ${hm(D[mn].len)}</dd></dl>
    <h3>Seasons</h3><ul>${DATA.seasons.map((s, j) => `<li><span class="k">${fmt(D[Math.floor(s.s)].iso, short)}</span><span>${go('season', j, s.name)}</span></li>`).join('')}</ul>${holList(0, N)}`;
}

// ---------------------------------------------------------------- start
function init() { Object.assign(st, fit('year')); level = 'year'; roKey = ''; render(); }
addEventListener('resize', () => { const x = cursorDay() + .5; if (level === 'year') Object.assign(st, fit('year')); else { const t = STEP[level]; Object.assign(st, fit(level, unitCentre(t, unitAt(t, x)))); } render(); });
init();
