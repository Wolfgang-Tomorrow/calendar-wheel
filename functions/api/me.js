// GET /api/me: who is signed in, and their connections (no passwords or links)
import { currentUser, tokenFrom, json } from '../_lib/auth.js';
import { load, publicView } from '../_lib/store.js';

// A sign-in token was sent but not accepted: say why (no secrets), so setup mistakes are visible.
function whyRejected(request, env, access) {
  try {
    const p = JSON.parse(atob(tokenFrom(request).split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
    const aud = [].concat(p.aud || []);
    const want = env.ACCESS_AUD || (access && access.aud);
    if (p.exp && p.exp < Date.now() / 1000) return 'Your sign-in has expired. Sign in again.';
    if (want && !aud.includes(want)) return 'Signed in, but the server\'s ACCESS_AUD does not match this Access application\'s Audience (AUD) tag. Copy the AUD tag from the Access app into the Worker variable ACCESS_AUD.';
    const team = (env.ACCESS_TEAM_DOMAIN || '').replace(/^https?:\/\//, '').replace(/\/$/, '');
    if (p.iss && p.iss !== `https://${team}`) return `Signed in via ${p.iss}, but ACCESS_TEAM_DOMAIN is ${team}.`;
    return 'Sign-in token not accepted. Sign in again.';
  } catch { return 'Sign-in token not readable. Sign in again.'; }
}

export async function onRequestGet({ request, env, access }) {
  try {
    const email = await currentUser(request, env, access);
    if (!email) return json(tokenFrom(request) ? { signedIn: false, error: whyRejected(request, env, access) } : { signedIn: false }, 401);
    const data = await load(env, email);
    return json({ signedIn: true, email, connections: data.connections.map(publicView) });
  } catch (e) { return json({ error: e.message }, 500); }
}
