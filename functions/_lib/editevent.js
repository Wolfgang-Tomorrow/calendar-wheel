// Changes or deletes an event inside its iCalendar file, touching only what was asked: invitees,
// other alerts, time zones and anything else in the file stay as they are.
//   b.rid:   which occurrence of a repeating event (see ics.js), or null for a single event
//   b.scope: 'one' (that occurrence), 'future' (it and all later ones, delete only) or 'all'
import { parseCalendar, expand, parseWall, toUtc, alertOf } from './ics.js';
import { ZONES, MAX_ALERTS, alertOk, alarmLines, vtimezone, escText, fold, wall, oneLine, cleanNotes } from './newevent.js';

const STALE = 'This event has changed in iCloud. Refresh and try again.';
const DAY = 864e5;
const compact = ms => new Date(ms).toISOString().replace(/[-:]/g, '').slice(0, 15);
const wallMs = w => Date.UTC(w.y, w.m, w.d, w.h, w.mi, w.s);

// ---------------------------------------------------------------- the file as parts: plain lines and events
function split(text) {
  const parts = [];
  let ev = null;
  for (const line of text.replace(/\r?\n[ \t]/g, '').split(/\r?\n/)) {
    if (!line) continue;
    if (line === 'BEGIN:VEVENT') parts.push(ev = { lines: [] });
    else if (line === 'END:VEVENT') ev = null;
    else if (ev) ev.lines.push(line);
    else parts.push(line);
  }
  return parts;
}
const join = parts => parts.flatMap(p => typeof p === 'string' ? [p] : ['BEGIN:VEVENT', ...p.lines, 'END:VEVENT']).map(fold).join('\r\n') + '\r\n';
const nameOf = line => line.match(/^[^;:]*/)[0].toUpperCase();
// indexes of an event's own properties with this name (not those of its alerts)
function at(ev, name) {
  const out = [];
  let depth = 0;
  ev.lines.forEach((l, i) => {
    if (/^BEGIN:/.test(l)) depth++;
    else if (/^END:/.test(l)) depth--;
    else if (!depth && nameOf(l) === name) out.push(i);
  });
  return out;
}
const lineOf = (ev, name) => { const i = at(ev, name)[0]; return i === undefined ? null : ev.lines[i]; };
// replace a property, or take it out with null
function put(ev, name, line) {
  const idx = at(ev, name);
  const where = idx.length ? idx[0] : (i => i < 0 ? ev.lines.length : i)(ev.lines.findIndex(l => /^BEGIN:/.test(l)));
  for (const i of idx.reverse()) ev.lines.splice(i, 1);
  if (line !== null) ev.lines.splice(where, 0, line);
}
const parseProp = line => { const v = parseCalendar(`BEGIN:VEVENT\n${line}\nEND:VEVENT`)[0], n = nameOf(line); return v[n] || v._multi[n][0]; };
const prop = (ev, name) => { const l = lineOf(ev, name); return l && parseProp(l); };

// ---------------------------------------------------------------- times, written the way the event already writes them
const known = tz => { try { return !!tz && !!new Intl.DateTimeFormat('en', { timeZone: tz }); } catch { return false; } };
// form: { kind: 'date' | 'utc' | 'zone' | 'floating', tz, params }
function formOf(p) {
  if (parseWall(p).allDay) return { kind: 'date' };
  if (p.value.trim().endsWith('Z')) return { kind: 'utc' };
  return p.params.TZID ? { kind: 'zone', tz: p.params.TZID } : { kind: 'floating' };
}
const instant = p => { const { w, tz, allDay } = parseWall(p); return allDay ? wallMs(w) : toUtc(w, tz); };
function localWall(ms, tz) {
  if (!known(tz)) return ms;                    // ics.js reads an unknown zone as UTC; do the same here
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }).formatToParts(ms).map(x => [x.type, +x.value]));
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
}
const wallIn = (ms, f) => f.kind === 'zone' ? localWall(ms, f.tz) : ms;
function write(name, ms, f) {
  if (f.kind === 'date') return `${name};VALUE=DATE:${compact(ms).slice(0, 8)}`;
  if (f.kind === 'zone') return `${name};TZID=${/[:;,]/.test(f.tz) ? `"${f.tz}"` : f.tz}:${compact(wallIn(ms, f))}`;
  return `${name}:${compact(ms)}${f.kind === 'utc' ? 'Z' : ''}`;
}
const ridMs = rid => { const ms = Date.parse(rid); if (Number.isNaN(ms)) throw new Error(STALE); return ms; };
const ridOf = ev => { const p = prop(ev, 'RECURRENCE-ID'); return p ? instant(p) : null; };
const lengthOf = ev => {                        // in ms; whole days for all-day events
  const [v] = expand(parseCalendar(['BEGIN:VEVENT', ...ev.lines.filter(l => !/^(RRULE|RECURRENCE-ID|STATUS)\b/i.test(l)), 'END:VEVENT'].join('\n')), -8e15, 8e15);
  return v ? Date.parse(v.end) - Date.parse(v.start) : 0;
};

function open(text, b) {
  const parts = split(text), evs = parts.filter(p => typeof p !== 'string');
  if (!evs.length) throw new Error(STALE);
  const master = evs.find(e => !lineOf(e, 'RECURRENCE-ID')) || null;
  const repeats = !!master && !!lineOf(master, 'RRULE');
  const rid = b.rid ? ridMs(b.rid) : null;
  const own = rid === null ? null : evs.find(e => ridOf(e) === rid) || null;      // this occurrence was changed before
  if (rid !== null && !own) {
    const list = repeats ? expand(parseCalendar(text), rid - DAY, rid + 2 * DAY) : [];
    if (!list.some(e => e.rid && Date.parse(e.rid) === rid)) throw new Error(STALE);
  }
  if (repeats && rid === null && b.scope !== 'all') throw new Error(STALE);
  return { parts, evs, master, repeats, rid, own };
}
function stamp(ev, now, revised = true) {
  put(ev, 'DTSTAMP', `DTSTAMP:${compact(now)}Z`);
  put(ev, 'LAST-MODIFIED', `LAST-MODIFIED:${compact(now)}Z`);
  if (revised) put(ev, 'SEQUENCE', 'SEQUENCE:' + ((parseInt((lineOf(ev, 'SEQUENCE') || '').split(':')[1], 10) || 0) + 1));
}

// ---------------------------------------------------------------- alerts
// An event's alerts as { from, to (its lines), value (as ics.js reads it; null for one it doesn't list), uid, of }
function alarmsOf(ev) {
  const out = [], len = lengthOf(ev), text = (ls, n) => { const l = ls.find(x => nameOf(x) === n); return l ? l.slice(l.indexOf(':') + 1) : null; };
  let depth = 0, from = -1;
  ev.lines.forEach((l, i) => {
    if (/^BEGIN:/.test(l)) { if (!depth++ && l === 'BEGIN:VALARM') from = i; }
    else if (/^END:/.test(l) && !--depth && from >= 0) {
      const ls = ev.lines.slice(from, i + 1), [t] = parseCalendar(['BEGIN:VEVENT', ...ls, 'END:VEVENT'].join('\n'))[0]._alarms;
      out.push({ from, to: i, value: t ? alertOf(t, len) : null, uid: text(ls, 'UID') || text(ls, 'X-WR-ALARMUID'), of: text(ls, 'RELATED-TO') });
      from = -1;
    }
  });
  return out;
}
const alertKey = ev => JSON.stringify(alarmsOf(ev).map(a => a.value).filter(v => v !== null).map(String).sort());
// Takes out the alerts in `remove` (with their snoozes) and adds those in `add` that aren't there yet.
function changeAlerts(ev, { add, remove }) {
  const all = alarmsOf(ev), gone = all.filter(a => a.value !== null && remove.includes(a.value));
  const drop = all.filter(a => gone.includes(a) || (a.of && gone.some(g => g.uid === a.of)));
  const left = all.filter(a => !drop.includes(a) && a.value !== null).map(a => a.value), fresh = [...new Set(add)].filter(m => !left.includes(m));
  if (fresh.length && left.length + fresh.length > MAX_ALERTS) throw new Error(`An event can have at most ${MAX_ALERTS} alerts here`);
  for (const a of drop.reverse()) ev.lines.splice(a.from, a.to - a.from + 1);
  const t = prop(ev, 'SUMMARY'), title = t ? t.value.replace(/\\([\\;,])/g, '$1').replace(/\\n/gi, ' ') : 'Event';
  for (const m of fresh) ev.lines.push(...alarmLines(m, title));
}

// ---------------------------------------------------------------- edit
// b also holds only what changed: title, location, notes, allDay + start + end + tz together
// (same form as buildEvent in newevent.js), and alerts: { add: [minutes before], remove: [values as ics.js reads them] }.
export function editItem(text, b, now = Date.now()) {
  if (b.scope !== 'one' && b.scope !== 'all') throw new Error('Choose which events to change');
  const f = open(text, b), { parts, evs, master, repeats, rid } = f;

  const fields = [];
  if (b.title !== undefined) { const t = oneLine(b.title, 300); if (!t) throw new Error('Give the event a title'); fields.push(['SUMMARY', t]); }
  if (b.location !== undefined) fields.push(['LOCATION', oneLine(b.location, 500)], ['X-APPLE-STRUCTURED-LOCATION', '']);
  if (b.notes !== undefined) fields.push(['DESCRIPTION', cleanNotes(b.notes)], ['X-ALT-DESC', '']);
  let time = null;
  if (b.start !== undefined || b.end !== undefined) {
    const allDay = b.allDay === true, s = wall(b.start, allDay), e = wall(b.end, allDay);
    if (Number.isNaN(s) || Number.isNaN(e)) throw new Error('Check the date and time');
    if (allDay ? e < s : e <= s) throw new Error('The end must be after the start');
    if (!allDay && !Object.hasOwn(ZONES, b.tz)) throw new Error('Unknown time zone');
    const ms = v => { const d = new Date(v); return toUtc({ y: d.getUTCFullYear(), m: d.getUTCMonth(), d: d.getUTCDate(), h: d.getUTCHours(), mi: d.getUTCMinutes(), s: 0 }, b.tz); };
    time = allDay ? { allDay, s, e: e + DAY } : { allDay, s: ms(s), e: ms(e) };
  }
  let alerts = null;
  if (b.alerts !== undefined) {
    const { add = [], remove = [] } = b.alerts || {}, allDay = time ? time.allDay : formOf(prop(f.own || master || evs[0], 'DTSTART')).kind === 'date';
    if (!Array.isArray(add) || !Array.isArray(remove) || !add.every(m => alertOk(m, allDay))) throw new Error('Alerts must be whole minutes before the start');
    if (add.length || remove.length) alerts = { add, remove };
  }
  if (!fields.length && !time && !alerts) return text;
  const revised = !!(fields.length || time);     // alerts are the person's own: no new revision for the people invited

  const line = (name, v) => v ? `${name}:${escText(v)}` : null;
  const setTime = (ev, s, e, asDate) => {
    const pick = name => {
      if (asDate) return { kind: 'date' };
      const p = prop(ev, name), was = p && formOf(p);
      return was && (was.kind === 'utc' || (was.kind === 'zone' && known(was.tz))) ? was : { kind: 'zone', tz: b.tz };
    };
    const fs = pick('DTSTART'), fe = lineOf(ev, 'DTEND') ? pick('DTEND') : fs;
    put(ev, 'DTSTART', write('DTSTART', s, fs)); put(ev, 'DURATION', null); put(ev, 'DTEND', write('DTEND', e, fe));
    for (const x of [fs, fe]) if (x.kind === 'zone' && x.tz === b.tz && !parts.includes('TZID:' + b.tz) && !parts.some(p => typeof p === 'string' && p.startsWith('TZID') && p.endsWith(':' + b.tz)))
      parts.splice(parts.findIndex(p => typeof p !== 'string'), 0, ...vtimezone(b.tz));
  };

  if (!repeats || b.scope === 'one') {
    let ev = f.own || (repeats ? null : master || evs[0]);
    if (!ev) {                                   // first change to this occurrence: give it its own entry
      ev = { lines: master.lines.slice() };
      const start = prop(master, 'DTSTART'), form = formOf(start), len = lengthOf(master);
      for (const n of ['RRULE', 'EXDATE', 'RDATE', 'EXRULE', 'DURATION']) put(ev, n, null);
      const fe = lineOf(master, 'DTEND') ? formOf(prop(master, 'DTEND')) : form;
      put(ev, 'DTSTART', write('DTSTART', rid, form)); put(ev, 'DTEND', write('DTEND', rid + len, fe));
      put(ev, 'RECURRENCE-ID', write('RECURRENCE-ID', rid, form));
      parts.splice(parts.lastIndexOf(evs[evs.length - 1]) + 1, 0, ev);
    }
    for (const [n, v] of fields) put(ev, n, line(n, v));
    if (alerts) changeAlerts(ev, alerts);          // before the time: an alert may count from the old end
    if (time) setTime(ev, time.s, time.e, time.allDay);
    stamp(ev, now, revised);
    return join(parts);
  }

  // the whole series
  const others = evs.filter(e => e !== master);
  for (const [n, v] of fields) {
    const was = lineOf(master, n);
    put(master, n, line(n, v));
    for (const o of others) if (lineOf(o, n) === was) put(o, n, line(n, v));       // leave what was changed for one day only
  }
  if (alerts) {
    const was = alertKey(master);
    for (const o of others) if (alertKey(o) === was) changeAlerts(o, alerts);
    changeAlerts(master, alerts);
  }
  if (time) {
    const p = prop(master, 'DTSTART'), form = formOf(p), start = instant(p), len = lengthOf(master);
    const old = rid === null ? start : rid, newLen = time.e - time.s;
    if (time.allDay !== (form.kind === 'date')) throw new Error('Switching a whole series to or from all day has to be done in Apple Calendar. Here you can change just this one.');
    const a = wallIn(old, form), z = wallIn(time.s, form), delta = z - a;
    if (Math.floor(a / DAY) !== Math.floor(z / DAY)) throw new Error('Moving a whole series to another day has to be done in Apple Calendar. Here you can move just this one.');
    const shift = v => v.replace(/\d{8}T\d{6}/g, x => compact(wallMs(parseWall({ value: x, params: {} }).w) + delta));
    const shiftLine = l => { const i = l.lastIndexOf(':'); return l.slice(0, i + 1) + shift(l.slice(i + 1)); };
    for (const o of others) {
      const same = instant(prop(o, 'DTSTART')) === ridOf(o) && lengthOf(o) === len;
      put(o, 'RECURRENCE-ID', shiftLine(lineOf(o, 'RECURRENCE-ID')));
      if (same) { put(o, 'DTSTART', shiftLine(lineOf(o, 'DTSTART'))); const s = instant(prop(o, 'DTSTART')); put(o, 'DURATION', null); put(o, 'DTEND', write('DTEND', s + newLen, formOf(prop(o, 'DTSTART')))); }
    }
    for (const n of ['EXDATE', 'RDATE']) for (const i of at(master, n)) master.lines[i] = shiftLine(master.lines[i]);
    put(master, 'RRULE', lineOf(master, 'RRULE').replace(/(UNTIL=)(\d{8}T\d{6})/i, (_, k, v) => k + shift(v)));
    put(master, 'DTSTART', shiftLine(lineOf(master, 'DTSTART')));
    const fe = lineOf(master, 'DTEND') ? formOf(prop(master, 'DTEND')) : form;
    put(master, 'DURATION', null); put(master, 'DTEND', write('DTEND', instant(prop(master, 'DTSTART')) + newLen, fe));
  }
  for (const ev of evs) stamp(ev, now, revised);
  return join(parts);
}

// ---------------------------------------------------------------- delete
// Returns the changed file, or null when nothing is left and the whole item should be deleted.
export function deleteFromItem(text, b, now = Date.now()) {
  if (!['one', 'future', 'all'].includes(b.scope)) throw new Error('Choose which events to delete');
  const { parts, master, repeats, rid, own } = open(text, b);
  if (b.scope === 'all') return null;
  const drop = ev => parts.splice(parts.indexOf(ev), 1);
  if (own) drop(own);
  if (!repeats) return own && parts.some(p => typeof p !== 'string') ? join(parts) : null;

  const form = formOf(prop(master, 'DTSTART'));
  if (b.scope === 'one') master.lines.splice(at(master, 'RRULE')[0] + 1, 0, write('EXDATE', rid, form));
  else {
    const end = form.kind === 'date' ? compact(rid - DAY).slice(0, 8) : compact(rid - 1000) + (form.kind === 'floating' ? '' : 'Z');
    const rule = lineOf(master, 'RRULE').replace(/;?(UNTIL|COUNT)=[^;]*/gi, '').replace(/^RRULE:;/i, 'RRULE:');
    put(master, 'RRULE', `${rule};UNTIL=${end}`);
    for (const ev of parts.filter(p => typeof p !== 'string' && p !== master)) if (ridOf(ev) >= rid) drop(ev);
    for (const i of at(master, 'RDATE').reverse()) {
      const l = master.lines[i], c = l.lastIndexOf(':'), keep = l.slice(c + 1).split(',').filter(v => instant(parseProp(l.slice(0, c + 1) + v.split('/')[0])) < rid);
      if (keep.length) master.lines[i] = l.slice(0, c + 1) + keep.join(','); else master.lines.splice(i, 1);
    }
  }
  stamp(master, now);
  const out = join(parts), left = parseCalendar(out);
  // a series that ends may have no days left
  if (/(UNTIL|COUNT)=/i.test(lineOf(master, 'RRULE')) && !lineOf(master, 'RDATE') && !expand(left, -8e15, Date.UTC(2300, 0, 1)).length) return null;
  return out;
}
