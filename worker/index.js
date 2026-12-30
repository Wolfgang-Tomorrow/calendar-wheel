// Cloudflare Worker entry: serves the public wheel from ./site, the calendar API under /api,
// and official tide times at /tides.
// The API handlers in functions/api are shared with Cloudflare Pages (same code, same URLs).
import * as me from '../functions/api/me.js';
import * as connections from '../functions/api/connections.js';
import * as connection from '../functions/api/connections/[id].js';
import * as sync from '../functions/api/sync.js';
import * as events from '../functions/api/events.js';
import * as login from '../functions/api/login.js';
import * as logout from '../functions/api/logout.js';
import * as prefs from '../functions/api/prefs.js';
import * as assistants from '../functions/api/assistants.js';
import * as authorize from '../functions/api/oauth/authorize.js';
import * as mcp from '../functions/mcp/server.js';
import { metadata, register, token, preflight } from '../functions/_lib/oauth.js';
import * as tides from '../functions/public/tides.js';

const routes = [
  [/^\/api\/me$/, me], [/^\/api\/connections$/, connections], [/^\/api\/connections\/([\w-]+)$/, connection, 'id'],
  [/^\/api\/sync$/, sync], [/^\/api\/events$/, events], [/^\/api\/login$/, login], [/^\/api\/logout$/, logout],
  [/^\/api\/prefs$/, prefs], [/^\/api\/assistants$/, assistants], [/^\/api\/oauth\/authorize$/, authorize],
];
const method = m => 'onRequest' + m[0] + m.slice(1).toLowerCase();

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname === '/tides') {          // public, outside the signed-in /api area
      if (request.method !== 'GET') return new Response('Method not allowed', { status: 405 });
      return tides.onRequestGet({ request, env, waitUntil: p => ctx.waitUntil(p) });
    }
    // Claude connector: /mcp checks its own tokens; the sign-in addresses must be open to Claude's servers
    if (url.pathname === '/mcp') return mcp.onRequest({ request, env });
    if (url.pathname.startsWith('/.well-known/oauth-') || url.pathname.startsWith('/oauth/')) {
      if (request.method === 'OPTIONS') return preflight();
      if (request.method === 'GET' && url.pathname.startsWith('/.well-known/')) return metadata(url);
      const fn = { '/oauth/register': register, '/oauth/token': token }[url.pathname];
      if (!fn || request.method !== 'POST') return new Response('Not found', { status: 404 });
      try { return await fn(request, env); }
      catch (e) { return new Response(JSON.stringify({ error: 'server_error', error_description: e.message }), { status: 500, headers: { 'Content-Type': 'application/json' } }); }
    }
    if (url.pathname.startsWith('/api/')) {
      for (const [re, mod, param] of routes) {
        const m = url.pathname.match(re);
        if (!m) continue;
        const fn = mod[method(request.method)] || mod.onRequest;
        if (!fn) return new Response('Method not allowed', { status: 405 });
        return fn({ request, env, params: param ? { [param]: m[1] } : {}, waitUntil: p => ctx.waitUntil(p), access: ctx.access });
      }
      return new Response('Not found', { status: 404 });
    }
    return env.ASSETS.fetch(request);
  },
};
