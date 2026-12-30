// A small plain page in the wheel's style, for the consent and connected-assistants screens.
export const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export function page(title, body, status = 200) {
  return new Response(`<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)} · Calendar Wheel</title>
<style>:root{color-scheme:light dark;--bg:#fbfbf9;--card:#fff;--ink:#1d1d1b;--soft:#66655f;--line:#e2e0d8;--go:#2f7d46}
@media(prefers-color-scheme:dark){:root{--bg:#151514;--card:#222220;--ink:#f3f2ec;--soft:#aaa89f;--line:#3a3935;--go:#3c9a58}}
body{margin:0;min-height:100vh;display:grid;place-items:center;background:var(--bg);color:var(--ink);font:17px/1.5 system-ui,sans-serif}
main{box-sizing:border-box;width:min(440px,100vw - 32px);margin:24px 0;padding:28px;background:var(--card);border:1px solid var(--line);border-radius:24px}
h1{font-size:23px;font-weight:600;line-height:1.25;margin:0 0 12px}p{margin:0 0 14px}ul{margin:0 0 16px;padding-left:20px}li{margin:4px 0}.soft{color:var(--soft);font-size:15px}
form{display:flex;gap:10px;margin-top:20px}button{flex:1;min-height:48px;border-radius:14px;border:1px solid var(--line);background:none;color:inherit;font:inherit;cursor:pointer}
button.go{background:var(--go);border-color:var(--go);color:#fff;font-weight:600}.row{display:flex;align-items:center;justify-content:space-between;gap:12px;border-top:1px solid var(--line);padding:12px 0}.row form{margin:0}.row button{padding:0 16px}a{color:inherit}</style></head>
<body><main><h1>${esc(title)}</h1>${body}</main></body></html>`, {
    status, headers: {
      'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'private, no-store', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'no-referrer',
      'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'self' https://claude.ai https://claude.com",
    },
  });
}
