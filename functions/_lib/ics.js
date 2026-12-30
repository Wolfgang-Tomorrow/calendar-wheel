// iCalendar (RFC 5545) reader with repeat-rule expansion, enough for normal calendars:
// FREQ DAILY/WEEKLY/MONTHLY/YEARLY, INTERVAL, COUNT, UNTIL, BYDAY (with ordinals), BYMONTHDAY,
// BYMONTH, BYSETPOS (single value), WKST, EXDATE and moved/changed instances (RECURRENCE-ID).
// Returns events as { uid, title, start, end, allDay, location, description, url, status, organizer, people,
// alerts, repeat, rid, moved } with ISO strings (UTC instants for timed events, YYYY-MM-DD for all-day ones).
// rid names one occurrence of a repeating event: the start the repeat rule gives it (also when moved).

const DAYS = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'];
const MAX_STEPS = 20000;

export function parseCalendar(text) {
  const lines = text.replace(/\r?\n[ \t]/g, '').split(/\r?\n/);     // alerts without a time (Apple's "none", or on arriving somewhere) are left out
  const out = [];
  let cur = null, depth = 0, alarm = null;
  for (const line of lines) {
    if (line === 'BEGIN:VEVENT') { cur = { _multi: {}, _alarms: [] }; depth = 0; alarm = null; continue; }
    if (!cur) continue;
    if (/^BEGIN:/.test(line)) { depth++; alarm = line === 'BEGIN:VALARM' ? {} : null; continue; }
    if (/^END:/.test(line) && depth) { depth--; if (alarm && alarm.TRIGGER && !alarm['X-APPLE-PROXIMITY'] && !/^NONE$/i.test((alarm.ACTION || {}).value || '')) cur._alarms.push(alarm.TRIGGER); alarm = null; continue; }
    if (line === 'END:VEVENT') { out.push(cur); cur = null; continue; }
    if (depth && !alarm) continue;       // inside something other than an alert
    const i = line.search(/:(?=(?:[^"]*"[^"]*")*[^"]*$)/);
    if (i < 0) continue;
    const [name, ...params] = line.slice(0, i).split(';');
    const prop = { value: line.slice(i + 1), params: Object.fromEntries(params.map(p => { const j = p.indexOf('='); return [p.slice(0, j).toUpperCase(), p.slice(j + 1).replace(/^"|"$/g, '')]; })) };
    const N = name.toUpperCase();
    if (alarm) alarm[N] = prop;
    else if (N === 'EXDATE' || N === 'RDATE' || N === 'ATTENDEE') (cur._multi[N] = cur._multi[N] || []).push(prop);
    else cur[N] = prop;
  }
  return out;
}

// ---- time helpers: a "wall" time is {y,m,d,h,mi,s} in the event's own time zone
export function parseWall(p) {
  const v = p.value.trim();
  const allDay = p.params.VALUE === 'DATE' || /^\d{8}$/.test(v);
  const w = { y: +v.slice(0, 4), m: +v.slice(4, 6) - 1, d: +v.slice(6, 8), h: allDay ? 0 : +v.slice(9, 11), mi: allDay ? 0 : +v.slice(11, 13), s: allDay ? 0 : +v.slice(13, 15) };
  const tz = allDay ? null : v.endsWith('Z') ? 'UTC' : (p.params.TZID || 'UTC');
  return { w, tz, allDay };
}
const wallMs = w => Date.UTC(w.y, w.m, w.d, w.h, w.mi, w.s);
const msWall = ms => { const t = new Date(ms); return { y: t.getUTCFullYear(), m: t.getUTCMonth(), d: t.getUTCDate(), h: t.getUTCHours(), mi: t.getUTCMinutes(), s: t.getUTCSeconds() }; };
const fmts = {};
export function toUtc(w, tz) {
  if (!tz || tz === 'UTC') return wallMs(w);
  let f = fmts[tz];
  if (f === undefined) {
    try { f = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }); }
    catch { f = null; }  // unknown zone name (e.g. Windows names): fall back to UTC
    fmts[tz] = f;
  }
  if (!f) return wallMs(w);
  const guess = wallMs(w);
  const off = at => { const p = Object.fromEntries(f.formatToParts(at).map(x => [x.type, +x.value])); return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - at; };
  let t = guess - off(guess);
  t = guess - off(t);              // second pass gets DST edges right
  return t;
}
const isoDate = w => `${w.y}-${String(w.m + 1).padStart(2, '0')}-${String(w.d).padStart(2, '0')}`;
const weekday = (y, m, d) => (new Date(Date.UTC(y, m, d)).getUTCDay() + 6) % 7; // MO=0
const daysIn = (y, m) => new Date(Date.UTC(y, m + 1, 0)).getUTCDate();

function durationMs(v) {
  const d = v.match(/([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?/);
  if (!d) return 0;
  return (d[1] === '-' ? -1 : 1) * ((((+d[2] || 0) * 7 + (+d[3] || 0)) * 24 + (+d[4] || 0)) * 3600 + (+d[5] || 0) * 60 + (+d[6] || 0)) * 1000;
}
const unescLines = s => (s || '').replace(/\\([nN,;\\])/g, (_, c) => c === 'n' || c === 'N' ? '\n' : c).trim();
const unesc = s => unescLines(s).replace(/\s*\n\s*/g, ' ');
// alert: minutes before the start (negative: after it), or the ISO moment of a fixed alert
export function alertOf(t, durMs) {
  if (/^\d{8}T/.test(t.value)) { const w = parseWall(t); return new Date(toUtc(w.w, w.tz)).toISOString(); }
  return -Math.round((durationMs(t.value) + (t.params.RELATED === 'END' ? durMs : 0)) / 6e4) || 0;
}
const personOf = p => ({ name: p.params.CN || p.params.EMAIL || p.value.replace(/^mailto:/i, ''), status: (p.params.PARTSTAT || '').toUpperCase() });

// ---- repeat rules
function parseRule(v) {
  const r = Object.fromEntries(v.split(';').map(x => x.split('=')));
  return {
    freq: r.FREQ, interval: Math.max(1, +r.INTERVAL || 1), count: r.COUNT ? +r.COUNT : null, until: r.UNTIL || null,
    byday: r.BYDAY ? r.BYDAY.split(',').map(x => { const m = x.match(/^([+-]?\d+)?(MO|TU|WE|TH|FR|SA|SU)$/); return m ? { n: m[1] ? +m[1] : 0, wd: DAYS.indexOf(m[2]) } : null; }).filter(Boolean) : null,
    bymonthday: r.BYMONTHDAY ? r.BYMONTHDAY.split(',').map(Number) : null,
    bymonth: r.BYMONTH ? r.BYMONTH.split(',').map(x => +x - 1) : null,
    bysetpos: r.BYSETPOS ? +r.BYSETPOS.split(',')[0] : null,
    wkst: r.WKST ? DAYS.indexOf(r.WKST) : 0,
  };
}
// days of a month matching BYDAY / BYMONTHDAY
function monthDays(y, m, rule, startDay) {
  const n = daysIn(y, m);
  let days;
  if (rule.bymonthday) days = rule.bymonthday.map(d => d < 0 ? n + 1 + d : d).filter(d => d >= 1 && d <= n);
  else if (rule.byday) {
    days = [];
    for (const { n: ord, wd } of rule.byday) {
      const all = [];
      for (let d = 1; d <= n; d++) if (weekday(y, m, d) === wd) all.push(d);
      if (!ord) days.push(...all);
      else { const pick = ord > 0 ? all[ord - 1] : all[all.length + ord]; if (pick) days.push(pick); }
    }
  } else days = startDay <= n ? [startDay] : [];
  if (rule.byday && rule.bymonthday) days = days.filter(d => rule.byday.some(b => b.wd === weekday(y, m, d)));
  days = [...new Set(days)].sort((a, b) => a - b);
  if (rule.bysetpos) { const p = rule.bysetpos > 0 ? days[rule.bysetpos - 1] : days[days.length + rule.bysetpos]; days = p ? [p] : []; }
  return days;
}
// all occurrence start walls, in order, from DTSTART until `endMs` (UTC) or the rule ends
function* occurrences(start, rule, tz, endMs) {
  const s = start, untilMs = rule.until ? (() => { const u = parseWall({ value: rule.until, params: {} }); return u.allDay ? wallMs(u.w) + 864e5 - 1 : toUtc(u.w, u.tz === 'UTC' ? 'UTC' : tz); })() : Infinity;
  let count = 0, steps = 0;
  const emit = w => {
    const t = toUtc(w, tz);
    if (t < toUtc(s, tz)) return 0;
    if (t > untilMs || (rule.count && count >= rule.count)) return -1;
    count++;
    return t > endMs ? -1 : 1;
  };
  const time = { h: s.h, mi: s.mi, s: s.s };
  for (let k = 0; steps < MAX_STEPS; k += rule.interval, steps++) {
    let cands = [];
    if (rule.freq === 'DAILY') {
      const w = msWall(wallMs({ ...s, ...time }) + k * 864e5);
      if ((!rule.bymonth || rule.bymonth.includes(w.m)) && (!rule.byday || rule.byday.some(b => b.wd === weekday(w.y, w.m, w.d)))) cands = [w];
    } else if (rule.freq === 'WEEKLY') {
      const back = (weekday(s.y, s.m, s.d) - rule.wkst + 7) % 7;
      const wk0 = wallMs({ ...s, ...time }) - back * 864e5 + k * 7 * 864e5;
      const wds = rule.byday ? rule.byday.map(b => b.wd) : [weekday(s.y, s.m, s.d)];
      for (let i = 0; i < 7; i++) { const w = msWall(wk0 + i * 864e5); if (wds.includes(weekday(w.y, w.m, w.d)) && (!rule.bymonth || rule.bymonth.includes(w.m))) cands.push(w); }
    } else if (rule.freq === 'MONTHLY') {
      const mm = s.m + k, y = s.y + Math.floor(mm / 12), m = ((mm % 12) + 12) % 12;
      if (!rule.bymonth || rule.bymonth.includes(m)) cands = monthDays(y, m, rule, s.d).map(d => ({ y, m, d, ...time }));
    } else if (rule.freq === 'YEARLY') {
      const y = s.y + k;
      for (const m of rule.bymonth || [s.m]) {
        const r2 = rule.byday || rule.bymonthday ? rule : { ...rule, bymonthday: [s.d] };
        cands.push(...monthDays(y, m, r2, s.d).map(d => ({ y, m, d, ...time })));
      }
    } else { yield s; return; }
    for (const w of cands) {
      const e = emit(w);
      if (e < 0) return;
      if (e > 0) yield w;
    }
  }
}

// Expand events into instances overlapping [fromMs, toMs)
export function expand(vevents, fromMs, toMs) {
  const out = [], overrides = new Map(), rules = new Map();
  for (const v of vevents) if (v.UID && v.RRULE && !v['RECURRENCE-ID']) rules.set(v.UID.value, v.RRULE.value);
  for (const v of vevents) if (v['RECURRENCE-ID'] && v.UID) {
    const r = parseWall(v['RECURRENCE-ID']);
    overrides.set(v.UID.value + '|' + (r.allDay ? isoDate(r.w) : toUtc(r.w, r.tz)), v);
  }
  const push = (v, startMs, endMs, allDay, wall, endWall, rid) => {
    if (endMs <= fromMs || startMs >= toMs) return;
    out.push({ uid: v.UID ? v.UID.value : '', title: unesc(v.SUMMARY && v.SUMMARY.value) || '(no title)', location: unesc(v.LOCATION && v.LOCATION.value) || null,
      description: unescLines(v.DESCRIPTION && v.DESCRIPTION.value) || null, url: (v.URL && v.URL.value) || null,
      status: v.STATUS ? v.STATUS.value : null, organizer: v.ORGANIZER ? personOf(v.ORGANIZER) : null, people: ((v._multi || {}).ATTENDEE || []).map(personOf),
      alerts: (v._alarms || []).map(t => alertOf(t, endMs - startMs)), repeat: (v.UID && rules.get(v.UID.value)) || null, rid: rid || null, moved: !!v['RECURRENCE-ID'], key: v._key,
      allDay, start: allDay ? isoDate(wall) : new Date(startMs).toISOString(), end: allDay ? isoDate(endWall) : new Date(endMs).toISOString() });
  };
  for (const v of vevents) {
    if (!v.DTSTART || (v.STATUS && v.STATUS.value === 'CANCELLED')) continue;
    const st = parseWall(v.DTSTART);
    let dur;
    if (v.DTEND) { const e = parseWall(v.DTEND); dur = st.allDay ? wallMs(e.w) - wallMs(st.w) : toUtc(e.w, e.tz) - toUtc(st.w, st.tz); }
    else dur = v.DURATION ? durationMs(v.DURATION.value) : (st.allDay ? 864e5 : 0);
    const one = (w, isOverride, rid) => {
      if (st.allDay) { const s = wallMs(w); push(v, s, s + Math.max(dur, 864e5), true, w, msWall(s + Math.max(dur, 864e5)), rid); }
      else { const s = toUtc(w, st.tz); push(isOverride || v, s, s + dur, false, null, null, rid); }
    };
    if (v['RECURRENCE-ID']) { const r = parseWall(v['RECURRENCE-ID']); one(st.w, v, r.allDay ? isoDate(r.w) : new Date(toUtc(r.w, r.tz)).toISOString()); continue; }      // a changed instance stands alone
    if (!v.RRULE) { one(st.w); continue; }
    const ex = new Set((v._multi.EXDATE || []).flatMap(p => p.value.split(',').map(x => { const e = parseWall({ value: x, params: p.params }); return e.allDay ? isoDate(e.w) : toUtc(e.w, e.tz === 'UTC' && !x.endsWith('Z') ? st.tz : e.tz); })));
    const rule = parseRule(v.RRULE.value);
    for (const w of occurrences(st.w, rule, st.tz, toMs)) {
      const key = st.allDay ? isoDate(w) : toUtc(w, st.tz);
      if (ex.has(key) || overrides.has((v.UID && v.UID.value) + '|' + key)) continue;
      one(w, null, st.allDay ? key : new Date(key).toISOString());
    }
  }
  return out.sort((a, b) => a.start.localeCompare(b.start));
}
