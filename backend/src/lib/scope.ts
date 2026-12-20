import type { Trx } from '../db/knex';

/** Ids of the user's org unit and every unit below it. */
export async function visibleUnitIds(trx: Trx, unitId: string | null): Promise<string[]> {
  if (!unitId) return [];
  const rows = await trx('org_units').whereRaw('path <@ (select path from org_units where id = ?)', [unitId]).select('id');
  return rows.map((r: any) => r.id);
}

/** True when `childId` is `unitId` itself or below it. */
export async function isWithin(trx: Trx, unitId: string, childId: string): Promise<boolean> {
  const row = await trx('org_units as c')
    .join('org_units as p', 'p.id', trx.raw('?', [unitId]))
    .where('c.id', childId)
    .whereRaw('c.path <@ p.path')
    .first('c.id');
  return !!row;
}
