// GET /api/login: Cloudflare Access asks you to sign in before this runs, then we go back to the wheel
export const onRequestGet = ({ request }) => Response.redirect(new URL('/?signedin', request.url).href, 302);
