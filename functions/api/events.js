// The signed-in person's iCloud events:
//   POST   add one:    { connection, calendar, uid, title, allDay, start, end, tz }  (see _lib/newevent.js)
//   PUT    change one: { connection, calendar, key, scope, rid, to (another calendar), and only the fields that changed }  (see _lib/editevent.js)
//   DELETE delete one: { connection, calendar, key, scope, rid }
// Answers { key, text }: the item as the next sync will send it, so the page can show it at once;
// or { key, deleted: true } when nothing of the item is left.
import { currentUser, json, sameSite } from '../_lib/auth.js';
import { load } from '../_lib/store.js';
import { createEvent, updateEvent, deleteEvent } from '../_lib/sources.js';

const handler = (status, act) => async ({ request, env, access }) => {
  try {
    if (!sameSite(request)) return json({ error: 'Not allowed' }, 403);
    const email = await currentUser(request, env, access);
    if (!email) return json({ error: 'Sign in first' }, 401);
    const b = await request.json().catch(() => null) || {};
    const conn = (await load(env, email)).connections.find(c => c.id === b.connection);
    try { return json(await act(conn, String(b.calendar || ''), b), status); }
    catch (e) { return json({ error: e.message }, 400); }
  } catch (e) { return json({ error: e.message }, 500); }
};
export const onRequestPost = handler(201, async (conn, cal, b) => { const ev = await createEvent(conn, cal, b); return { key: ev.href, text: ev.text }; });
export const onRequestPut = handler(200, (conn, cal, b) => updateEvent(conn, cal, String(b.key || ''), b));
export const onRequestDelete = handler(200, (conn, cal, b) => deleteEvent(conn, cal, String(b.key || ''), b));
