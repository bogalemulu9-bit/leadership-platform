// Removing an item from an organisation's list (a case type, leave type, request type, category, KPI).
// Not in use: deleted. In use: archived, so the records that use it keep it, and it disappears from every list.
import type { Trx } from '../db/knex';
import { notFound } from './errors';

export async function removeItem(trx: Trx, table: string, bankId: string, id: string, usedIn: [string, string][]) {
  const row = await trx(table).where({ id, bank_id: bankId }).whereNull('archived_at').first('id');
  if (!row) throw notFound('Item');
  for (const [t, col] of usedIn) {
    const used = await trx(t).where(col, id).first(trx.raw('1 as x'));
    if (used) {
      const activeCol = table === 'kpi_definitions' ? 'is_active' : 'active';
      await trx(table)
        .where('id', id)
        .update({ archived_at: trx.fn.now(), [activeCol]: false });
      return { removed: true, kept: true };
    }
  }
  await trx(table).where('id', id).del();
  return { removed: true, kept: false };
}
