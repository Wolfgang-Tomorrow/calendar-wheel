// Reading one connection: an iCloud account over CalDAV, or an iCal (.ics) link.
// Also saves new, changed and deleted events to iCloud.
import { buildEvent } from './newevent.js';
import { editItem, deleteFromItem } from './editevent.js';


const ICLOUD = 'https://caldav.icloud.com';

// tiny XML helpers (Workers have no DOMParser); namespace prefixes vary, so match local names
const tags = (xml, name) => [...xml.matchAll(new RegExp(`<(?:[\\w-]+:)?${name}\\b[^>]*>([\\s\\S]*?)</(?:[\\w-]+:)?${name}>`, 'g'))].map(m => m[1]);
const first = (xml, name) => tags(xml, name)[0];
const unxml = s => (s || '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#13;/g, '\r').replace(/&amp;/g, '&').trim();
const ymdCompact = ms => new Date(ms).toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z';

const basicAuth = conn => 'Basic ' + btoa(unescape(encodeURIComponent(`${conn.username}:${conn.password}`)));
// a shared or subscribed calendar may be read-only; if the server doesn't say, assume it can be changed
function isReadOnly(resp) {
  const p = first(resp, 'current-user-privilege-set');
  return !!p && !/<(?:[\w-]+:)?(?:all|write|write-content|bind)\s*\/?>/.test(p);
}

async function dav(conn, method, url, depth, body) {
  const r = await fetch(url, {
    method, body,
    headers: { Authorization: basicAuth(conn), Depth: String(depth), 'Content-Type': 'application/xml; charset=utf-8' },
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
    '<d:propfind xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav" xmlns:a="http://apple.com/ns/ical/"><d:prop><d:displayname/><d:resourcetype/><a:calendar-color/><d:current-user-privilege-set/><c:supported-calendar-component-set/></d:prop></d:propfind>');
  const cals = [];
  for (const resp of tags(p3.text, 'response')) {
    const type = first(resp, 'resourcetype') || '';
    if (!/<(?:[\w-]+:)?calendar\b/.test(type)) continue;
    const comps = first(resp, 'supported-calendar-component-set');
    if (comps && !/VEVENT/.test(comps)) continue;
    const href = unxml(first(resp, 'href'));
    cals.push({ id: href, name: unxml(first(resp, 'displayname')) || 'Calendar', color: (unxml(first(resp, 'calendar-color')) || '').slice(0, 7) || null, url: new URL(href, homeUrl).href, readOnly: isReadOnly(resp) });
  }
  return cals;
}

export function checkIcsUrl(raw) {
  let u;
  try { u = new URL(String(raw).trim().replace(/^webcals?:\/\//i, 'https://')); } catch { throw new Error('That is not a valid link'); }
  if (u.protocol !== 'https:') throw new Error('The link must start with https:// or webcal://');
  if (/^(\d+\.){3}\d+$|^\[|^localhost$|\.local$|\.internal$/i.test(u.hostname)) throw new Error('That host is not allowed');
  return u.href;
}

// ---------------------------------------------------------------- incremental sync
// The phone keeps every event and sends back what it already has:
//   caldav: { home, cals: { [calId]: { ctag, token } } }    ics: { etag, modified, hash }
// We answer with only what changed. Calendar data goes back as raw iCalendar text per item,
// and the phone works out repeating events itself.
const CS = 'xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav" xmlns:cs="http://calendarserver.org/ns/" xmlns:a="http://apple.com/ns/ical/"';

async function caldavHome(conn) {
  const p1 = await dav(conn, 'PROPFIND', ICLOUD + '/', 0, '<d:propfind xmlns:d="DAV:"><d:prop><d:current-user-principal/></d:prop></d:propfind>');
  const principal = unxml(first(first(p1.text, 'current-user-principal') || '', 'href'));
  if (!principal) throw new Error('iCloud did not return a calendar account');
  const p2 = await dav(conn, 'PROPFIND', new URL(principal, p1.url).href, 0,
    '<d:propfind xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"><d:prop><c:calendar-home-set/></d:prop></d:propfind>');
  const home = unxml(first(first(p2.text, 'calendar-home-set') || '', 'href'));
  if (!home) throw new Error('iCloud did not return a calendar home');
  return new URL(home, p2.url).href;
}

async function syncCaldav(conn, prev = {}) {
  let home = prev.home && /^https:\/\/[\w.-]+\.icloud\.com\//.test(prev.home) ? prev.home : null;
  let list;
  const listCals = async h => dav(conn, 'PROPFIND', h, 1,
    `<d:propfind ${CS}><d:prop><d:displayname/><d:resourcetype/><a:calendar-color/><cs:getctag/><d:sync-token/><d:current-user-privilege-set/><c:supported-calendar-component-set/></d:prop></d:propfind>`);
  try { if (!home) throw 0; list = await listCals(home); } catch { home = await caldavHome(conn); list = await listCals(home); }
  const cals = [];
  for (const resp of tags(list.text, 'response')) {
    if (!/<(?:[\w-]+:)?calendar\b/.test(first(resp, 'resourcetype') || '')) continue;
    const comps = first(resp, 'supported-calendar-component-set');
    if (comps && !/VEVENT/.test(comps)) continue;
    const href = unxml(first(resp, 'href'));
    cals.push({ id: href, url: new URL(href, home).href, name: unxml(first(resp, 'displayname')) || 'Calendar',
      color: (unxml(first(resp, 'calendar-color')) || '').slice(0, 7) || null, ctag: unxml(first(resp, 'getctag')) || unxml(first(resp, 'sync-token')), readOnly: isReadOnly(resp) });
  }
  const pc = prev.cals || {}, changes = {};
  await Promise.all(cals.map(async cal => {
    const old = pc[cal.id];
    if (old && old.ctag && old.ctag === cal.ctag) { cal.token = old.token; return; }   // nothing changed here
    let token = old && old.token, full = !token, r;
    const ask = t => dav(conn, 'REPORT', cal.url, 1, `<d:sync-collection xmlns:d="DAV:"><d:sync-token>${t ? t.replace(/[<&]/g, '') : ''}</d:sync-token><d:sync-level>1</d:sync-level><d:prop><d:getetag/></d:prop></d:sync-collection>`);
    try { r = await ask(token); } catch (e) { full = true; r = await ask(null); }     // token expired: start over
    const changed = [], deleted = [];
    for (const resp of tags(r.text, 'response')) {
      const href = unxml(first(resp, 'href'));
      if (!/\.ics$/i.test(href)) continue;
      if (/\b404\b/.test(first(resp, 'status') || '') && !first(resp, 'propstat')) deleted.push(href);
      else changed.push(href);
    }
    cal.token = unxml(first(r.text, 'sync-token'));
    const items = {};
    for (let i = 0; i < changed.length; i += 150) {
      const batch = changed.slice(i, i + 150).map(h => `<d:href>${h.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</d:href>`).join('');
      const m = await dav(conn, 'REPORT', cal.url, 1, `<c:calendar-multiget xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"><d:prop><c:calendar-data/></d:prop>${batch}</c:calendar-multiget>`);
      for (const resp of tags(m.text, 'response')) { const d = first(resp, 'calendar-data'); if (d) items[unxml(first(resp, 'href'))] = unxml(d); }
    }
    changes[cal.id] = { full, items, deleted };
  }));
  return {
    state: { home, cals: Object.fromEntries(cals.map(c => [c.id, { ctag: c.ctag, token: c.token }])) },
    calendars: cals.map(({ id, name, color, readOnly }) => ({ id, name, color, readOnly })),
    changes,
  };
}

async function sha256(text) {
  const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(h)].map(b => b.toString(16).padStart(2, '0')).join('').slice(0, 32);
}
async function fetchIcs(conn, prev = {}) {
  const headers = { Accept: 'text/calendar, */*' };
  if (prev.etag) headers['If-None-Match'] = prev.etag;
  if (prev.modified) headers['If-Modified-Since'] = prev.modified;
  const r = await fetch(checkIcsUrl(conn.url), { headers });
  if (r.status === 304) return { unchanged: true, state: prev };
  if (!r.ok) throw new Error(`The calendar link answered ${r.status}`);
  const text = await r.text();
  if (!/BEGIN:VCALENDAR/.test(text.slice(0, 2000))) throw new Error('The link did not return an iCal calendar');
  const state = { etag: r.headers.get('ETag'), modified: r.headers.get('Last-Modified'), hash: await sha256(text) };
  return { text, state, unchanged: prev.hash === state.hash };
}
async function syncIcs(conn, prev) {
  const f = await fetchIcs(conn, prev);
  const meta = f.text ? { name: (f.text.match(/^X-WR-CALNAME:(.*)$/m) || [])[1], color: (f.text.match(/^X-APPLE-CALENDAR-COLOR:(#[0-9a-fA-F]{6})/m) || [])[1] } : {};
  const cal = { id: 'ics', name: (conn.label || meta.name || 'Calendar').trim(), color: meta.color || null };
  return { state: f.state, calendars: [cal], changes: f.unchanged ? {} : { ics: { full: true, items: { feed: f.text }, deleted: [] } } };
}

export async function syncConnection(conn, prev) {
  return conn.type === 'caldav' ? syncCaldav(conn, prev) : syncIcs(conn, prev);
}

// Save a new event (fields: see buildEvent in newevent.js) in one of the account's calendars.
// Returns { uid, href, text }; href is also the event's key in later syncs. The calendar must be one iCloud lists for this account, so the sign-in
// is never sent to an address the page made up. Saving the same uid again replaces it, so a retry
// after a lost answer doesn't make a second event.
export async function createEvent(conn, calId, event) {
  if (!conn || conn.type !== 'caldav') throw new Error('Events can only be added to iCloud calendars');
  const ev = buildEvent(event);
  const cal = (await caldavCalendars(conn)).find(c => c.id === calId);
  if (!cal) throw new Error('That calendar is no longer in your iCloud account');
  if (cal.readOnly) throw new Error(`"${cal.name}" is read-only`);
  const file = ev.uid + '.ics', dir = s => s.replace(/\/?$/, '/');
  const r = await fetch(dir(cal.url) + file, { method: 'PUT', body: ev.text, headers: { Authorization: basicAuth(conn), 'Content-Type': 'text/calendar; charset=utf-8' } });
  if (r.status === 403) throw new Error(`iCloud doesn't allow adding events to "${cal.name}"`);
  if (!r.ok) throw new Error(`iCloud didn't save the event (${r.status})`);
  return { uid: ev.uid, href: dir(cal.id) + file, text: ev.text };
}

// Change or delete an event that is already in iCloud. `key` is its address from the last sync.
// The item is read fresh, only what was asked is changed in it, and it is written back only if nobody
// else changed it in between (If-Match). Returns { key, text }, or { key, deleted } when the item is gone.
// `to`: another calendar of the account to move the item to.
async function changeItem(conn, calId, key, change, to) {
  if (!conn || conn.type !== 'caldav') throw new Error('Only events in iCloud calendars can be changed');
  const slash = s => s.replace(/\/?$/, '/'), cals = await caldavCalendars(conn);
  const cal = cals.find(c => c.id === calId), dest = to && to !== calId ? cals.find(c => c.id === to) : null, dir = slash(calId);
  if (!cal || (to && to !== calId && !dest)) throw new Error('That calendar is no longer in your iCloud account');
  for (const c of [cal, dest]) if (c && c.readOnly) throw new Error(`"${c.name}" is read-only`);
  if (!key.startsWith(dir) || !/^[^/?#\\]+\.ics$/i.test(key.slice(dir.length))) throw new Error('That event is not in this calendar');
  const file = key.slice(dir.length), url = slash(cal.url) + file, auth = { Authorization: basicAuth(conn) };
  for (let attempt = 0; ; attempt++) {
    const g = await fetch(url, { headers: auth });
    if (g.status === 404 || g.status === 410) throw new Error('This event is no longer in iCloud. Refresh to see the current events.');
    if (!g.ok) throw new Error(`iCloud didn't open the event (${g.status})`);
    const was = await g.text(), text = change(was), etag = g.headers.get('ETag');
    const headers = { ...auth, ...(etag && !etag.startsWith('W/') ? { 'If-Match': etag } : {}) };
    if (dest) return moveItem(cal, dest, file, headers, text === was ? null : text, was);
    const r = text === null ? await fetch(url, { method: 'DELETE', headers })
      : await fetch(url, { method: 'PUT', body: text, headers: { ...headers, 'Content-Type': 'text/calendar; charset=utf-8' } });
    if (r.status === 412 && attempt < 1) continue;             // changed on another device just now: start again from that
    if (r.status === 403) throw new Error(`iCloud doesn't allow this change in "${cal.name}"`);
    if (!r.ok && !(text === null && r.status === 404)) throw new Error(`iCloud didn't ${text === null ? 'delete' : 'save'} the event (${r.status})`);
    return text === null ? { key, deleted: true } : { key, text };
  }
}
async function moveItem(cal, dest, file, headers, text, was) {
  const slash = s => s.replace(/\/?$/, '/'), url = slash(dest.url) + file, { 'If-Match': _, ...auth } = headers;
  const m = await fetch(slash(cal.url) + file, { method: 'MOVE', headers: { ...headers, Destination: url, Overwrite: 'F' } });
  if (!m.ok) throw new Error(m.status === 412 ? 'This event has changed in iCloud. Refresh and try again.' : `iCloud didn't move the event to "${dest.name}" (${m.status}). Nothing was changed.`);
  if (text !== null) {
    const r = await fetch(url, { method: 'PUT', body: text, headers: { ...auth, 'Content-Type': 'text/calendar; charset=utf-8' } });
    if (!r.ok) throw new Error(`The event moved to "${dest.name}", but your other changes weren't saved (${r.status}). Close this, refresh and try again.`);
  }
  return { key: slash(dest.id) + file, text: text === null ? was : text };
}
export const updateEvent = (conn, calId, key, b) => changeItem(conn, calId, key, text => editItem(text, b), b.to ? String(b.to) : null);
export const deleteEvent = (conn, calId, key, b) => changeItem(conn, calId, key, text => deleteFromItem(text, b));

// Quick check when a connection is added
export async function testConnection(conn) {
  if (conn.type === 'caldav') return (await caldavCalendars(conn)).length;
  await fetchIcs(conn, {});
  return 1;
}

// ---------------------------------------------------------------- reading a stretch of time (for /mcp)
// Asks only for the days wanted, and keeps nothing. Returns [{ id, name, color, items: [{ key, text }] }];
// key is the item's address in iCloud, as in a sync.
export async function readRange(conn, fromMs, toMs) {
  if (conn.type !== 'caldav') {
    const { text } = await fetchIcs(conn);
    const pick = re => (text.match(re) || [])[1];
    return [{ id: 'ics', name: (conn.label || pick(/^X-WR-CALNAME:(.*)$/m) || 'Calendar').trim(), color: pick(/^X-APPLE-CALENDAR-COLOR:(#[0-9a-fA-F]{6})/m) || null, items: [{ key: null, text: trimFeed(text, fromMs, toMs) }] }];
  }
  const cals = await caldavCalendars(conn);
  const range = `<c:time-range start="${ymdCompact(fromMs)}" end="${ymdCompact(toMs)}"/>`;
  return Promise.all(cals.map(async ({ id, name, color, url, readOnly }) => {
    const r = await dav(conn, 'REPORT', url, 1, `<c:calendar-query xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"><d:prop><c:calendar-data/></d:prop><c:filter><c:comp-filter name="VCALENDAR"><c:comp-filter name="VEVENT">${range}</c:comp-filter></c:comp-filter></c:filter></c:calendar-query>`);
    return { id, name, color, readOnly, items: tags(r.text, 'response').map(x => ({ key: unxml(first(x, 'href')), text: unxml(first(x, 'calendar-data')) })).filter(x => x.text) };
  }));
}
// A feed can hold years of events: drop the single ones that start far outside the range before parsing.
function trimFeed(text, fromMs, toMs) {
  const lo = ymdCompact(fromMs - 62 * 864e5).slice(0, 8), hi = ymdCompact(toMs + 2 * 864e5).slice(0, 8);
  return text.split(/(?=^BEGIN:VEVENT)/m).filter((b, i) => {
    if (!i || /^(RRULE|RECURRENCE-ID)/m.test(b)) return true;
    const d = (b.match(/^DTSTART[^:\r\n]*:(\d{8})/m) || [])[1];
    const e = (b.match(/^DTEND[^:\r\n]*:(\d{8})/m) || [])[1];
    return !d || (d <= hi && ((e || d) >= lo));
  }).join('');
}
