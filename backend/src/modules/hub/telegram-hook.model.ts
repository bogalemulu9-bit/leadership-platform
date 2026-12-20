// Model: data access for telegram-hook: queries, columns, types and data rules. Controllers call these; the request is passed only for the audit trail.
import { withCtx, type Ctx } from '../../db/knex';

/** The bank’s Telegram bot integration. */
export const findTelegramBot = (ctx: Ctx, id: string) => withCtx(ctx, (trx) => trx('integrations').where({ id, kind: 'telegram' }).first());

/** Links a Telegram group to a team channel with its /connect code. */
export const connectGroup = (ctx: Ctx, integ: any, connect: any, chatId: string, m: any) =>
  withCtx(ctx, async (trx) => {
    const c = await trx('channels').where({ bank_id: integ.bankId, kind: 'telegram', link_code: connect[1].toUpperCase(), is_active: true }).first();
    if (!c) return null;
    await trx('channels')
      .where({ bank_id: integ.bankId, kind: 'telegram', external_id: chatId })
      .whereNot('id', c.id)
      .update({ external_id: null, is_active: false });
    await trx('channels')
      .where('id', c.id)
      .update({ external_id: chatId, link_code: null, name: m.chat.title ?? c.name });
    return c;
  });

/** Saves a message from a linked Telegram group. */
export const saveGroupMessage = (ctx: Ctx, integ: any, chatId: string, from: any, m: any) =>
  withCtx(ctx, async (trx) => {
    const c = await trx('channels').where({ bank_id: integ.bankId, kind: 'telegram', external_id: chatId, is_active: true }).first('id');
    if (!c) return;
    await trx('messages').insert({
      bank_id: integ.bankId,
      channel_id: c.id,
      sender_external: from.slice(0, 120),
      body: m.text.slice(0, 4000),
      external_message_id: String(m.message_id ?? ''),
      sent_at: m.date ? new Date(m.date * 1000) : trx.fn.now(),
    });
  });
