import type { Trx } from '../db/knex';
import { decryptJson } from '../lib/secrets';
import type { SmsConfig } from './sms';

export async function loadIntegration<T = any>(
  trx: Trx,
  bankId: string,
  kind: 'sms' | 'telegram',
): Promise<{ id: string; provider: string; config: T; public: any; enabled: boolean } | null> {
  const row = await trx('integrations').where({ bank_id: bankId, kind }).first();
  if (!row) return null;
  return { id: row.id, provider: row.provider, config: decryptJson<T>(row.configEnc), public: row.public, enabled: row.enabled };
}

export const loadSms = (trx: Trx, bankId: string) => loadIntegration<SmsConfig>(trx, bankId, 'sms');
export const loadTelegram = (trx: Trx, bankId: string) => loadIntegration<{ token: string; webhookSecret: string }>(trx, bankId, 'telegram');
