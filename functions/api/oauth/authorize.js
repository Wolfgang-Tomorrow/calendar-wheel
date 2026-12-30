// /api/oauth/authorize: "Let Claude use your calendar?" Under /api, so Cloudflare Access has already
// asked the person to sign in. The form carries a sealed ticket made for this person, so another site
// can't press the button for them.
import { currentUser } from '../../_lib/auth.js';
import { checkAuthorize, finishAuthorize, seal, unseal } from '../../_lib/oauth.js';
import { page, esc } from '../../_lib/page.js';

const signIn = () => page('Sign in first', '<p>Open the wheel, sign in under Settings, then connect again from Claude.</p>', 401);
export async function onRequestGet({ request, env, access }) {
  try {
    const email = await currentUser(request, env, access);
    if (!email) return signIn();
    const { ask, error } = await checkAuthorize(new URL(request.url), env);
    if (error) return page('Could not connect', `<p>${esc(error)}</p>`, 400);
    const ticket = await seal(env, 'ticket', { ...ask, e: email }, 600);
    return page('Let Claude use your calendar?', `<p>Signed in as <b>${esc(email)}</b>. Claude, including Duet, will be able to:</p>
      <ul><li>read the events in the calendars you connected to the wheel</li><li>show them on the wheel in your chat</li><li>add events to your iCloud calendars, and set the alerts of events there</li></ul>
      <p class="soft">It can't delete events or change anything but their alerts, and it never sees your calendar passwords. You will return to ${esc(new URL(ask.r).host)}. You can end this at any time in the wheel's settings.</p>
      <form method="post"><input type="hidden" name="ticket" value="${ticket}"><button name="do" value="deny">Cancel</button><button class="go" name="do" value="allow">Allow</button></form>`);
  } catch (e) { return page('Something went wrong', `<p>${esc(e.message)}</p>`, 500); }
}
export async function onRequestPost({ request, env, access }) {
  try {
    const email = await currentUser(request, env, access);
    if (!email) return signIn();
    const f = new URLSearchParams(await request.text()), ask = await unseal(env, 'ticket', f.get('ticket'));
    if (!ask || ask.e !== email) return page('This page has expired', '<p>Go back to Claude and connect again.</p>', 400);
    const to = await finishAuthorize(env, email, ask, f.get('do') === 'allow', new URL(request.url).origin);
    return new Response(null, { status: 303, headers: { Location: to, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' } });
  } catch (e) { return page('Something went wrong', `<p>${esc(e.message)}</p>`, 500); }
}
