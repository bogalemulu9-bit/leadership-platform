// View: how microsoft data is shaped for answers (DTOs, pages, documents).
import crypto from 'node:crypto';

export const page = (
  ok: boolean,
  title: string,
  text: string,
) => {
  const nonce = crypto.randomBytes(16).toString('base64');
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title>
<style nonce="${nonce}">body{font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;background:#F3F5F8;color:#1B2430;margin:0;display:flex;min-height:100vh;align-items:center;justify-content:center}
.c{background:#fff;border-radius:16px;padding:28px;max-width:360px;margin:16px;box-shadow:0 2px 12px rgba(0,0,0,.08);text-align:center}
h1{font-size:20px;margin:8px 0;color:${ok ? '#0B2F5B' : '#B42318'}}p{color:#5B6573;line-height:1.5}a{display:inline-block;margin-top:12px;background:#0B2F5B;color:#fff;padding:12px 20px;border-radius:10px;text-decoration:none;font-weight:600}</style></head>
<body><div class="c"><h1>${title}</h1><p>${text}</p><a href="blp://mail">Back to the app</a></div>
<script nonce="${nonce}">if(window.opener){try{window.opener.postMessage('blp-mail-${ok ? 'connected' : 'failed'}','*')}catch(e){}${ok ? 'setTimeout(function(){window.close()},1200)' : ''}}else{${ok ? 'setTimeout(function(){location.href="blp://mail"},800)' : ''}}</script></body></html>`;
  return { html, nonce };
};

export const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
