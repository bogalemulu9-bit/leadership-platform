import { PermanentError } from '../lib/jobs';
import { http } from './http';

// SMS providers behind one interface. A new provider is a new case here, nothing else changes.
export type SmsConfig =
  | { provider: 'test' }
  | { provider: 'africastalking'; username: string; apiKey: string; senderId?: string | null }
  | {
      provider: 'http';
      url: string;
      method?: 'POST' | 'GET';
      contentType?: 'json' | 'form';
      bodyTemplate: string;
      headerName?: string | null;
      headerValue?: string | null;
      senderId?: string | null;
    };

export const SMS_SECRET_FIELDS: Record<string, string[]> = { africastalking: ['apiKey'], http: ['headerValue'], test: [] };

export interface SmsProvider {
  send(to: string, text: string): Promise<{ ref?: string; note?: string }>;
}

/** Messages sent in test mode, newest last (kept in memory, for tests and the admin "test" button). */
export const testOutbox: { to: string; text: string; at: Date }[] = [];

async function check(res: Response, what: string) {
  if (res.ok) return;
  const body = (await res.text().catch(() => '')).slice(0, 200);
  const msg = `${what} answered ${res.status}${body ? `: ${body}` : ''}`;
  // 4xx (except rate limits) will not get better by retrying: wrong key, bad number, no credit.
  if (res.status >= 400 && res.status < 500 && res.status !== 429) throw new PermanentError(msg);
  throw new Error(msg);
}

const fill = (tpl: string, v: Record<string, string>, enc: (s: string) => string) => tpl.replace(/\{(to|text|sender)\}/g, (_m, k) => enc(v[k] ?? ''));

function assertSafeUrl(url: string): void {
  let parsed: URL;
  try { parsed = new URL(url); } catch { throw new PermanentError('SMS gateway: invalid URL'); }
  if (!['http:', 'https:'].includes(parsed.protocol)) throw new PermanentError('SMS gateway: URL must use http or https');
  const h = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (/^169\.254\./.test(h) || h === 'fd00::ec2:254' || h === '100.100.100.200') {
    throw new PermanentError('SMS gateway: URL is not allowed');
  }
}

export function smsProvider(cfg: SmsConfig): SmsProvider {
  switch (cfg.provider) {
    case 'test':
      return {
        async send(to, text) {
          testOutbox.push({ to, text, at: new Date() });
          if (testOutbox.length > 200) testOutbox.shift();
          return { ref: `test-${Date.now()}`, note: 'Test mode: not really sent' };
        },
      };
    case 'africastalking':
      return {
        async send(to, text) {
          const body = new URLSearchParams({ username: cfg.username, to, message: text, ...(cfg.senderId ? { from: cfg.senderId } : {}) });
          const host = cfg.username === 'sandbox' ? 'api.sandbox.africastalking.com' : 'api.africastalking.com';
          const res = await http.fetch(`https://${host}/version1/messaging`, {
            method: 'POST',
            headers: { apiKey: cfg.apiKey, Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' },
            body: body.toString(),
          });
          await check(res, "Africa's Talking");
          const j: any = await res.json().catch(() => ({}));
          const r = j?.SMSMessageData?.Recipients?.[0];
          if (r && !/success/i.test(r.status)) throw new PermanentError(`Africa's Talking: ${r.status}`);
          return { ref: r?.messageId };
        },
      };
    case 'http':
      return {
        async send(to, text) {
          assertSafeUrl(cfg.url);
          const v = { to, text, sender: cfg.senderId ?? '' };
          const method = cfg.method ?? 'POST';
          const json = (cfg.contentType ?? 'json') === 'json';
          const headers: Record<string, string> = {};
          if (cfg.headerName && cfg.headerValue) headers[cfg.headerName] = cfg.headerValue;
          let url = cfg.url;
          let body: string | undefined;
          if (method === 'GET') url = fill(cfg.url, v, encodeURIComponent);
          else {
            headers['Content-Type'] = json ? 'application/json' : 'application/x-www-form-urlencoded';
            body = fill(cfg.bodyTemplate, v, json ? (s) => JSON.stringify(s).slice(1, -1) : encodeURIComponent);
          }
          const res = await http.fetch(url, { method, headers, body });
          await check(res, 'SMS gateway');
          return {};
        },
      };
  }
}
