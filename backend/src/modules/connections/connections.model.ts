// Model: data access for connections: queries, columns, types and data rules. Controllers call these; the request is passed only for the audit trail.
import type { Request } from 'express';
import crypto from 'node:crypto';
import { withCtx, type Ctx } from '../../db/knex';
import { type AiConfig } from '../../integrations/ai';
import { SMS_SECRET_FIELDS } from '../../integrations/sms';
import { loadSms, loadTelegram } from '../../integrations/store';
import { tg } from '../../integrations/telegram';
import { audit } from '../../lib/audit';
import { AppError } from '../../lib/errors';
import { decryptJson, encryptJson, mask } from '../../lib/secrets';
import type { AuthUser } from '../../middleware/auth';
import { publicUrl } from '../letters/letters.service';

/** Database work for GET /connections. */
export const list = (ctx: Ctx, user: AuthUser) =>
  withCtx(ctx, async (trx) => {
    const sms = await loadSms(trx, user.bankId!);
    const telegram = await loadTelegram(trx, user.bankId!);
    const groups = await trx('channels')
      .where({ bank_id: user.bankId, kind: 'telegram' })
      .orderBy('created_at')
      .select('id', 'name', 'external_id', 'link_code', 'is_active', 'org_unit_id');
    const smsPublic: any = sms ? { ...sms.config } : null;
    if (sms && smsPublic) for (const f of SMS_SECRET_FIELDS[sms.provider] ?? []) smsPublic[f] = mask(smsPublic[f]);
    return {
      sms: sms ? { provider: sms.provider, config: smsPublic, enabled: sms.enabled } : null,
      telegram: telegram
        ? { ...telegram.public, token: mask(telegram.config.token), status: (await trx('integrations').where('id', telegram.id).first('status')).status }
        : null,
      telegramGroups: groups.map((g: any) => ({ ...g, connected: !!g.externalId })),
    };
  });

/** Database work for POST /connections/sms/test. */
export const smsTest = (ctx: Ctx, user: AuthUser) => withCtx(ctx, (trx) => loadSms(trx, user.bankId!));

/** Database work for GET /connections/ai/usage. */
export const getAiUsage = (ctx: Ctx, user: AuthUser) =>
  withCtx(ctx, (trx) =>
    trx('ai_requests as r')
      .join('users as u', 'u.id', 'r.user_id')
      .where('r.bank_id', user.bankId)
      .whereRaw(`r.created_at > now() - interval '30 days'`)
      .groupBy('u.full_name', 'r.feature')
      .select('u.full_name', 'r.feature')
      .count('* as requests')
      .sum('r.input_tokens as input_tokens')
      .sum('r.output_tokens as output_tokens')
      .orderBy('requests', 'desc'),
  );

/** Database work for PUT /connections/sms. */
export const setSms = (
  ctx: Ctx,
  user: AuthUser,
  req: Request,
  body:
    | { provider: 'test' }
    | { provider: 'africastalking'; username: string; apiKey?: string | undefined; senderId?: string | null | undefined }
    | {
        provider: 'http';
        url: string;
        method: 'POST' | 'GET';
        contentType: 'json' | 'form';
        bodyTemplate: string;
        headerName?: string | null | undefined;
        headerValue?: string | undefined;
        senderId?: string | null | undefined;
      },
) =>
  withCtx(ctx, async (trx) => {
    const prev = await loadSms(trx, user.bankId!);
    const cfg: any = { ...body };
    // Secret left empty = keep the saved one.
    for (const f of SMS_SECRET_FIELDS[body.provider] ?? []) {
      if (!cfg[f]) {
        if (prev?.provider === body.provider && (prev.config as any)[f]) cfg[f] = (prev.config as any)[f];
        else if (body.provider === 'africastalking') throw new AppError('VALIDATION_ERROR', 'Enter the API key', { apiKey: 'Required' });
      }
    }
    await trx('integrations')
      .insert({ bank_id: user.bankId, kind: 'sms', provider: body.provider, config_enc: encryptJson(cfg), enabled: true, updated_at: trx.fn.now() })
      .onConflict(['bank_id', 'kind'])
      .merge(['provider', 'config_enc', 'enabled', 'updated_at']);
    await audit(trx, ctx, 'update', 'sms_connection', null, { after: { provider: body.provider }, req });
  });

/** Database work for DELETE /connections/sms. */
export const removeSms = (ctx: Ctx, user: AuthUser, req: Request) =>
  withCtx(ctx, async (trx) => {
    await trx('integrations').where({ bank_id: user.bankId, kind: 'sms' }).del();
    await audit(trx, ctx, 'remove', 'sms_connection', null, { req });
  });

/** Database work for PUT /connections/telegram. */
export const setTelegram = (ctx: Ctx, user: AuthUser, req: Request, body: { botToken: string }, me: any) =>
  withCtx(ctx, async (trx) => {
    const existing = await trx('integrations').where({ bank_id: user.bankId, kind: 'telegram' }).first('id');
    const id = existing?.id ?? crypto.randomUUID();
    const webhookSecret = crypto.randomBytes(24).toString('hex');
    let status = 'connected';
    try {
      await tg(body.botToken, 'setWebhook', { url: publicUrl(`/api/v1/hooks/telegram/${id}`), secret_token: webhookSecret, allowed_updates: ['message'] });
    } catch (e: any) {
      status = `Sending works; receiving needs HTTPS on your domain (${e.message})`;
    }
    const row = {
      bank_id: user.bankId,
      kind: 'telegram',
      provider: 'bot',
      config_enc: encryptJson({ token: body.botToken, webhookSecret }),
      public: JSON.stringify({ botUsername: me.username, botName: me.first_name }),
      enabled: true,
      status,
      updated_at: trx.fn.now(),
    };
    if (existing) await trx('integrations').where('id', id).update(row);
    else await trx('integrations').insert({ id, ...row });
    await audit(trx, ctx, 'update', 'telegram_connection', id, { after: { bot: me.username }, req });
    return { botUsername: me.username, status };
  });

/** Database work for DELETE /connections/telegram. */
export const removeTelegram = (ctx: Ctx, user: AuthUser, req: Request) =>
  withCtx(ctx, async (trx) => {
    const t = await loadTelegram(trx, user.bankId!);
    if (t) await tg(t.config.token, 'deleteWebhook').catch(() => null);
    await trx('integrations').where({ bank_id: user.bankId, kind: 'telegram' }).del();
    await audit(trx, ctx, 'remove', 'telegram_connection', null, { req });
  });
