var __defProp = Object.defineProperty;
var __name = (target, value) => __defProp(target, "name", { value, configurable: true });
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};

// functions/api/me.js
var me_exports = {};
__export(me_exports, {
  onRequestGet: () => onRequestGet
});

// functions/_lib/auth.js
var certs = { at: 0, keys: [] };
var b64urlToBytes = /* @__PURE__ */ __name((s) => {
  s = s.replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(s + "=".repeat((4 - s.length % 4) % 4));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}, "b64urlToBytes");
var b64urlJson = /* @__PURE__ */ __name((s) => JSON.parse(new TextDecoder().decode(b64urlToBytes(s))), "b64urlJson");
async function teamKeys(team) {
  if (Date.now() - certs.at < 36e5 && certs.keys.length) return certs.keys;
  const r = await fetch(`https://${team}/cdn-cgi/access/certs`);
  if (!r.ok) throw new Error("Could not load Access certificates");
  certs = { at: Date.now(), keys: (await r.json()).keys || [] };
  return certs.keys;
}
__name(teamKeys, "teamKeys");
function tokenFrom(request) {
  const h = request.headers.get("Cf-Access-Jwt-Assertion");
  if (h) return h;
  const m = (request.headers.get("Cookie") || "").match(/(?:^|;\s*)CF_Authorization=([^;]+)/);
  return m ? m[1] : null;
}
__name(tokenFrom, "tokenFrom");
async function currentUser(request, env) {
  if (!env.ACCESS_TEAM_DOMAIN || !env.ACCESS_AUD) throw new Error("ACCESS_TEAM_DOMAIN and ACCESS_AUD are not set");
  const token = tokenFrom(request);
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  let header, payload;
  try {
    header = b64urlJson(parts[0]);
    payload = b64urlJson(parts[1]);
  } catch {
    return null;
  }
  const team = env.ACCESS_TEAM_DOMAIN.replace(/^https?:\/\//, "").replace(/\/$/, "");
  const jwk = (await teamKeys(team)).find((k) => k.kid === header.kid);
  if (!jwk || header.alg !== "RS256") return null;
  const key = await crypto.subtle.importKey("jwk", jwk, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
  const ok = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, b64urlToBytes(parts[2]), new TextEncoder().encode(parts[0] + "." + parts[1]));
  if (!ok) return null;
  const now = Date.now() / 1e3;
  const aud = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
  if (!aud.includes(env.ACCESS_AUD) || payload.iss !== `https://${team}` || payload.exp && payload.exp < now || payload.nbf && payload.nbf > now + 60) return null;
  return payload.email ? String(payload.email).toLowerCase() : null;
}
__name(currentUser, "currentUser");
function json(obj, status = 200, headers = {}) {
  return new Response(JSON.stringify(obj), { status, headers: { "Content-Type": "application/json", "Cache-Control": "private, no-store", ...headers } });
}
__name(json, "json");
function sameSite(request) {
  const origin = request.headers.get("Origin");
  return request.headers.get("X-Wheel") === "1" && (!origin || origin === new URL(request.url).origin);
}
__name(sameSite, "sameSite");

// functions/_lib/store.js
var enc = new TextEncoder();
var dec = new TextDecoder();
var hex = /* @__PURE__ */ __name((buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join(""), "hex");
var b64 = /* @__PURE__ */ __name((bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))), "b64");
var unb64 = /* @__PURE__ */ __name((s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0)), "unb64");
function need(env) {
  if (!env.CONNECTIONS) throw new Error("KV binding CONNECTIONS is not set");
  if (!env.ENCRYPTION_KEY || env.ENCRYPTION_KEY.length < 32) throw new Error("ENCRYPTION_KEY secret is missing or shorter than 32 characters");
}
__name(need, "need");
async function userId(env, email) {
  const k = await crypto.subtle.importKey("raw", enc.encode(env.ENCRYPTION_KEY), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hex(await crypto.subtle.sign("HMAC", k, enc.encode("user:" + email)));
}
__name(userId, "userId");
async function aesKey(env, email) {
  const base = await crypto.subtle.importKey("raw", enc.encode(env.ENCRYPTION_KEY), "HKDF", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "HKDF", hash: "SHA-256", salt: enc.encode(email), info: enc.encode("calendar-wheel/connections/v1") },
    base,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"]
  );
}
__name(aesKey, "aesKey");
async function load(env, email) {
  need(env);
  const raw = await env.CONNECTIONS.get("u:" + await userId(env, email));
  if (!raw) return { connections: [], updated: 0 };
  const { iv, ct } = JSON.parse(raw);
  const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(iv), additionalData: enc.encode(email) }, await aesKey(env, email), unb64(ct));
  return JSON.parse(dec.decode(pt));
}
__name(load, "load");
async function save(env, email, data) {
  need(env);
  data.updated = Date.now();
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: enc.encode(email) }, await aesKey(env, email), enc.encode(JSON.stringify(data)));
  await env.CONNECTIONS.put("u:" + await userId(env, email), JSON.stringify({ iv: b64(iv), ct: b64(ct) }));
  return data;
}
__name(save, "save");
function publicView(c) {
  return {
    id: c.id,
    type: c.type,
    label: c.label,
    detail: c.type === "caldav" ? c.username : (() => {
      try {
        return new URL(c.url).host;
      } catch {
        return "link";
      }
    })()
  };
}
__name(publicView, "publicView");

// functions/api/me.js
async function onRequestGet({ request, env }) {
  try {
    const email = await currentUser(request, env);
    if (!email) return json({ signedIn: false }, 401);
    const data = await load(env, email);
    return json({ signedIn: true, email, connections: data.connections.map(publicView) });
  } catch (e) {
    return json({ error: e.message }, 500);
  }
}
__name(onRequestGet, "onRequestGet");

// functions/api/connections.js
var connections_exports = {};
__export(connections_exports, {
  onRequestPost: () => onRequestPost
});

// functions/_lib/sources.js
var ICLOUD = "https://caldav.icloud.com";
var tags = /* @__PURE__ */ __name((xml, name) => [...xml.matchAll(new RegExp(`<(?:[\\w-]+:)?${name}\\b[^>]*>([\\s\\S]*?)</(?:[\\w-]+:)?${name}>`, "g"))].map((m) => m[1]), "tags");
var first = /* @__PURE__ */ __name((xml, name) => tags(xml, name)[0], "first");
var unxml = /* @__PURE__ */ __name((s) => (s || "").replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#13;/g, "\r").replace(/&amp;/g, "&").trim(), "unxml");
async function dav(conn, method2, url, depth, body) {
  const r = await fetch(url, {
    method: method2,
    body,
    headers: { Authorization: "Basic " + btoa(unescape(encodeURIComponent(`${conn.username}:${conn.password}`))), Depth: String(depth), "Content-Type": "application/xml; charset=utf-8" }
  });
  if (r.status === 401) throw new Error("iCloud refused the sign-in. Check the Apple ID and the app-specific password.");
  if (!r.ok && r.status !== 207) throw new Error(`iCloud answered ${r.status}`);
  return { text: await r.text(), url: r.url };
}
__name(dav, "dav");
async function caldavCalendars(conn) {
  const p1 = await dav(conn, "PROPFIND", ICLOUD + "/", 0, '<d:propfind xmlns:d="DAV:"><d:prop><d:current-user-principal/></d:prop></d:propfind>');
  const principal = unxml(first(first(p1.text, "current-user-principal") || "", "href"));
  if (!principal) throw new Error("iCloud did not return a calendar account");
  const p2 = await dav(
    conn,
    "PROPFIND",
    new URL(principal, p1.url).href,
    0,
    '<d:propfind xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"><d:prop><c:calendar-home-set/></d:prop></d:propfind>'
  );
  const home = unxml(first(first(p2.text, "calendar-home-set") || "", "href"));
  if (!home) throw new Error("iCloud did not return a calendar home");
  const homeUrl = new URL(home, p2.url).href;
  const p3 = await dav(
    conn,
    "PROPFIND",
    homeUrl,
    1,
    '<d:propfind xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav" xmlns:a="http://apple.com/ns/ical/"><d:prop><d:displayname/><d:resourcetype/><a:calendar-color/><c:supported-calendar-component-set/></d:prop></d:propfind>'
  );
  const cals = [];
  for (const resp of tags(p3.text, "response")) {
    const type = first(resp, "resourcetype") || "";
    if (!/<(?:[\w-]+:)?calendar\b/.test(type)) continue;
    const comps = first(resp, "supported-calendar-component-set");
    if (comps && !/VEVENT/.test(comps)) continue;
    const href = unxml(first(resp, "href"));
    cals.push({ id: href, name: unxml(first(resp, "displayname")) || "Calendar", color: (unxml(first(resp, "calendar-color")) || "").slice(0, 7) || null, url: new URL(href, homeUrl).href });
  }
  return cals;
}
__name(caldavCalendars, "caldavCalendars");
function checkIcsUrl(raw) {
  let u;
  try {
    u = new URL(String(raw).trim().replace(/^webcals?:\/\//i, "https://"));
  } catch {
    throw new Error("That is not a valid link");
  }
  if (u.protocol !== "https:") throw new Error("The link must start with https:// or webcal://");
  if (/^(\d+\.){3}\d+$|^\[|^localhost$|\.local$|\.internal$/i.test(u.hostname)) throw new Error("That host is not allowed");
  return u.href;
}
__name(checkIcsUrl, "checkIcsUrl");
var CS = 'xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav" xmlns:cs="http://calendarserver.org/ns/" xmlns:a="http://apple.com/ns/ical/"';
async function caldavHome(conn) {
  const p1 = await dav(conn, "PROPFIND", ICLOUD + "/", 0, '<d:propfind xmlns:d="DAV:"><d:prop><d:current-user-principal/></d:prop></d:propfind>');
  const principal = unxml(first(first(p1.text, "current-user-principal") || "", "href"));
  if (!principal) throw new Error("iCloud did not return a calendar account");
  const p2 = await dav(
    conn,
    "PROPFIND",
    new URL(principal, p1.url).href,
    0,
    '<d:propfind xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"><d:prop><c:calendar-home-set/></d:prop></d:propfind>'
  );
  const home = unxml(first(first(p2.text, "calendar-home-set") || "", "href"));
  if (!home) throw new Error("iCloud did not return a calendar home");
  return new URL(home, p2.url).href;
}
__name(caldavHome, "caldavHome");
async function syncCaldav(conn, prev = {}) {
  let home = prev.home && /^https:\/\/[\w.-]+\.icloud\.com\//.test(prev.home) ? prev.home : null;
  let list;
  const listCals = /* @__PURE__ */ __name(async (h) => dav(
    conn,
    "PROPFIND",
    h,
    1,
    `<d:propfind ${CS}><d:prop><d:displayname/><d:resourcetype/><a:calendar-color/><cs:getctag/><d:sync-token/><c:supported-calendar-component-set/></d:prop></d:propfind>`
  ), "listCals");
  try {
    if (!home) throw 0;
    list = await listCals(home);
  } catch {
    home = await caldavHome(conn);
    list = await listCals(home);
  }
  const cals = [];
  for (const resp of tags(list.text, "response")) {
    if (!/<(?:[\w-]+:)?calendar\b/.test(first(resp, "resourcetype") || "")) continue;
    const comps = first(resp, "supported-calendar-component-set");
    if (comps && !/VEVENT/.test(comps)) continue;
    const href = unxml(first(resp, "href"));
    cals.push({
      id: href,
      url: new URL(href, home).href,
      name: unxml(first(resp, "displayname")) || "Calendar",
      color: (unxml(first(resp, "calendar-color")) || "").slice(0, 7) || null,
      ctag: unxml(first(resp, "getctag")) || unxml(first(resp, "sync-token"))
    });
  }
  const pc = prev.cals || {}, changes = {};
  await Promise.all(cals.map(async (cal) => {
    const old = pc[cal.id];
    if (old && old.ctag && old.ctag === cal.ctag) {
      cal.token = old.token;
      return;
    }
    let token = old && old.token, full = !token, r;
    const ask = /* @__PURE__ */ __name((t) => dav(conn, "REPORT", cal.url, 1, `<d:sync-collection xmlns:d="DAV:"><d:sync-token>${t ? t.replace(/[<&]/g, "") : ""}</d:sync-token><d:sync-level>1</d:sync-level><d:prop><d:getetag/></d:prop></d:sync-collection>`), "ask");
    try {
      r = await ask(token);
    } catch (e) {
      full = true;
      r = await ask(null);
    }
    const changed = [], deleted = [];
    for (const resp of tags(r.text, "response")) {
      const href = unxml(first(resp, "href"));
      if (!/\.ics$/i.test(href)) continue;
      if (/\b404\b/.test(first(resp, "status") || "") && !first(resp, "propstat")) deleted.push(href);
      else changed.push(href);
    }
    cal.token = unxml(first(r.text, "sync-token"));
    const items = {};
    for (let i = 0; i < changed.length; i += 150) {
      const batch = changed.slice(i, i + 150).map((h) => `<d:href>${h.replace(/&/g, "&amp;").replace(/</g, "&lt;")}</d:href>`).join("");
      const m = await dav(conn, "REPORT", cal.url, 1, `<c:calendar-multiget xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"><d:prop><c:calendar-data/></d:prop>${batch}</c:calendar-multiget>`);
      for (const resp of tags(m.text, "response")) {
        const d = first(resp, "calendar-data");
        if (d) items[unxml(first(resp, "href"))] = unxml(d);
      }
    }
    changes[cal.id] = { full, items, deleted };
  }));
  return {
    state: { home, cals: Object.fromEntries(cals.map((c) => [c.id, { ctag: c.ctag, token: c.token }])) },
    calendars: cals.map(({ id, name, color }) => ({ id, name, color })),
    changes
  };
}
__name(syncCaldav, "syncCaldav");
async function sha256(text) {
  const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 32);
}
__name(sha256, "sha256");
async function fetchIcs(conn, prev = {}) {
  const headers = { Accept: "text/calendar, */*" };
  if (prev.etag) headers["If-None-Match"] = prev.etag;
  if (prev.modified) headers["If-Modified-Since"] = prev.modified;
  const r = await fetch(checkIcsUrl(conn.url), { headers });
  if (r.status === 304) return { unchanged: true, state: prev };
  if (!r.ok) throw new Error(`The calendar link answered ${r.status}`);
  const text = await r.text();
  if (!/BEGIN:VCALENDAR/.test(text.slice(0, 2e3))) throw new Error("The link did not return an iCal calendar");
  const state = { etag: r.headers.get("ETag"), modified: r.headers.get("Last-Modified"), hash: await sha256(text) };
  return { text, state, unchanged: prev.hash === state.hash };
}
__name(fetchIcs, "fetchIcs");
async function syncIcs(conn, prev) {
  const f = await fetchIcs(conn, prev);
  const meta = f.text ? { name: (f.text.match(/^X-WR-CALNAME:(.*)$/m) || [])[1], color: (f.text.match(/^X-APPLE-CALENDAR-COLOR:(#[0-9a-fA-F]{6})/m) || [])[1] } : {};
  const cal = { id: "ics", name: (conn.label || meta.name || "Calendar").trim(), color: meta.color || null };
  return { state: f.state, calendars: [cal], changes: f.unchanged ? {} : { ics: { full: true, items: { feed: f.text }, deleted: [] } } };
}
__name(syncIcs, "syncIcs");
async function syncConnection(conn, prev) {
  return conn.type === "caldav" ? syncCaldav(conn, prev) : syncIcs(conn, prev);
}
__name(syncConnection, "syncConnection");
async function testConnection(conn) {
  if (conn.type === "caldav") return (await caldavCalendars(conn)).length;
  await fetchIcs(conn, {});
  return 1;
}
__name(testConnection, "testConnection");

// functions/api/connections.js
async function onRequestPost({ request, env }) {
  try {
    if (!sameSite(request)) return json({ error: "Not allowed" }, 403);
    const email = await currentUser(request, env);
    if (!email) return json({ error: "Sign in first" }, 401);
    const b = await request.json().catch(() => ({}));
    const label = String(b.label || "").trim().slice(0, 60);
    let conn;
    if (b.type === "caldav") {
      const username = String(b.username || "").trim(), password = String(b.password || "").replace(/\s+/g, "");
      if (!username || !password) return json({ error: "Enter the Apple ID and an app-specific password" }, 400);
      conn = { type: "caldav", label: label || "iCloud", username, password };
    } else if (b.type === "ics") {
      conn = { type: "ics", label: label || "Calendar", url: checkIcsUrl(b.url) };
    } else return json({ error: "Unknown connection type" }, 400);
    conn.id = crypto.randomUUID().slice(0, 8);
    conn.created = Date.now();
    try {
      await testConnection(conn);
    } catch (e) {
      return json({ error: e.message }, 400);
    }
    const data = await load(env, email);
    if (data.connections.length >= 10) return json({ error: "At most 10 connections" }, 400);
    data.connections.push(conn);
    await save(env, email, data);
    return json({ connections: data.connections.map(publicView) });
  } catch (e) {
    return json({ error: e.message }, 500);
  }
}
__name(onRequestPost, "onRequestPost");

// functions/api/connections/[id].js
var id_exports = {};
__export(id_exports, {
  onRequestDelete: () => onRequestDelete
});
async function onRequestDelete({ request, env, params }) {
  try {
    if (!sameSite(request)) return json({ error: "Not allowed" }, 403);
    const email = await currentUser(request, env);
    if (!email) return json({ error: "Sign in first" }, 401);
    const data = await load(env, email);
    data.connections = data.connections.filter((c) => c.id !== params.id);
    await save(env, email, data);
    return json({ connections: data.connections.map(publicView) });
  } catch (e) {
    return json({ error: e.message }, 500);
  }
}
__name(onRequestDelete, "onRequestDelete");

// functions/api/sync.js
var sync_exports = {};
__export(sync_exports, {
  onRequestPost: () => onRequestPost2
});
async function onRequestPost2({ request, env }) {
  try {
    if (!sameSite(request)) return json({ error: "Not allowed" }, 403);
    const email = await currentUser(request, env);
    if (!email) return json({ error: "Sign in first" }, 401);
    const body = await request.json().catch(() => ({}));
    const prev = body && typeof body.state === "object" && body.state ? body.state : {};
    const data = await load(env, email);
    const out = {};
    await Promise.all(data.connections.map(async (c) => {
      try {
        out[c.id] = await syncConnection(c, prev[c.id]);
      } catch (e) {
        out[c.id] = { error: e.message, state: prev[c.id] || {} };
      }
    }));
    return json({ connections: out });
  } catch (e) {
    return json({ error: e.message }, 500);
  }
}
__name(onRequestPost2, "onRequestPost");

// functions/api/login.js
var login_exports = {};
__export(login_exports, {
  onRequestGet: () => onRequestGet2
});
var onRequestGet2 = /* @__PURE__ */ __name(({ request }) => Response.redirect(new URL("/?signedin", request.url).href, 302), "onRequestGet");

// functions/api/logout.js
var logout_exports = {};
__export(logout_exports, {
  onRequestGet: () => onRequestGet3
});
var onRequestGet3 = /* @__PURE__ */ __name(({ request }) => Response.redirect(new URL("/cdn-cgi/access/logout", request.url).href, 302), "onRequestGet");

// worker/index.js
var routes = [
  [/^\/api\/me$/, me_exports],
  [/^\/api\/connections$/, connections_exports],
  [/^\/api\/connections\/([\w-]+)$/, id_exports, "id"],
  [/^\/api\/sync$/, sync_exports],
  [/^\/api\/login$/, login_exports],
  [/^\/api\/logout$/, logout_exports]
];
var method = /* @__PURE__ */ __name((m) => "onRequest" + m[0] + m.slice(1).toLowerCase(), "method");
var worker_default = {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/api/")) {
      for (const [re, mod, param] of routes) {
        const m = url.pathname.match(re);
        if (!m) continue;
        const fn = mod[method(request.method)] || mod.onRequest;
        if (!fn) return new Response("Method not allowed", { status: 405 });
        return fn({ request, env, params: param ? { [param]: m[1] } : {}, waitUntil: /* @__PURE__ */ __name((p) => ctx.waitUntil(p), "waitUntil") });
      }
      return new Response("Not found", { status: 404 });
    }
    return env.ASSETS.fetch(request);
  }
};

// ../../../root/.npm/_npx/c943b712072b77c4/node_modules/wrangler/templates/middleware/middleware-ensure-req-body-drained.ts
var drainBody = /* @__PURE__ */ __name(async (request, env, _ctx, middlewareCtx) => {
  try {
    return await middlewareCtx.next(request, env);
  } finally {
    try {
      if (request.body !== null && !request.bodyUsed) {
        const reader = request.body.getReader();
        while (!(await reader.read()).done) {
        }
      }
    } catch (e) {
      console.error("Failed to drain the unused request body.", e);
    }
  }
}, "drainBody");
var middleware_ensure_req_body_drained_default = drainBody;

// ../../../root/.npm/_npx/c943b712072b77c4/node_modules/wrangler/templates/middleware/middleware-miniflare3-json-error.ts
function reduceError(e) {
  return {
    name: e?.name,
    message: e?.message ?? String(e),
    stack: e?.stack,
    cause: e?.cause === void 0 ? void 0 : reduceError(e.cause)
  };
}
__name(reduceError, "reduceError");
var jsonError = /* @__PURE__ */ __name(async (request, env, _ctx, middlewareCtx) => {
  try {
    return await middlewareCtx.next(request, env);
  } catch (e) {
    const error = reduceError(e);
    const body = JSON.stringify(error);
    const headers = {
      "Content-Type": "application/json",
      "MF-Experimental-Error-Stack": "true"
    };
    const encoded = encodeURIComponent(body);
    if (encoded.length <= 8192) {
      headers["MF-Experimental-Error-Stack-Payload"] = encoded;
    }
    return new Response(body, { status: 500, headers });
  }
}, "jsonError");
var middleware_miniflare3_json_error_default = jsonError;

// .wrangler/tmp/bundle-aMSDWa/middleware-insertion-facade.js
var __INTERNAL_WRANGLER_MIDDLEWARE__ = [
  middleware_ensure_req_body_drained_default,
  middleware_miniflare3_json_error_default
];
var middleware_insertion_facade_default = worker_default;

// ../../../root/.npm/_npx/c943b712072b77c4/node_modules/wrangler/templates/middleware/common.ts
var __facade_middleware__ = [];
function __facade_register__(...args) {
  __facade_middleware__.push(...args.flat());
}
__name(__facade_register__, "__facade_register__");
function __facade_invokeChain__(request, env, ctx, dispatch, middlewareChain) {
  const [head, ...tail] = middlewareChain;
  const middlewareCtx = {
    dispatch,
    next(newRequest, newEnv) {
      return __facade_invokeChain__(newRequest, newEnv, ctx, dispatch, tail);
    }
  };
  return head(request, env, ctx, middlewareCtx);
}
__name(__facade_invokeChain__, "__facade_invokeChain__");
function __facade_invoke__(request, env, ctx, dispatch, finalMiddleware) {
  return __facade_invokeChain__(request, env, ctx, dispatch, [
    ...__facade_middleware__,
    finalMiddleware
  ]);
}
__name(__facade_invoke__, "__facade_invoke__");

// .wrangler/tmp/bundle-aMSDWa/middleware-loader.entry.ts
var __Facade_ScheduledController__ = class ___Facade_ScheduledController__ {
  constructor(scheduledTime, cron, noRetry) {
    this.scheduledTime = scheduledTime;
    this.cron = cron;
    this.#noRetry = noRetry;
  }
  scheduledTime;
  cron;
  static {
    __name(this, "__Facade_ScheduledController__");
  }
  #noRetry;
  noRetry() {
    if (!(this instanceof ___Facade_ScheduledController__)) {
      throw new TypeError("Illegal invocation");
    }
    this.#noRetry();
  }
};
function wrapExportedHandler(worker) {
  if (__INTERNAL_WRANGLER_MIDDLEWARE__ === void 0 || __INTERNAL_WRANGLER_MIDDLEWARE__.length === 0) {
    return worker;
  }
  for (const middleware of __INTERNAL_WRANGLER_MIDDLEWARE__) {
    __facade_register__(middleware);
  }
  const fetchDispatcher = /* @__PURE__ */ __name(function(request, env, ctx) {
    if (worker.fetch === void 0) {
      throw new Error("Handler does not export a fetch() function.");
    }
    return worker.fetch(request, env, ctx);
  }, "fetchDispatcher");
  return {
    ...worker,
    fetch(request, env, ctx) {
      const dispatcher = /* @__PURE__ */ __name(function(type, init) {
        if (type === "scheduled" && worker.scheduled !== void 0) {
          const controller = new __Facade_ScheduledController__(
            Date.now(),
            init.cron ?? "",
            () => {
            }
          );
          return worker.scheduled(controller, env, ctx);
        }
      }, "dispatcher");
      return __facade_invoke__(request, env, ctx, dispatcher, fetchDispatcher);
    }
  };
}
__name(wrapExportedHandler, "wrapExportedHandler");
function wrapWorkerEntrypoint(klass) {
  if (__INTERNAL_WRANGLER_MIDDLEWARE__ === void 0 || __INTERNAL_WRANGLER_MIDDLEWARE__.length === 0) {
    return klass;
  }
  for (const middleware of __INTERNAL_WRANGLER_MIDDLEWARE__) {
    __facade_register__(middleware);
  }
  return class extends klass {
    #fetchDispatcher = /* @__PURE__ */ __name((request, env, ctx) => {
      this.env = env;
      this.ctx = ctx;
      if (super.fetch === void 0) {
        throw new Error("Entrypoint class does not define a fetch() function.");
      }
      return super.fetch(request);
    }, "#fetchDispatcher");
    #dispatcher = /* @__PURE__ */ __name((type, init) => {
      if (type === "scheduled" && super.scheduled !== void 0) {
        const controller = new __Facade_ScheduledController__(
          Date.now(),
          init.cron ?? "",
          () => {
          }
        );
        return super.scheduled(controller);
      }
    }, "#dispatcher");
    fetch(request) {
      return __facade_invoke__(
        request,
        this.env,
        this.ctx,
        this.#dispatcher,
        this.#fetchDispatcher
      );
    }
  };
}
__name(wrapWorkerEntrypoint, "wrapWorkerEntrypoint");
var WRAPPED_ENTRY;
if (typeof middleware_insertion_facade_default === "object") {
  WRAPPED_ENTRY = wrapExportedHandler(middleware_insertion_facade_default);
} else if (typeof middleware_insertion_facade_default === "function") {
  WRAPPED_ENTRY = wrapWorkerEntrypoint(middleware_insertion_facade_default);
}
var middleware_loader_entry_default = WRAPPED_ENTRY;
export {
  __INTERNAL_WRANGLER_MIDDLEWARE__,
  middleware_loader_entry_default as default
};
//# sourceMappingURL=index.js.map
