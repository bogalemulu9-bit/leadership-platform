// Controller: handles each telegram-hook request, using the model and the view.
import * as model from './telegram-hook.model';
import type { Request, Response } from 'express';
import crypto from 'node:crypto';
import pino from 'pino';
import { systemCtx } from '../../db/knex';
import { sendTelegram } from '../../integrations/telegram';
import { decryptJson } from '../../lib/secrets';

const log = pino({ name: 'telegram' });

export const same = (a: string, b: string) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));

/** POST /hooks/telegram/:integrationId */
export const telegram = async (req: Request, res: Response) => {
  const id = String(req.params.integrationId);
  const secret = req.get('x-telegram-bot-api-secret-token') ?? '';
  const integ = /^[0-9a-f-]{36}$/.test(id) ? await model.findTelegramBot(systemCtx, id) : null;
  if (!integ) return res.status(404).end();
  const cfg = decryptJson<{ token: string; webhookSecret: string }>(integ.configEnc);
  if (!same(secret, cfg.webhookSecret)) return res.status(401).end();
  res.json({ ok: true }); // answer fast; Telegram retries on errors

  const m = req.body?.message;
  if (!m?.chat?.id || typeof m.text !== 'string') return;
  const chatId = String(m.chat.id);
  const from = [m.from?.first_name, m.from?.last_name].filter(Boolean).join(' ') || m.from?.username || 'Telegram';
  const connect = m.text.trim().match(/^\/connect(?:@\w+)?\s+([A-F0-9]{8})$/i);
  try {
    if (connect) {
      const linked = await model.connectGroup(systemCtx, integ, connect, chatId, m);
      await sendTelegram(
        cfg.token,
        chatId,
        linked
          ? 'This group is now connected to the Bank Leadership app. Messages here will appear in the app.'
          : 'That code is not valid. Create a new one in the app.',
      ).catch(() => null);
      return;
    }
    await model.saveGroupMessage(systemCtx, integ, chatId, from, m);
  } catch (e) {
    log.error({ event: 'telegram_webhook_error', integrationId: id, chatId: req.body?.message?.chat?.id, err: e }, 'Telegram webhook error');
  }
};
