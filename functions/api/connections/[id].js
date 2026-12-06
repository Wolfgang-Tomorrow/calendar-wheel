// DELETE /api/connections/:id: remove one of the signed-in person's connections
import { currentUser, json, sameSite } from '../../_lib/auth.js';
import { load, save, publicView } from '../../_lib/store.js';

export async function onRequestDelete({ request, env, params, access }) {
  try {
    if (!sameSite(request)) return json({ error: 'Not allowed' }, 403);
    const email = await currentUser(request, env, access);
    if (!email) return json({ error: 'Sign in first' }, 401);
    const data = await load(env, email);
    data.connections = data.connections.filter(c => c.id !== params.id);
    await save(env, email, data);
    return json({ connections: data.connections.map(publicView) });
  } catch (e) { return json({ error: e.message }, 500); }
}
