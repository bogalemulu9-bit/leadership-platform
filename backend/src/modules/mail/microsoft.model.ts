import type { Request } from 'express';
import { withCtx, type Ctx } from '../../db/knex';
import type { MsTokens } from '../../integrations/microsoft';
import { type MicrosoftConfig } from '../../integrations/microsoft';
import { audit } from '../../lib/audit';
import { AppError } from '../../lib/errors';
import { decryptJson, encryptJson } from '../../lib/secrets';
import type { AuthUser } from '../../middleware/auth';

// Model: data access for microsoft (queries, columns, types). No HTTP here.
import { M365_SERVERS } from '../../integrations/microsoft';

/** Database work for POST /mail/microsoft/start. */
export const start = (ctx: Ctx, user: AuthUser, state: string, verifier: string) =>
  withCtx(ctx, async (trx) => {
    await trx('oauth_states').whereRaw(`created_at < now() - interval '10 minutes'`).del();
    await trx('oauth_states').insert({ state, bank_id: user.bankId, user_id: user.id, verifier });
  });

/** Takes a sign-in attempt by its state (once only, ten minutes). */
export const takeSignInAttempt = (ctx: Ctx, state: string) =>
  withCtx(ctx, async (trx) => {
    const row = await trx('oauth_states').where('state', state).whereRaw(`created_at > now() - interval '10 minutes'`).first();
    await trx('oauth_states').where('state', state).del();
    return row;
  });

/** Saves the Microsoft 365 mailbox with its encrypted tokens. */
export const saveMicrosoftMailbox = (
  dbCtx: Ctx,
  attempt: any,
  tokens: MsTokens,
  ctx: { userId: any; bankId: any; role: any; unitId: null; platform: boolean },
) =>
  withCtx(dbCtx, async (trx) => {
    const user = await trx('users').where('id', attempt.userId).first('full_name');
    await trx('mail_accounts').where('user_id', attempt.userId).whereNot('email_address', tokens.email).del();
    const [a] = await trx('mail_accounts')
      .insert({
        bank_id: attempt.bankId,
        user_id: attempt.userId,
        provider: 'm365',
        email_address: tokens.email,
        display_name: tokens.name ?? user?.fullName ?? null,
        credentials_enc: encryptJson(tokens),
        settings: JSON.stringify({ ...M365_SERVERS, username: tokens.email, sentFolder: 'Sent Items' }),
        status: 'active',
        last_error: null,
      })
      .onConflict(['user_id', 'email_address'])
      .merge(['provider', 'display_name', 'credentials_enc', 'settings', 'status', 'last_error'])
      .returning('*');
    await audit(trx, ctx as any, 'connect', 'mailbox', a.id, { after: { email: a.emailAddress, via: 'microsoft' } });
  });

/** Database work for GET /connections/microsoft. */
export const list = (ctx: Ctx, user: AuthUser) => withCtx(ctx, (trx) => trx('integrations').where({ bank_id: user.bankId, kind: 'microsoft' }).first());

/** Database work for PUT /connections/microsoft. */
export const replace = (
  ctx: Ctx,
  user: AuthUser,
  req: Request,
  body: { tenantId: string; clientId: string; enabled: boolean; clientSecret?: string | undefined },
) =>
  withCtx(ctx, async (trx) => {
    const prev = await trx('integrations').where({ bank_id: user.bankId, kind: 'microsoft' }).first();
    const secret = body.clientSecret || (prev ? decryptJson<MicrosoftConfig>(prev.configEnc).clientSecret : '');
    if (!secret) throw new AppError('VALIDATION_ERROR', 'Paste the client secret', { clientSecret: 'Required' });
    await trx('integrations')
      .insert({
        bank_id: user.bankId,
        kind: 'microsoft',
        provider: 'entra',
        config_enc: encryptJson({ tenantId: body.tenantId, clientId: body.clientId, clientSecret: secret }),
        enabled: body.enabled,
        updated_at: trx.fn.now(),
      })
      .onConflict(['bank_id', 'kind'])
      .merge(['config_enc', 'enabled', 'updated_at']);
    await audit(trx, ctx, 'update', 'microsoft_connection', null, { after: { tenantId: body.tenantId, clientId: body.clientId, enabled: body.enabled }, req });
  });
