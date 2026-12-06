// Cloudflare Pages Function: GET /api/events?start=YYYY-MM-DD&end=YYYY-MM-DD[&force=1]
// Reads iCloud calendars over CalDAV and returns
//   { calendars: [{id, name, color}], events: [{uid, title, start, end, allDay, cal, color, location}] }
//
// Secrets (Cloudflare dashboard > Pages project > Settings > Variables and secrets):
//   ICLOUD_USER          your Apple ID email
//   ICLOUD_APP_PASSWORD  an app-specific password from account.apple.com (never your real password)
// Protect the site with Cloudflare Access (Zero Trust > Access > Applications) so only you can open it.
// Without Access in front, this function refuses to answer unless ALLOW_WITHOUT_ACCESS = "1".

const ROOT = 'https://caldav.icloud.com';
const CACHE_SECONDS = 600;

export async function onRequestGet({ request, env, waitUntil }) {
  if (!request.headers.get('Cf-Access-Authenticated-User-Email') && env.ALLOW_WITHOUT_ACCESS !== '1') {
    return json({ error: 'Protect this site with Cloudflare Access first' }, 403);
  }
  if (!env.ICLOUD_USER || !env.ICLOUD_APP_PASSWORD) return json({ error: 'iCloud secrets are not set' }, 500);
  const url = new URL(request.url);
  const start = url.searchParams.get('start'), end = url.searchParams.get('end');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start || '') || !/^\d{4}-\d{2}-\d{2}$/.test(end || '')) return json({ error: 'start and end must be YYYY-MM-DD' }, 400);

  const cache = caches.default, key = new Request(`${url.origin}/api/events-cache?start=${start}&end=${end}`);
  if (url.searchParams.get('force') !== '1') {
    const hit = await cache.match(key);
    if (hit) return hit;
  }
  try {
    const body = await readAll(env, start, end);
    const res = json(body, 200, { 'Cache-Control': `max-age=${CACHE_SECONDS}` });
    waitUntil(cache.put(key, res.clone()));
    return res;
  } catch (e) {
    return json({ error: String(e.message || e) }, 502);
  }
}

function json(obj, status = 200, headers = {}) {
  return new Response(JSON.stringify(obj), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers } });
}

async function dav(env, method, url, depth, body) {
  const r = await fetch(url, {
    method,
    headers: {
      Authorization: 'Basic ' + btoa(`${env.ICLOUD_USER}:${env.ICLOUD_APP_PASSWORD}`),
      Depth: String(depth), 'Content-Type': 'application/xml; charset=utf-8',
    },
    body,
  });
  if (r.status === 401) throw new Error('iCloud refused the login: check ICLOUD_USER and the app-specific password');
  if (!r.ok && r.status !== 207) throw new Error(`${method} ${new URL(url).pathname} → HTTP ${r.status}`);
  return { text: await r.text(), url: r.url };
}

// tiny XML helpers (Workers have no DOMParser); namespace prefixes vary, so match local names
const tags = (xml, name) => [...xml.matchAll(new RegExp(`<(?:[\\w-]+:)?${name}\\b[^>]*>([\\s\\S]*?)</(?:[\\w-]+:)?${name}>`, 'g'))].map(m => m[1]);
const first = (xml, name) => tags(xml, name)[0];
const unxml = s => (s || '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&').trim();

async function readAll(env, start, end) {
  const p1 = await dav(env, 'PROPFIND', ROOT + '/', 0,
    '<d:propfind xmlns:d="DAV:"><d:prop><d:current-user-principal/></d:prop></d:propfind>');
  const principal = unxml(first(first(p1.text, 'current-user-principal') || '', 'href'));
  if (!principal) throw new Error('No CalDAV principal found');
  const p2 = await dav(env, 'PROPFIND', new URL(principal, ROOT).href, 0,
    '<d:propfind xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"><d:prop><c:calendar-home-set/></d:prop></d:propfind>');
  const home = unxml(first(first(p2.text, 'calendar-home-set') || '', 'href'));
  if (!home) throw new Error('No calendar home found');
  const homeUrl = new URL(home, p2.url).href;
  const p3 = await dav(env, 'PROPFIND', homeUrl, 1,
    '<d:propfind xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav" xmlns:a="http://apple.com/ns/ical/"><d:prop><d:displayname/><d:resourcetype/><a:calendar-color/><c:supported-calendar-component-set/></d:prop></d:propfind>');

  const calendars = [];
  for (const resp of tags(p3.text, 'response')) {
    const type = first(resp, 'resourcetype') || '';
    if (!/calendar\b/.test(type) || /<(?:[\w-]+:)?comp\b[^>]*name="VTODO"/.test(resp) && !/name="VEVENT"/.test(resp)) continue;
    const href = unxml(first(resp, 'href'));
    calendars.push({ id: href, name: unxml(first(resp, 'displayname')) || 'Calendar', color: (unxml(first(resp, 'calendar-color')) || '').slice(0, 7) || null, url: new URL(href, homeUrl).href });
  }

  const s = start.replace(/-/g, '') + 'T000000Z', e = end.replace(/-/g, '') + 'T000000Z';
  const query = `<c:calendar-query xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"><d:prop><c:calendar-data><c:expand start="${s}" end="${e}"/></c:calendar-data></d:prop><c:filter><c:comp-filter name="VCALENDAR"><c:comp-filter name="VEVENT"><c:time-range start="${s}" end="${e}"/></c:comp-filter></c:comp-filter></c:filter></c:calendar-query>`;
  const events = [];
  await Promise.all(calendars.map(async cal => {
    const r = await dav(env, 'REPORT', cal.url, 1, query);
    for (const data of tags(r.text, 'calendar-data')) for (const ev of parseIcs(unxml(data))) events.push({ ...ev, cal: cal.id, color: cal.color });
  }));
  events.sort((a, b) => a.start.localeCompare(b.start));
  return { calendars: calendars.map(({ id, name, color }) => ({ id, name, color })), events };
}

// minimal iCalendar reader: expanded VEVENTs (iCloud returns instances in UTC when asked to expand)
function parseIcs(ics) {
  const lines = ics.replace(/\r?\n[ \t]/g, '').split(/\r?\n/), out = [];
  let cur = null;
  for (const line of lines) {
    if (line === 'BEGIN:VEVENT') { cur = {}; continue; }
    if (line === 'END:VEVENT') { if (cur && cur.DTSTART) out.push(toEvent(cur)); cur = null; continue; }
    if (!cur) continue;
    const i = line.indexOf(':'); if (i < 0) continue;
    const [name, ...params] = line.slice(0, i).split(';');
    cur[name] = { value: line.slice(i + 1), params: Object.fromEntries(params.map(p => p.split('='))) };
  }
  return out;
}
function icsTime(p) {
  const v = p.value;
  if (p.params.VALUE === 'DATE' || /^\d{8}$/.test(v)) return { iso: `${v.slice(0, 4)}-${v.slice(4, 6)}-${v.slice(6, 8)}`, allDay: true };
  const iso = `${v.slice(0, 4)}-${v.slice(4, 6)}-${v.slice(6, 8)}T${v.slice(9, 11)}:${v.slice(11, 13)}:${v.slice(13, 15)}`;
  if (v.endsWith('Z')) return { iso: iso + 'Z', allDay: false };
  if (p.params.TZID) return { iso: zonedToUtc(iso, p.params.TZID), allDay: false };
  return { iso: iso + 'Z', allDay: false };
}
function zonedToUtc(local, tz) {
  // treat the wall time as UTC, then correct by the zone's offset at that moment
  const guess = new Date(local + 'Z');
  try {
    const f = new Intl.DateTimeFormat('en-US', { timeZone: tz.replace(/"/g, ''), hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' });
    const p = Object.fromEntries(f.formatToParts(guess).map(x => [x.type, +x.value]));
    const asLocal = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
    return new Date(guess - (asLocal - guess)).toISOString();
  } catch { return guess.toISOString(); }
}
const unesc = s => (s || '').replace(/\\n/gi, ' ').replace(/\\([,;\\])/g, '$1');
function toEvent(v) {
  const s = icsTime(v.DTSTART);
  let e = v.DTEND ? icsTime(v.DTEND) : null;
  if (!e) {
    const d = v.DURATION && v.DURATION.value.match(/P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?)?/);
    const ms = d ? (((+d[1] || 0) * 7 + (+d[2] || 0)) * 864e5 + (+d[3] || 0) * 36e5 + (+d[4] || 0) * 6e4) : (s.allDay ? 864e5 : 0);
    const end = new Date(Date.parse(s.iso) + ms).toISOString();
    e = { iso: s.allDay ? end.slice(0, 10) : end };
  }
  return { uid: v.UID ? v.UID.value : '', title: unesc(v.SUMMARY && v.SUMMARY.value) || '(no title)', start: s.iso, end: e.iso, allDay: s.allDay, location: unesc(v.LOCATION && v.LOCATION.value) || null };
}
