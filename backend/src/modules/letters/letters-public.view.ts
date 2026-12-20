// View: how letters-public data is shaped for answers (DTOs, pages, documents).
import { englishDateText, ethiopianDateText } from '@blp/shared';
import { type Response } from 'express';
import { logoUrl } from '../../lib/bank';

export const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

export function sendPdf(res: Response, pdf: Buffer, name: string, download: boolean) {
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `${download ? 'attachment' : 'inline'}; filename="${encodeURIComponent(name)}"`);
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Robots-Tag', 'noindex');
  res.send(pdf);
}

/** Simple phone-friendly page in the bank's colours. No scripts. */
export function page(res: Response, status: number, o: { bank?: any; title: string; body: string }) {
  const color = o.bank?.primaryColor ?? '#0B2F5B';
  const accent = o.bank?.accentColor ?? '#F7941D';
  const logo = o.bank ? logoUrl(o.bank.id, o.bank.logoFileId) : null;
  res.status(status).setHeader('X-Robots-Tag', 'noindex').setHeader('Cache-Control', 'no-store').type('html')
    .send(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>${esc(o.title)}</title>
<style>
*{box-sizing:border-box}body{margin:0;font-family:system-ui,-apple-system,"Segoe UI",Roboto,"Noto Sans Ethiopic",sans-serif;background:#F3F5F8;color:#1A1A1A}
header{background:${color};color:#fff;padding:18px 20px;display:flex;align-items:center;gap:12px;border-bottom:4px solid ${accent}}
header img{height:36px;background:#fff;border-radius:6px;padding:3px}header b{font-size:18px}
main{max-width:520px;margin:0 auto;padding:20px}
.card{background:#fff;border-radius:14px;padding:20px;box-shadow:0 1px 3px rgba(0,0,0,.08)}
h1{font-size:20px;margin:0 0 14px}dl{margin:0}dt{font-size:13px;color:#666;margin-top:12px}dd{margin:2px 0 0;font-size:16px}
.btn{display:block;text-align:center;text-decoration:none;font-weight:600;border-radius:12px;padding:15px;margin-top:12px;font-size:16px}
.p{background:${color};color:#fff}.s{background:#fff;color:${color};border:2px solid ${color}}
.ok{color:#137333;font-weight:700}.bad{color:#B00020;font-weight:700}.small{font-size:13px;color:#666;margin-top:16px;line-height:1.5}
</style></head><body><header>${logo ? `<img src="${esc(logo)}" alt="">` : ''}<b>${esc(o.bank?.name ?? 'Bank Leadership Platform')}</b></header>
<main>${o.body}</main></body></html>`);
}

/** The letter's date: Ethiopian with Gregorian for Amharic letters, Gregorian for English ones. */
export const letterDate = (l: any) =>
  l.letterDate ? (l.language === 'am' ? `${ethiopianDateText(l.letterDate)} (${englishDateText(l.letterDate)})` : englishDateText(l.letterDate)) : '';

/** A share link that expired or was switched off. */
export const linkUnavailableView = (bank: any, explain: boolean) => ({
  bank,
  title: 'Link not available',
  body: explain
    ? `<div class="card"><h1>This link is not available</h1><p>It may have expired or been switched off by the sender. Ask the sender for a new link.</p></div>`
    : `<div class="card"><h1>This link is not available</h1></div>`,
});

/** The page someone sees when they open a shared letter link. */
export const sharedLetterView = (l: any, bank: any, token: string) => {
  const t = encodeURIComponent(token);
  return {
    bank,
    title: l.subject,
    body: `<div class="card"><h1>${esc(l.subject)}</h1><dl>
<dt>Reference</dt><dd>${esc(l.memoNumber)}</dd><dt>Date</dt><dd>${esc(letterDate(l))}</dd>
<dt>From</dt><dd>${esc(l.signerName)}${l.signerTitle ? `<br><span style="color:#555;font-size:14px">${esc(l.signerTitle)}</span>` : ''}</dd>
<dt>To</dt><dd>${esc(l.recipientName)}</dd></dl>
<a class="btn p" href="/l/${t}/pdf">View letter</a><a class="btn s" href="/l/${t}/pdf?download=1">Download PDF</a>
<p class="small">Signed letter, code ${esc(l.verifyCode)}. <a href="/v/${esc(l.verifyCode)}">Check that it is genuine</a>.</p></div>`,
  };
};

/** "Is this letter genuine?" when no letter has that code. */
export const letterNotFoundView = () => ({
  title: 'Letter not found',
  body: `<div class="card"><h1 class="bad">No letter with this code</h1><p>Check the code printed at the bottom of the letter (for example K7Q2-M9XD). If it is right and the letter is still not found, the letter may not be genuine: contact the bank.</p></div>`,
});

/** "Is this letter genuine?" for a real letter (or one that was withdrawn). */
export const letterCheckView = (l: any, bank: any) => {
  const withdrawn = l.status === 'withdrawn';
  return {
    bank,
    title: 'Letter check',
    body: `<div class="card"><h1 class="${withdrawn ? 'bad' : 'ok'}">${withdrawn ? 'This letter was withdrawn' : 'Genuine letter'}</h1>
<p>${withdrawn ? 'It was signed, then withdrawn by the signer. It is no longer valid.' : `Issued by ${esc(bank.name)} and signed in the Bank Leadership Platform.`}</p>
<dl><dt>Reference</dt><dd>${esc(l.memoNumber)}</dd><dt>Date</dt><dd>${esc(letterDate(l))}</dd>
<dt>Signed by</dt><dd>${esc(l.signerName)}${l.signerTitle ? `<br><span style="color:#555;font-size:14px">${esc(l.signerTitle)}</span>` : ''}</dd>
<dt>Subject</dt><dd>${esc(l.subject)}</dd><dt>Code</dt><dd>${esc(l.verifyCode)}</dd></dl>
<p class="small">Compare these details with the paper or PDF in front of you. If anything differs, do not act on the letter.</p></div>`,
  };
};
