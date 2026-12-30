// POST /api/events: add an event to one of the signed-in person's iCloud calendars.
// Body: { connection, calendar, uid, title, allDay, start, end, tz }  (see _lib/newevent.js)
// Answers { key, text }: the new item as the next sync will send it, so the page can show it at once.
import { currentUser, json, sameSite } from '../_lib/auth.js';
import { load } from '../_lib/store.js';
import { createEvent } from '../_lib/sources.js';

export async function onRequestPost({ request, env, access }) {
  try {
    if (!sameSite(request)) return json({ error: 'Not allowed' }, 403);
    const email = await currentUser(request, env, access);
    if (!email) return json({ error: 'Sign in first' }, 401);
    const b = await request.json().catch(() => null) || {};
    const conn = (await load(env, email)).connections.find(c => c.id === b.connection);
    try { const ev = await createEvent(conn, String(b.calendar || ''), b); return json({ key: ev.href, text: ev.text }, 201); }
    catch (e) { return json({ error: e.message }, 400); }
  } catch (e) { return json({ error: e.message }, 500); }
}
