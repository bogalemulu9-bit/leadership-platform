import { systemCtx, withCtx } from '../../db/knex';
import { MicrosoftError, refreshTokens, type MicrosoftConfig, type MsTokens } from '../../integrations/microsoft';
import { AppError } from '../../lib/errors';
import { decryptJson, encryptJson } from '../../lib/secrets';
import { accountSecrets, type MailCred, type MailSettings } from './mail-client.service';

/** The bank's Microsoft 365 app registration, if the Bank Admin set one up. */
export async function microsoftConfig(bankId: string): Promise<MicrosoftConfig | null> {
  const row = await withCtx(systemCtx, (trx) => trx('integrations').where({ bank_id: bankId, kind: 'microsoft', enabled: true }).first());
  return row ? decryptJson<MicrosoftConfig>(row.configEnc) : null;
}

/**
 * Settings and credential for a mailbox row. Microsoft 365 mailboxes get a fresh access token when the
 * old one is about to expire; Microsoft may send a new refresh token, which is stored at once (encrypted).
 */
export async function mailAccess(a: any): Promise<{ settings: MailSettings; password: MailCred }> {
  if (a.provider !== 'm365') return accountSecrets(a);
  const t = decryptJson<MsTokens>(a.credentialsEnc);
  if (t.accessToken && t.expiresAt > Date.now() + 120_000) return { settings: a.settings, password: { accessToken: t.accessToken } };
  const cfg = await microsoftConfig(a.bankId);
  if (!cfg) throw new AppError('VALIDATION_ERROR', 'Microsoft 365 sign-in is switched off for your bank. Ask your Bank Admin.');
  try {
    const fresh = await refreshTokens(cfg, t.refreshToken);
    await withCtx(systemCtx, (trx) =>
      trx('mail_accounts')
        .where('id', a.id)
        .update({ credentials_enc: encryptJson({ ...t, ...fresh, email: t.email ?? fresh.email }), status: 'active', last_error: null }),
    );
    return { settings: a.settings, password: { accessToken: fresh.accessToken } };
  } catch (e) {
    if (e instanceof MicrosoftError && e.reauth) {
      await withCtx(systemCtx, (trx) => trx('mail_accounts').where('id', a.id).update({ status: 'reauth_needed', last_error: 'Sign in to Microsoft again' }));
      throw new AppError('VALIDATION_ERROR', 'Your Microsoft sign-in has ended. Open Email settings and sign in with Microsoft again.');
    }
    throw new AppError('VALIDATION_ERROR', `Could not reach Microsoft: ${(e as Error).message}`);
  }
}
