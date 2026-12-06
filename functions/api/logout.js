// GET /api/logout: end the Cloudflare Access session
export const onRequestGet = ({ request }) => Response.redirect(new URL('/cdn-cgi/access/logout', request.url).href, 302);
