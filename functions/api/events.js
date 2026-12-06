// GET /api/events?start=YYYY-MM-DD&end=YYYY-MM-DD[&force=1]
// Events from all of the signed-in person's connections. Cached for 10 minutes per person.
import { currentUser, json } from '../_lib/auth.js';
import { load, userId } from '../_lib/store.js';
import { readConnection } from '../_lib/sources.js';

const DAY = /^\d{4}-\d{2}-\d{2}$/;
export async function onRequestGet({ request, env, waitUntil }) {
  try {
    const email = await currentUser(request, env);
    if (!email) return json({ error: 'Sign in first' }, 401);
    const url = new URL(request.url), start = url.searchParams.get('start'), end = url.searchParams.get('end');
    if (!DAY.test(start || '') || !DAY.test(end || '')) return json({ error: 'start and end must be YYYY-MM-DD' }, 400);
    const from = Date.parse(start), to = Date.parse(end);
    if (!(to > from) || to - from > 4 * 366 * 864e5) return json({ error: 'Range must be under four years' }, 400);

    const data = await load(env, email);
    const cache = caches.default;
    const key = new Request(`${url.origin}/__events/${await userId(env, email)}/${data.updated}/${start}/${end}`);
    if (url.searchParams.get('force') !== '1') { const hit = await cache.match(key); if (hit) return new Response(hit.body, { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'private, no-store' } }); }

    const calendars = [], events = [], errors = [];
    await Promise.all(data.connections.map(async c => {
      try { const r = await readConnection(c, from, to); calendars.push(...r.calendars); events.push(...r.events); }
      catch (e) { errors.push({ connection: c.id, label: c.label, error: e.message }); }
    }));
    events.sort((a, b) => a.start.localeCompare(b.start));
    const body = JSON.stringify({ calendars, events, errors });
    waitUntil(cache.put(key, new Response(body, { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'max-age=600' } })));
    return new Response(body, { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'private, no-store' } });
  } catch (e) { return json({ error: e.message }, 500); }
}
