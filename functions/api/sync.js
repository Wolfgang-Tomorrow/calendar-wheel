// POST /api/sync  body: { state: { [connectionId]: <what the phone already has> } }
// Answers, per connection: { state, calendars, changes: { [calId]: { full, items: {key: icsText}, deleted: [key] } } }
// Only new, changed and deleted items travel; unchanged calendars cost one request to iCloud.
import { currentUser, json, sameSite } from '../_lib/auth.js';
import { load } from '../_lib/store.js';
import { syncConnection } from '../_lib/sources.js';

export async function onRequestPost({ request, env, access }) {
  try {
    if (!sameSite(request)) return json({ error: 'Not allowed' }, 403);
    const email = await currentUser(request, env, access);
    if (!email) return json({ error: 'Sign in first' }, 401);
    const body = await request.json().catch(() => ({}));
    const prev = body && typeof body.state === 'object' && body.state ? body.state : {};
    const data = await load(env, email);
    const out = {};
    await Promise.all(data.connections.map(async c => {
      try { out[c.id] = await syncConnection(c, prev[c.id]); }
      catch (e) { out[c.id] = { error: e.message, state: prev[c.id] || {} }; }
    }));
    return json({ connections: out });
  } catch (e) { return json({ error: e.message }, 500); }
}
