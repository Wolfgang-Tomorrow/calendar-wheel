// Checks a new event from the page and writes it as an iCalendar file.
// Timed events keep the wall-clock time and zone they were typed in. The page only offers places in
// Portugal, which all change their clocks at 01:00 UTC (last Sunday of March and October), so a zone
// is just its winter offset here. A place outside the EU would need its own rule.
export const ZONES = { 'Europe/Lisbon': 0, 'Atlantic/Madeira': 0, 'Atlantic/Azores': -1 };

const pad = n => String(n).padStart(2, '0');
const offset = h => (h < 0 ? '-' : '+') + pad(Math.abs(h)) + '00';
export function vtimezone(tz) {
  const std = ZONES[tz], dst = std + 1;
  const part = (kind, from, to, month) => [`BEGIN:${kind}`, `DTSTART:1996${month === 3 ? '0331' : '1027'}T${pad(1 + from)}0000`,
    `RRULE:FREQ=YEARLY;BYMONTH=${month};BYDAY=-1SU`, `TZOFFSETFROM:${offset(from)}`, `TZOFFSETTO:${offset(to)}`, `END:${kind}`];
  return ['BEGIN:VTIMEZONE', 'TZID:' + tz, ...part('DAYLIGHT', std, dst, 3), ...part('STANDARD', dst, std, 10), 'END:VTIMEZONE'];
}
export const escText = s => s.replace(/[\\;,]/g, m => '\\' + m).replace(/\n/g, '\\n');
// lines are at most 75 bytes; longer ones continue on the next line after a space
export function fold(line) {
  const enc = new TextEncoder(), out = [];
  let cur = '', n = 0;
  for (const ch of line) {
    const b = enc.encode(ch).length;
    if (n + b > 75) { out.push(cur); cur = ' '; n = 1; }
    cur += ch; n += b;
  }
  return [...out, cur].join('\r\n');
}
// 'YYYY-MM-DD' or 'YYYY-MM-DDTHH:MM' -> ms as if UTC, or NaN when it isn't a real date
export function wall(v, allDay) {
  if (typeof v !== 'string' || !(allDay ? /^\d{4}-\d\d-\d\d$/ : /^\d{4}-\d\d-\d\dT\d\d:\d\d$/).test(v)) return NaN;
  const ms = Date.parse(allDay ? v + 'T00:00Z' : v + 'Z');
  return ms >= 0 && new Date(ms).toISOString().startsWith(v) ? ms : NaN;
}

export const oneLine = (v, max) => String(v || '').replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, max);

export const cleanNotes = v => String(v || '').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f\u007f]+/g, ' ').trim().slice(0, 5000);
// Alerts are whole minutes before the start, up to four weeks. An all-day event starts at midnight, so an
// alert during its first day is a negative number: 9:00 on the day is -540.
export const alertOk = (m, allDay) => Number.isInteger(m) && m >= (allDay ? -1439 : 0) && m <= 40320;
export const MAX_ALERTS = 5;
export const alarmLines = (m, title) => ['BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:' + escText(title), `TRIGGER:${m > 0 ? '-' : ''}PT${Math.abs(m)}M`, 'END:VALARM'];
// b: { title, start, end, allDay, tz, uid, location, notes, alerts }
//   start, end: 'YYYY-MM-DDTHH:MM' on the clock in `tz`, or 'YYYY-MM-DD' when allDay (end = last day, included)
//   optional: uid (a UUID; made here if missing), location, notes, alerts (see alertOk, at most 5)
export function buildEvent(b, now = Date.now()) {
  const uid = String(b.uid || crypto.randomUUID()).toUpperCase();
  if (!/^[0-9A-F]{8}(-[0-9A-F]{4}){3}-[0-9A-F]{12}$/.test(uid)) throw new Error('The event has no valid id');
  const title = oneLine(b.title, 300);
  if (!title) throw new Error('Give the event a title');
  const allDay = b.allDay === true, s = wall(b.start, allDay), e = wall(b.end, allDay);
  if (Number.isNaN(s) || Number.isNaN(e)) throw new Error('Check the date and time');
  if (allDay ? e < s : e <= s) throw new Error('The end must be after the start');
  if (!allDay && !Object.hasOwn(ZONES, b.tz)) throw new Error('Unknown time zone');
  const location = oneLine(b.location, 500);
  const notes = cleanNotes(b.notes);
  const alerts = b.alerts == null ? [] : b.alerts;
  if (!Array.isArray(alerts) || alerts.length > MAX_ALERTS || !alerts.every(m => alertOk(m, allDay))) throw new Error('Alerts must be whole minutes before the start, at most 5 of them');
  const compact = ms => new Date(ms).toISOString().replace(/[-:]/g, '').slice(0, 15);
  const at = (name, ms) => allDay ? `${name};VALUE=DATE:${compact(ms).slice(0, 8)}` : `${name};TZID=${b.tz}:${compact(ms)}`;
  const text = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Calendar Wheel//EN', 'CALSCALE:GREGORIAN', ...(allDay ? [] : vtimezone(b.tz)),
    'BEGIN:VEVENT', 'UID:' + uid, 'DTSTAMP:' + compact(now) + 'Z', 'CREATED:' + compact(now) + 'Z', 'SEQUENCE:0',
    at('DTSTART', s), at('DTEND', allDay ? e + 864e5 : e), 'SUMMARY:' + escText(title),
    ...(location ? ['LOCATION:' + escText(location)] : []), ...(notes ? ['DESCRIPTION:' + escText(notes)] : []),
    ...alerts.flatMap(m => alarmLines(m, title)), 'END:VEVENT', 'END:VCALENDAR'].map(fold).join('\r\n') + '\r\n';
  return { uid, text };
}
