// Reading one connection: an iCloud account over CalDAV, or an iCal (.ics) link.
import { parseCalendar, expand } from './ics.js';

const ICLOUD = 'https://caldav.icloud.com';

// tiny XML helpers (Workers have no DOMParser); namespace prefixes vary, so match local names
const tags = (xml, name) => [...xml.matchAll(new RegExp(`<(?:[\\w-]+:)?${name}\\b[^>]*>([\\s\\S]*?)</(?:[\\w-]+:)?${name}>`, 'g'))].map(m => m[1]);
const first = (xml, name) => tags(xml, name)[0];
const unxml = s => (s || '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#13;/g, '\r').replace(/&amp;/g, '&').trim();
const ymdCompact = ms => new Date(ms).toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z';

async function dav(conn, method, url, depth, body) {
  const r = await fetch(url, {
    method, body,
    headers: { Authorization: 'Basic ' + btoa(unescape(encodeURIComponent(`${conn.username}:${conn.password}`))), Depth: String(depth), 'Content-Type': 'application/xml; charset=utf-8' },
  });
  if (r.status === 401) throw new Error('iCloud refused the sign-in. Check the Apple ID and the app-specific password.');
  if (!r.ok && r.status !== 207) throw new Error(`iCloud answered ${r.status}`);
  return { text: await r.text(), url: r.url };
}

async function caldavCalendars(conn) {
  const p1 = await dav(conn, 'PROPFIND', ICLOUD + '/', 0, '<d:propfind xmlns:d="DAV:"><d:prop><d:current-user-principal/></d:prop></d:propfind>');
  const principal = unxml(first(first(p1.text, 'current-user-principal') || '', 'href'));
  if (!principal) throw new Error('iCloud did not return a calendar account');
  const p2 = await dav(conn, 'PROPFIND', new URL(principal, p1.url).href, 0,
    '<d:propfind xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"><d:prop><c:calendar-home-set/></d:prop></d:propfind>');
  const home = unxml(first(first(p2.text, 'calendar-home-set') || '', 'href'));
  if (!home) throw new Error('iCloud did not return a calendar home');
  const homeUrl = new URL(home, p2.url).href;
  const p3 = await dav(conn, 'PROPFIND', homeUrl, 1,
    '<d:propfind xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav" xmlns:a="http://apple.com/ns/ical/"><d:prop><d:displayname/><d:resourcetype/><a:calendar-color/><c:supported-calendar-component-set/></d:prop></d:propfind>');
  const cals = [];
  for (const resp of tags(p3.text, 'response')) {
    const type = first(resp, 'resourcetype') || '';
    if (!/<(?:[\w-]+:)?calendar\b/.test(type)) continue;
    const comps = first(resp, 'supported-calendar-component-set');
    if (comps && !/VEVENT/.test(comps)) continue;
    const href = unxml(first(resp, 'href'));
    cals.push({ id: href, name: unxml(first(resp, 'displayname')) || 'Calendar', color: (unxml(first(resp, 'calendar-color')) || '').slice(0, 7) || null, url: new URL(href, homeUrl).href });
  }
  return cals;
}

async function caldavEvents(conn, fromMs, toMs) {
  const cals = await caldavCalendars(conn);
  const s = ymdCompact(fromMs), e = ymdCompact(toMs);
  const query = `<c:calendar-query xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"><d:prop><c:calendar-data/></d:prop><c:filter><c:comp-filter name="VCALENDAR"><c:comp-filter name="VEVENT"><c:time-range start="${s}" end="${e}"/></c:comp-filter></c:comp-filter></c:filter></c:calendar-query>`;
  const events = [];
  await Promise.all(cals.map(async cal => {
    const r = await dav(conn, 'REPORT', cal.url, 1, query);
    const vevents = tags(r.text, 'calendar-data').flatMap(d => parseCalendar(unxml(d)));
    for (const ev of expand(vevents, fromMs, toMs)) events.push({ ...ev, cal: cal.id, color: cal.color });
  }));
  return { calendars: cals.map(({ id, name, color }) => ({ id, name, color })), events };
}

export function checkIcsUrl(raw) {
  let u;
  try { u = new URL(String(raw).trim().replace(/^webcals?:\/\//i, 'https://')); } catch { throw new Error('That is not a valid link'); }
  if (u.protocol !== 'https:') throw new Error('The link must start with https:// or webcal://');
  if (/^(\d+\.){3}\d+$|^\[|^localhost$|\.local$|\.internal$/i.test(u.hostname)) throw new Error('That host is not allowed');
  return u.href;
}

async function icsEvents(conn, fromMs, toMs) {
  const r = await fetch(checkIcsUrl(conn.url), { headers: { Accept: 'text/calendar, */*' }, cf: { cacheTtl: 300 } });
  if (!r.ok) throw new Error(`The calendar link answered ${r.status}`);
  const text = await r.text();
  if (!/BEGIN:VCALENDAR/.test(text.slice(0, 2000))) throw new Error('The link did not return an iCal calendar');
  const name = (text.match(/^X-WR-CALNAME:(.*)$/m) || [])[1];
  const color = ((text.match(/^X-APPLE-CALENDAR-COLOR:(#[0-9a-fA-F]{6})/m) || [])[1]) || null;
  const cal = { id: 'ics', name: (conn.label || name || 'Calendar').trim(), color };
  return { calendars: [cal], events: expand(parseCalendar(text), fromMs, toMs).map(e => ({ ...e, cal: cal.id, color })) };
}

// Events of one connection; calendar ids are prefixed with the connection id
export async function readConnection(conn, fromMs, toMs) {
  const res = conn.type === 'caldav' ? await caldavEvents(conn, fromMs, toMs) : await icsEvents(conn, fromMs, toMs);
  const pre = id => `${conn.id}:${id}`;
  return {
    calendars: res.calendars.map(c => ({ ...c, id: pre(c.id), connection: conn.id })),
    events: res.events.map(e => ({ ...e, cal: pre(e.cal) })),
  };
}

// Quick check when a connection is added
export async function testConnection(conn) {
  if (conn.type === 'caldav') return (await caldavCalendars(conn)).length;
  const now = Date.now();
  return (await icsEvents(conn, now - 30 * 864e5, now + 30 * 864e5)).calendars.length;
}
