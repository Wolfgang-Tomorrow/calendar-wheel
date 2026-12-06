// GET /api/me: who is signed in, and their connections (no passwords or links)
import { currentUser, json } from '../_lib/auth.js';
import { load, publicView } from '../_lib/store.js';

export async function onRequestGet({ request, env, access }) {
  try {
    const email = await currentUser(request, env, access);
    if (!email) return json({ signedIn: false }, 401);
    const data = await load(env, email);
    return json({ signedIn: true, email, connections: data.connections.map(publicView) });
  } catch (e) { return json({ error: e.message }, 500); }
}
