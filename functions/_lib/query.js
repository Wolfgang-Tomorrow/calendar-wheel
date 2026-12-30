// Reads one person's events for a stretch of time, straight from their calendars, for /mcp.
// Applies the same choices as the page: hidden calendars, the primary calendar, duplicates shown once.
import { parseCalendar, expand } from './ics.js';
import { readRange } from './sources.js';
import { duplicateEvents, calendarOrder } from './dups.js';

const DAY = 864e5;
export const zoneOf = prefs => validZone(prefs.tz) || 'Europe/Lisbon';
export function validZone(tz) { try { return tz && new Intl.DateTimeFormat('en', { timeZone: tz }) ? tz : null; } catch { return null; } }

function parts(ms, tz) {
  const p = {};
  for (const x of new Intl.DateTimeFormat('en-GB', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(ms)) p[x.type] = x.value;
  return p;
}
export const localDate = (ms, tz) => { const p = parts(ms, tz); return `${p.year}-${p.month}-${p.day}`; };
export const localTime = (ms, tz) => { const p = parts(ms, tz); return `${p.hour}:${p.minute}`; };
export const addDays = (date, n) => new Date(Date.parse(date + 'T00:00:00Z') + n * DAY).toISOString().slice(0, 10);
export const isDate = s => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s + 'T00:00:00Z')) && new Date(s + 'T00:00:00Z').toISOString().slice(0, 10) === s;
// the moment a local wall time happens in a time zone
export function momentOf(date, time, tz) {
  const guess = Date.parse(`${date}T${time}:00Z`), off = at => Date.parse(`${localDate(at, tz)}T${localTime(at, tz)}:00Z`) - Math.floor(at / 6e4) * 6e4;
  let t = guess - off(guess);
  return guess - off(t);
}

// events touching the days from..to (YYYY-MM-DD, both included, in the person's time zone)
export async function readEvents(connections, prefs, from, to) {
  const tz = zoneOf(prefs), a = momentOf(from, '00:00', tz), b = momentOf(addDays(to, 1), '00:00', tz);
  const errors = [], calendars = [], events = [];
  const read = await Promise.all(connections.map(c => readRange(c, a - DAY, b + DAY).catch(e => { errors.push(`${c.label}: ${e.message}`); return []; })));
  connections.forEach((c, i) => {
    for (const cal of read[i]) {
      const id = c.id + ':' + cal.id;
      calendars.push({ id, conn: c.id, cal: cal.id, name: cal.name, color: cal.color, account: c.label, type: c.type, source: c.source || null, canAdd: c.type === 'caldav' && !cal.readOnly });
      if ((prefs.hiddenCals || []).includes(id)) continue;
      // item by item: a moved instance and its series always sit in the same item
      for (const { key, text } of cal.items) for (const e of expand(parseCalendar(text), a - DAY, b + DAY)) {
        const inside = e.allDay ? e.start <= to && e.end > from : Date.parse(e.start) < b && (Date.parse(e.end) > a || (e.start === e.end && Date.parse(e.start) >= a));
        if (inside) events.push({ ...e, key, cal: id });
      }
    }
  });
  const dup = duplicateEvents(events, calendarOrder(calendars.map(c => c.id), prefs.primaryCal, prefs.hiddenCals || []));
  const when = e => e.allDay ? momentOf(e.start, '00:00', tz) : Date.parse(e.start);
  return { tz, calendars, errors, events: events.filter(e => !dup.has(e)).sort((x, y) => when(x) - when(y) || y.allDay - x.allDay) };
}
