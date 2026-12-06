// Each person's calendar connections, encrypted at rest in Workers KV.
//   - The KV key is an HMAC of the email, so the list of keys doesn't reveal who uses the site.
//   - The value is AES-GCM encrypted with a key derived (HKDF) from ENCRYPTION_KEY and the email,
//     so a record can only be opened for the person it belongs to.
// Needs: KV binding CONNECTIONS, secret ENCRYPTION_KEY (a long random string).
const enc = new TextEncoder(), dec = new TextDecoder();
const hex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
const b64 = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes)));
const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));

function need(env) {
  if (!env.CONNECTIONS) throw new Error('KV binding CONNECTIONS is not set');
  if (!env.ENCRYPTION_KEY || env.ENCRYPTION_KEY.length < 32) throw new Error('ENCRYPTION_KEY secret is missing or shorter than 32 characters');
}
export async function userId(env, email) {
  const k = await crypto.subtle.importKey('raw', enc.encode(env.ENCRYPTION_KEY), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', k, enc.encode('user:' + email)));
}
async function aesKey(env, email) {
  const base = await crypto.subtle.importKey('raw', enc.encode(env.ENCRYPTION_KEY), 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: enc.encode(email), info: enc.encode('calendar-wheel/connections/v1') },
    base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

export async function load(env, email) {
  need(env);
  const raw = await env.CONNECTIONS.get('u:' + await userId(env, email));
  if (!raw) return { connections: [], updated: 0 };
  const { iv, ct } = JSON.parse(raw);
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(iv), additionalData: enc.encode(email) }, await aesKey(env, email), unb64(ct));
  return JSON.parse(dec.decode(pt));
}
export async function save(env, email, data) {
  need(env);
  data.updated = Date.now();
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(email) }, await aesKey(env, email), enc.encode(JSON.stringify(data)));
  await env.CONNECTIONS.put('u:' + await userId(env, email), JSON.stringify({ iv: b64(iv), ct: b64(ct) }));
  return data;
}

// What the page may see about a connection: never the password or full link
export function publicView(c) {
  return {
    id: c.id, type: c.type, source: c.source || null, label: c.label,
    detail: c.type === 'caldav' ? c.username : (() => { try { return new URL(c.url).host; } catch { return 'link'; } })(),
  };
}
