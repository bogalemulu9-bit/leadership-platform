// Offices of an organisation and who sees which: shared by budget, assets and other office-based modules.
import type { Trx } from '../db/knex';
import type { AuthUser } from '../middleware/auth';
import { HEADS } from '../modules/people/people.model';

type Me = AuthUser;
export interface Unit {
  id: string;
  name: string;
  parentId: string | null;
  path: string;
}
export const under = (path: string, root: string) => path === root || path.startsWith(`${root}.`);

export async function unitsOf(trx: Trx, bankId: string): Promise<Unit[]> {
  return (await trx('org_units').where('bank_id', bankId).orderBy('path').select('id', 'name', 'parent_id', 'path')).map((u: any) => ({
    id: u.id,
    name: u.name,
    parentId: u.parentId,
    path: String(u.path),
  }));
}

/** The offices this person looks after: everything for the admin, their part of the structure for a head. */
export function visibleUnits(me: Me, units: Unit[]): Unit[] {
  if (me.role === 'bank_admin') return units;
  if (!HEADS.includes(me.role as any) || !me.unitId) return [];
  const mine = units.find((u) => u.id === me.unitId);
  return mine ? units.filter((u) => under(u.path, mine.path)) : [];
}
