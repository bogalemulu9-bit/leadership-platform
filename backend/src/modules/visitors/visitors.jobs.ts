import { systemCtx, withCtx } from '../../db/knex';
import { smsProvider } from '../../integrations/sms';
import { loadSms } from '../../integrations/store';
import { PermanentError, registerJob, registerSchedule } from '../../lib/jobs';
import { purgeOldVisitors } from './visitors.model';

// SMS to visitors (appointment, queue number, "please come in"), sent by the worker through the organisation's SMS provider.
registerJob('visitor.sms', async ({ bankId, to, text }) => {
  const sms = await withCtx(systemCtx, (trx) => loadSms(trx, bankId));
  if (!sms || !sms.enabled) throw new PermanentError('No SMS provider connected');
  await smsProvider(sms.config).send(to, text);
});

// Names and phone numbers are removed after each organisation's retention period; counts stay for reports.
registerSchedule('visitor-retention', 6 * 60 * 60_000, () => purgeOldVisitors());
