// /api/assistants: the assistants (Claude, Duet) this person has let in, each with a Disconnect button.
import { currentUser } from '../_lib/auth.js';
import { listGrants, revoke, seal, unseal } from '../_lib/oauth.js';
import { page, esc } from '../_lib/page.js';

export async function onRequestGet({ request, env, access }) {
  try {
    const email = await currentUser(request, env, access);
    if (!email) return page('Sign in first', '<p>Sign in under Settings in the wheel.</p>', 401);
    const rows = await Promise.all((await listGrants(env, email)).sort((a, b) => b.created - a.created).map(async g =>
      `<div class="row"><span>Claude<br><span class="soft">since ${esc(new Date(g.created).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }))}</span></span>
       <form method="post"><input type="hidden" name="ticket" value="${await seal(env, 'revoke', { e: email, g: g.id }, 3600)}"><button>Disconnect</button></form></div>`));
    return page('Connected assistants', `${rows.join('') || '<p>No assistant can see your calendar.</p>'}
      <p class="soft">To connect Claude or Duet, add a custom connector in Claude with the address <b>${esc(new URL(request.url).origin)}/mcp</b>. Disconnecting takes effect within about a minute.</p><p><a href="/">Back to the wheel</a></p>`);
  } catch (e) { return page('Something went wrong', `<p>${esc(e.message)}</p>`, 500); }
}
export async function onRequestPost({ request, env, access }) {
  try {
    const email = await currentUser(request, env, access);
    const t = email && await unseal(env, 'revoke', new URLSearchParams(await request.text()).get('ticket'));
    if (!t || t.e !== email) return page('This page has expired', '<p><a href="/api/assistants">Open it again</a></p>', 400);
    await revoke(env, email, t.g);
    return page('Disconnected', '<p>Claude can no longer see your calendar. This takes effect within about a minute.</p><p><a href="/">Back to the wheel</a></p>');
  } catch (e) { return page('Something went wrong', `<p>${esc(e.message)}</p>`, 500); }
}
