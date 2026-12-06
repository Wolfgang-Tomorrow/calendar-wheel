// GET /api/logout: end the sign-in. Only /api is behind Access, so the site's own
// /cdn-cgi/access/logout doesn't exist; instead we drop this site's Access cookie and
// end the Access session at the team domain.
export function onRequestGet({ request, env }) {
  const team = (env.ACCESS_TEAM_DOMAIN || '').replace(/^https?:\/\//, '').replace(/\/$/, '');
  const to = team ? `https://${team}/cdn-cgi/access/logout` : new URL('/', request.url).href;
  const h = new Headers({ Location: to, 'Cache-Control': 'no-store' });
  h.append('Set-Cookie', 'CF_Authorization=; Path=/; Max-Age=0; Secure; HttpOnly; SameSite=Lax');
  h.append('Set-Cookie', 'CF_Authorization=; Path=/api; Max-Age=0; Secure; HttpOnly; SameSite=Lax');
  return new Response(null, { status: 302, headers: h });
}
