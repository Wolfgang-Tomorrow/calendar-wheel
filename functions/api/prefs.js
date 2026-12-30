// PUT /api/prefs: the page's display settings (primary and hidden calendars, place, seasons …), kept
// encrypted so that Claude shows the same wheel as the page. The page itself never reads them back.
import { currentUser, json, sameSite } from '../_lib/auth.js';
import { savePrefs } from '../_lib/store.js';

const KEYS = { weekStart: 'string', dir: 'number', place: 'string', tz: 'string', holidays: 'string', usHolidays: 'boolean', seasons: 'string', moon: 'boolean', weekend: 'boolean', primaryCal: 'string' };
export async function onRequestPut({ request, env, access }) {
  try {
    if (!sameSite(request)) return json({ error: 'Not allowed' }, 403);
    const email = await currentUser(request, env, access);
    if (!email) return json({ error: 'Sign in first' }, 401);
    const b = await request.json().catch(() => null), p = {};
    if (!b || typeof b !== 'object') return json({ error: 'Not valid' }, 400);
    for (const [k, t] of Object.entries(KEYS)) if (typeof b[k] === t && String(b[k]).length <= 500) p[k] = b[k];
    if (Array.isArray(b.hiddenCals)) p.hiddenCals = b.hiddenCals.filter(x => typeof x === 'string' && x.length <= 500).slice(0, 200);
    await savePrefs(env, email, p);
    return json({ ok: true });
  } catch (e) { return json({ error: e.message }, 500); }
}
