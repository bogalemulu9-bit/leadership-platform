import { systemCtx, withCtx } from '../../db/knex';
import { smsProvider } from '../../integrations/sms';
import { loadSms, loadTelegram } from '../../integrations/store';
import { sendTelegram } from '../../integrations/telegram';
import { PermanentError, registerJob } from '../../lib/jobs';

// Delivery jobs. They run in the worker with the platform context and touch only the rows named in the payload.

const setDelivery = (id: string, patch: Record<string, unknown>) =>
  withCtx(systemCtx, (trx) =>
    trx('broadcast_deliveries')
      .where('id', id)
      .update({ ...patch, updated_at: trx.fn.now() }),
  );

registerJob(
  'sms.delivery',
  async ({ deliveryId }) => {
    const { d, sms, text } = await withCtx(systemCtx, async (trx) => {
      const d = await trx('broadcast_deliveries as d')
        .join('broadcasts as b', 'b.id', 'd.broadcast_id')
        .join('users as s', 's.id', 'b.sender_id')
        .where('d.id', deliveryId)
        .first('d.*', 'b.message', 's.full_name as sender_name');
      if (!d || d.status !== 'queued') return { d: null, sms: null, text: '' };
      return { d, sms: await loadSms(trx, d.bankId), text: `${d.message}\n- ${d.senderName}` };
    });
    if (!d) return;
    if (!sms) throw new PermanentError('No SMS provider connected');
    // A VIP may opt out between sending and delivery.
    if (d.contactId) {
      const c = await withCtx(systemCtx, (trx) => trx('contacts').where('id', d.contactId).first('opted_out_at', 'consent_at'));
      if (!c?.consentAt || c.optedOutAt) return void (await setDelivery(deliveryId, { status: 'skipped', error: 'Opted out' }));
    }
    const r = await smsProvider(sms.config).send(d.address, text);
    await setDelivery(deliveryId, { status: 'sent', provider_ref: r.ref ?? null, error: r.note ?? null });
  },
  async ({ deliveryId }, error) => void (await setDelivery(deliveryId, { status: 'failed', error })),
);

registerJob(
  'telegram.delivery',
  async ({ deliveryId }) => {
    const { d, t } = await withCtx(systemCtx, async (trx) => {
      const d = await trx('broadcast_deliveries as d')
        .join('broadcasts as b', 'b.id', 'd.broadcast_id')
        .join('users as s', 's.id', 'b.sender_id')
        .where('d.id', deliveryId)
        .first('d.*', 'b.message', 's.full_name as sender_name');
      return { d, t: d ? await loadTelegram(trx, d.bankId) : null };
    });
    if (!d || d.status !== 'queued') return;
    if (!t) throw new PermanentError('Telegram bot not connected');
    await sendTelegram(t.config.token, d.address, `📣 ${d.senderName}:\n${d.message}`);
    await setDelivery(deliveryId, { status: 'sent' });
  },
  async ({ deliveryId }, error) => void (await setDelivery(deliveryId, { status: 'failed', error })),
);

/** A message typed in the app into a Telegram group. */
registerJob(
  'telegram.message',
  async ({ messageId }) => {
    const { m, t } = await withCtx(systemCtx, async (trx) => {
      const m = await trx('messages as m')
        .join('channels as c', 'c.id', 'm.channel_id')
        .leftJoin('users as u', 'u.id', 'm.sender_user_id')
        .where('m.id', messageId)
        .first('m.*', 'c.external_id', 'u.full_name as sender_name');
      return { m, t: m ? await loadTelegram(trx, m.bankId) : null };
    });
    if (!m || m.delivery !== 'queued') return;
    if (!t || !m.externalId) throw new PermanentError('Telegram bot not connected');
    const sent = await sendTelegram(t.config.token, m.externalId, `${m.senderName}: ${m.body}`);
    await withCtx(systemCtx, (trx) =>
      trx('messages')
        .where('id', messageId)
        .update({ delivery: 'sent', external_message_id: String(sent?.message_id ?? '') }),
    );
  },
  async ({ messageId }) => void (await withCtx(systemCtx, (trx) => trx('messages').where('id', messageId).update({ delivery: 'failed' }))),
);
