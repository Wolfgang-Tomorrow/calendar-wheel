// Who is signed in? Cloudflare Access puts a signed token (JWT) on every request it lets through,
// in the Cf-Access-Jwt-Assertion header and the CF_Authorization cookie. We verify the signature
// against the Access team's public keys, so nobody can fake an identity by sending a header.
//
// Needs two environment variables:
//   ACCESS_TEAM_DOMAIN  e.g. "yourteam.cloudflareaccess.com"
//   ACCESS_AUD          the Application Audience (AUD) tag of the Access application

let certs = { at: 0, keys: [] };

const b64urlToBytes = s => {
  s = s.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(s + '='.repeat((4 - s.length % 4) % 4));
  return Uint8Array.from(bin, c => c.charCodeAt(0));
};
const b64urlJson = s => JSON.parse(new TextDecoder().decode(b64urlToBytes(s)));

async function teamKeys(team) {
  if (Date.now() - certs.at < 3600e3 && certs.keys.length) return certs.keys;
  const r = await fetch(`https://${team}/cdn-cgi/access/certs`);
  if (!r.ok) throw new Error('Could not load Access certificates');
  certs = { at: Date.now(), keys: (await r.json()).keys || [] };
  return certs.keys;
}

export function tokenFrom(request) {
  const h = request.headers.get('Cf-Access-Jwt-Assertion');
  if (h) return h;
  const m = (request.headers.get('Cookie') || '').match(/(?:^|;\s*)CF_Authorization=([^;]+)/);
  return m ? m[1] : null;
}

// Returns the signed-in email (lower case) or null.
// `access` is the Worker's ctx.access (set by Cloudflare when Access protects the Worker itself);
// its audience tag stands in for ACCESS_AUD when that variable isn't set.
export async function currentUser(request, env, access) {
  const AUD = env.ACCESS_AUD || (access && access.aud);
  if (!env.ACCESS_TEAM_DOMAIN || !AUD) throw new Error('ACCESS_TEAM_DOMAIN (and ACCESS_AUD) are not set');
  const token = tokenFrom(request);
  if (!token) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  let header, payload;
  try { header = b64urlJson(parts[0]); payload = b64urlJson(parts[1]); } catch { return null; }
  const team = env.ACCESS_TEAM_DOMAIN.replace(/^https?:\/\//, '').replace(/\/$/, '');
  const jwk = (await teamKeys(team)).find(k => k.kid === header.kid);
  if (!jwk || header.alg !== 'RS256') return null;
  const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64urlToBytes(parts[2]), new TextEncoder().encode(parts[0] + '.' + parts[1]));
  if (!ok) return null;
  const now = Date.now() / 1000;
  const aud = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
  if (!aud.includes(AUD) || payload.iss !== `https://${team}` || (payload.exp && payload.exp < now) || (payload.nbf && payload.nbf > now + 60)) return null;
  return payload.email ? String(payload.email).toLowerCase() : null;
}

export function json(obj, status = 200, headers = {}) {
  return new Response(JSON.stringify(obj), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'private, no-store', ...headers } });
}

// Changes must come from this site's own page (stops other sites submitting with your cookie).
export function sameSite(request) {
  const origin = request.headers.get('Origin');
  return request.headers.get('X-Wheel') === '1' && (!origin || origin === new URL(request.url).origin);
}
