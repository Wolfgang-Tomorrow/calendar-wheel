// POST /api/connections: add a calendar connection for the signed-in person.
// Body: {type:"caldav", label, username, password}  or  {type:"ics", label, url}
//   or {type:"google", label, url}: a Google Calendar's "secret address in iCal format" (read like any iCal link)
import { currentUser, json, sameSite } from '../_lib/auth.js';
import { load, save, publicView } from '../_lib/store.js';
import { checkIcsUrl, testConnection } from '../_lib/sources.js';

export async function onRequestPost({ request, env, access }) {
  try {
    if (!sameSite(request)) return json({ error: 'Not allowed' }, 403);
    const email = await currentUser(request, env, access);
    if (!email) return json({ error: 'Sign in first' }, 401);
    const b = await request.json().catch(() => ({}));
    const label = String(b.label || '').trim().slice(0, 60);
    let conn;
    if (b.type === 'caldav') {
      const username = String(b.username || '').trim(), password = String(b.password || '').replace(/\s+/g, '');
      if (!username || !password) return json({ error: 'Enter the Apple ID and an app-specific password' }, 400);
      conn = { type: 'caldav', label: label || 'iCloud', username, password };
    } else if (b.type === 'ics') {
      conn = { type: 'ics', label: label || 'Calendar', url: checkIcsUrl(b.url) };
    } else if (b.type === 'google') {
      const url = checkIcsUrl(b.url), host = new URL(url).hostname;
      if (host !== 'calendar.google.com' || !/\/ical\/.+\.ics$/.test(new URL(url).pathname))
        return json({ error: 'Paste the "Secret address in iCal format" from Google Calendar (it starts with https://calendar.google.com/calendar/ical/)' }, 400);
      conn = { type: 'ics', source: 'google', label: label || 'Google', url };
    } else return json({ error: 'Unknown connection type' }, 400);
    conn.id = crypto.randomUUID().slice(0, 8);
    conn.created = Date.now();
    try { await testConnection(conn); } catch (e) { return json({ error: e.message }, 400); }
    const data = await load(env, email);
    if (data.connections.length >= 10) return json({ error: 'At most 10 connections' }, 400);
    data.connections.push(conn);
    await save(env, email, data);
    return json({ connections: data.connections.map(publicView) });
  } catch (e) { return json({ error: e.message }, 500); }
}
