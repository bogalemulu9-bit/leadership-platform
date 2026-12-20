import { PermanentError } from '../lib/jobs';
import { http } from './http';

// Telegram Bot API: the bank's own bot is added to its Telegram groups.
export async function tg(token: string, method: string, body: Record<string, unknown> = {}) {
  const res = await http.fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const j: any = await res.json().catch(() => ({}));
  if (!res.ok || !j.ok) {
    const msg = `Telegram: ${j.description ?? res.status}`;
    if (res.status >= 400 && res.status < 500 && res.status !== 429) throw new PermanentError(msg);
    throw new Error(msg);
  }
  return j.result;
}

export const sendTelegram = (token: string, chatId: string, text: string) =>
  tg(token, 'sendMessage', { chat_id: chatId, text: text.slice(0, 4000), disable_web_page_preview: true });
