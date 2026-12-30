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
import * as tides from '../functions/public/tides.js';

const routes = [
  [/^\/api\/me$/, me], [/^\/api\/connections$/, connections], [/^\/api\/connections\/([\w-]+)$/, connection, 'id'],
  [/^\/api\/sync$/, sync], [/^\/api\/events$/, events], [/^\/api\/login$/, login], [/^\/api\/logout$/, logout],
];
const method = m => 'onRequest' + m[0] + m.slice(1).toLowerCase();

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname === '/tides') {          // public, outside the signed-in /api area
      if (request.method !== 'GET') return new Response('Method not allowed', { status: 405 });
      return tides.onRequestGet({ request, env, waitUntil: p => ctx.waitUntil(p) });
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
