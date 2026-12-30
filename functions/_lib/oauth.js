// Sign-in for AI assistants (Claude, Duet) that use the calendar through /mcp.
//
// This Worker is its own small OAuth 2.1 server. The person proves who they are with the same
// Cloudflare Access sign-in as the wheel (the consent page is under /api), then allows Claude in.
// Claude gets tokens that open only that person's calendars.
//   - Tokens, codes and client ids are AES-GCM sealed with keys derived from ENCRYPTION_KEY, so
//     nobody can make or change one, and nothing secret has to be stored.
//   - Each permission is a small "grant" record in KV. Deleting it (Settings › Connected assistants)
//     ends access, within about a minute.
//   - Only Claude's own callback addresses are accepted, so no other site can ask for access.
import { userId } from './store.js';

const enc = new TextEncoder(), dec = new TextDecoder();
export const CALLBACKS = ['https://claude.ai/api/mcp/auth_callback', 'https://claude.com/api/mcp/auth_callback'];
export const SCOPE = 'calendar';
const ACCESS_S = 3600, REFRESH_S = 180 * 86400, CODE_S = 120;

const b64u = bytes => { let s = ''; for (const b of new Uint8Array(bytes)) s += String.fromCharCode(b); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
const unb64u = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
const now = () => Math.floor(Date.now() / 1000);

async function key(env, purpose) {
  if (!env.ENCRYPTION_KEY || env.ENCRYPTION_KEY.length < 32) throw new Error('ENCRYPTION_KEY secret is missing or shorter than 32 characters');
  const base = await crypto.subtle.importKey('raw', enc.encode(env.ENCRYPTION_KEY), 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(0), info: enc.encode('calendar-wheel/oauth/v1/' + purpose) },
    base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
// `purpose` picks the key, so one kind of token can never pass for another
export async function seal(env, purpose, obj, seconds) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await key(env, purpose), enc.encode(JSON.stringify(seconds ? { ...obj, x: now() + seconds } : obj))));
  const all = new Uint8Array(12 + ct.length); all.set(iv); all.set(ct, 12);
  return b64u(all);
}
export async function unseal(env, purpose, token) {
  const k = await key(env, purpose);
  try {
    const all = unb64u(String(token || ''));
    const o = JSON.parse(dec.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: all.slice(0, 12) }, k, all.slice(12))));
    return o.x && o.x < now() ? null : o;
  } catch { return null; }
}

// ---------------------------------------------------------------- grants
const grantKey = async (env, email, id) => `g:${await userId(env, email)}:${id}`;
const getGrant = async (env, email, id) => { const v = await env.CONNECTIONS.get(await grantKey(env, email, id)); return v ? JSON.parse(v) : null; };
const putGrant = async (env, email, id, g, ttl) => env.CONNECTIONS.put(await grantKey(env, email, id), JSON.stringify(g), { expirationTtl: ttl, metadata: { created: g.created, used: g.used } });
export const revoke = async (env, email, id) => env.CONNECTIONS.delete(await grantKey(env, email, id));
export async function listGrants(env, email) {
  const prefix = `g:${await userId(env, email)}:`;
  const r = await env.CONNECTIONS.list({ prefix });
  return r.keys.filter(k => k.metadata && k.metadata.used).map(k => ({ id: k.name.slice(prefix.length), created: k.metadata.created }));
}

// ---------------------------------------------------------------- endpoints open to everyone
const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type, Authorization, MCP-Protocol-Version' };
const out = (obj, status = 200, cache = 'no-store') => new Response(JSON.stringify(obj), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': cache, ...cors } });
const oauthError = (error, error_description, status = 400) => out({ error, error_description }, status);

export const resourceOf = origin => origin + '/mcp';
export function metadata(url) {
  const o = url.origin;
  if (/^\/\.well-known\/oauth-protected-resource(\/mcp)?$/.test(url.pathname))
    return out({ resource: resourceOf(o), authorization_servers: [o], scopes_supported: [SCOPE], bearer_methods_supported: ['header'], resource_name: 'Calendar Wheel' });
  if (url.pathname === '/.well-known/oauth-authorization-server')
    return out({
      issuer: o, authorization_endpoint: o + '/api/oauth/authorize', token_endpoint: o + '/oauth/token', registration_endpoint: o + '/oauth/register',
      response_types_supported: ['code'], grant_types_supported: ['authorization_code', 'refresh_token'], code_challenge_methods_supported: ['S256'],
      token_endpoint_auth_methods_supported: ['none'], scopes_supported: [SCOPE], authorization_response_iss_parameter_supported: true,
    });
  return new Response('Not found', { status: 404 });
}

// Claude introduces itself (RFC 7591). Nothing is stored: the client id is its sealed callback list.
export async function register(request, env) {
  const b = await request.json().catch(() => null);
  const uris = b && Array.isArray(b.redirect_uris) ? b.redirect_uris : [];
  if (!uris.length || !uris.every(u => CALLBACKS.includes(u))) return oauthError('invalid_redirect_uri', 'Only Claude can connect to this calendar.');
  return out({
    client_id: await seal(env, 'client', { u: uris }), client_id_issued_at: now(), client_name: 'Claude', redirect_uris: uris,
    grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], token_endpoint_auth_method: 'none',
  }, 201);
}

async function tokens(env, email, gid, seq) {
  return out({
    access_token: await seal(env, 'access', { e: email, g: gid }, ACCESS_S), token_type: 'Bearer', expires_in: ACCESS_S,
    refresh_token: await seal(env, 'refresh', { e: email, g: gid, s: seq }, REFRESH_S), scope: SCOPE,
  });
}
export async function token(request, env) {
  if (!/^application\/x-www-form-urlencoded/i.test(request.headers.get('Content-Type') || '')) return oauthError('invalid_request', 'Send the request as a form.');
  const f = new URLSearchParams(await request.text());
  const resource = f.get('resource');
  if (resource && resource !== resourceOf(new URL(request.url).origin)) return oauthError('invalid_target', 'Unknown resource.');
  if (f.get('grant_type') === 'authorization_code') {
    const c = await unseal(env, 'code', f.get('code'));
    if (!c || c.c !== await digest(f.get('client_id')) || c.r !== f.get('redirect_uri')) return oauthError('invalid_grant', 'The sign-in code is not valid. Connect again.');
    if (await digest(f.get('code_verifier')) !== c.h) return oauthError('invalid_grant', 'The code verifier does not match.');
    const g = await getGrant(env, c.e, c.g);
    if (!g || g.used) return oauthError('invalid_grant', 'The sign-in code was already used. Connect again.');
    await putGrant(env, c.e, c.g, { ...g, used: true, seq: 1 }, REFRESH_S);
    return tokens(env, c.e, c.g, 1);
  }
  if (f.get('grant_type') === 'refresh_token') {
    const t = await unseal(env, 'refresh', f.get('refresh_token'));
    const g = t && await getGrant(env, t.e, t.g);
    if (!g) return oauthError('invalid_grant', 'Access has ended. Connect again.');
    // Each refresh replaces the last one. The one just before still works, in case an answer got lost;
    // anything older means a copy is going round, so access ends.
    if (t.s < (g.seq || 1) - 1) { await revoke(env, t.e, t.g); return oauthError('invalid_grant', 'This refresh token was replaced. Connect again.'); }
    const seq = Math.max(g.seq || 1, t.s) + 1;
    await putGrant(env, t.e, t.g, { ...g, used: true, seq }, REFRESH_S);
    return tokens(env, t.e, t.g, seq);
  }
  return oauthError('unsupported_grant_type', 'Use authorization_code or refresh_token.');
}
export const preflight = () => new Response(null, { status: 204, headers: { ...cors, 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS' } });

async function digest(s) { return b64u(await crypto.subtle.digest('SHA-256', enc.encode(String(s || '')))); }

// Who does this /mcp request act for? An email, or null.
export async function bearerUser(request, env) {
  const m = (request.headers.get('Authorization') || '').match(/^Bearer\s+(\S+)$/i);
  const t = m && await unseal(env, 'access', m[1]);
  return t && await getGrant(env, t.e, t.g) ? t.e : null;
}

// ---------------------------------------------------------------- consent (called from /api/oauth/authorize)
// Checks Claude's request. Returns { ask } or { error }.
export async function checkAuthorize(url, env) {
  const q = url.searchParams, client = await unseal(env, 'client', q.get('client_id')), redirect = q.get('redirect_uri');
  if (!client) return { error: 'This connection request is not valid. Remove the connector in Claude and add it again.' };
  if (!CALLBACKS.includes(redirect) || !client.u.includes(redirect)) return { error: 'This request would send access somewhere other than Claude, so it was stopped.' };
  if (q.get('response_type') !== 'code' || q.get('code_challenge_method') !== 'S256' || !/^[\w-]{43}$/.test(q.get('code_challenge') || '')) return { error: 'This connection request is incomplete.' };
  if (q.get('resource') && q.get('resource') !== resourceOf(url.origin)) return { error: 'This connection request is for a different address.' };
  return { ask: { c: await digest(q.get('client_id')), r: redirect, h: q.get('code_challenge'), t: q.get('state') || '' } };
}
export async function finishAuthorize(env, email, ask, allow, origin) {
  const to = new URL(ask.r);
  if (allow) {
    const gid = crypto.randomUUID();
    await putGrant(env, email, gid, { created: Date.now(), used: false }, 600);
    to.searchParams.set('code', await seal(env, 'code', { e: email, g: gid, c: ask.c, r: ask.r, h: ask.h }, CODE_S));
  } else to.searchParams.set('error', 'access_denied');
  if (ask.t) to.searchParams.set('state', ask.t);
  to.searchParams.set('iss', origin);
  return to.href;
}
