// GET /tides?port=21&start=2026-12-06: official tide predictions (high and low water) for one week,
// from the Instituto Hidrográfico (Portuguese Navy hydrographic office). Public, no sign-in: it is the
// same for everyone. Their site sends no CORS headers, so the page asks us and we ask them. Answers are
// cached at Cloudflare for a week (predictions for a date don't change).
const PORTS = new Set([12, 15, 18, 19, 20, 21, 28, 29, 43, 73, 74, 112, 152, 211]);
const UPSTREAM = 'https://www.hidrografico.pt/hmapi/tidestation/';

export async function onRequestGet({ request, waitUntil }) {
  const url = new URL(request.url);
  const port = Number(url.searchParams.get('port')), start = url.searchParams.get('start') || '';
  if (!PORTS.has(port) || !/^\d{4}-\d{2}-\d{2}$/.test(start)) return new Response(JSON.stringify({ error: 'bad port or start' }), { status: 400, headers: { 'Content-Type': 'application/json' } });
  const key = new Request(`https://tides.cache/v2/${port}/${start}`);
  const cache = caches.default;
  const hit = await cache.match(key);
  if (hit) return hit;
  const r = await fetch(`${UPSTREAM}?portID=${port}&period=7&startDate=${start}`, { headers: { Accept: 'application/json' } });
  if (!r.ok) return new Response(JSON.stringify({ error: 'tide service ' + r.status }), { status: 502, headers: { 'Content-Type': 'application/json' } });
  const rows = await r.json();
  // their times are UTC without a zone mark; PM = high water (preia-mar), BM = low water (baixa-mar)
  const tides = rows.filter(x => x.tide === 'PM' || x.tide === 'BM').map(x => ({ t: x.date.replace(' ', 'T') + 'Z', hi: x.tide === 'PM', h: x.height }));
  const res = new Response(JSON.stringify({ port, start, tides }), {
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=604800', 'Access-Control-Allow-Origin': '*' },   // the wheel inside Claude asks too
  });
  waitUntil(cache.put(key, res.clone()));
  return res;
}
