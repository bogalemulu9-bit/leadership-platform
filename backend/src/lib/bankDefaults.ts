import { DEFAULT_CHECKLIST, DEFAULT_KPIS, OFFICE_CHECKLIST, type OrgType } from '@blp/shared';
import type { Knex } from 'knex';

/**
 * KPIs and visit checklist a new organisation starts with. Safe to run again.
 * Banks get the banking KPIs and the branch checklist; other organisations get an office checklist and no KPIs
 * (they add their own under Branch settings).
 */
export async function insertBankDefaults(k: Knex | Knex.Transaction, bankId: string, orgType: OrgType = 'bank') {
  if (orgType === 'bank') {
    await k('kpi_definitions')
      .insert(DEFAULT_KPIS.map((d, i) => ({ bank_id: bankId, key: d.key, label: d.label, unit: d.unit, higher_is_better: d.higherIsBetter, sort_order: i })))
      .onConflict(['bank_id', 'key'])
      .ignore();
  }
  const has = await k('checklist_templates').where({ bank_id: bankId, is_default: true }).first('id');
  if (!has) {
    const bank = orgType === 'bank';
    await k('checklist_templates').insert({
      bank_id: bankId,
      name: bank ? 'Branch visit' : 'Office visit',
      items: JSON.stringify(bank ? DEFAULT_CHECKLIST : OFFICE_CHECKLIST),
      is_default: true,
    });
  }
}
