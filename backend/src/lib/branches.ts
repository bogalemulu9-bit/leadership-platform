import { DEFAULT_FLAG_THRESHOLD } from '@blp/shared';
import type { Trx } from '../db/knex';
import { AppError } from './errors';
import { visibleUnitIds } from './scope';

export interface ScopeUser {
  id: string;
  bankId: string | null;
  role: string;
  unitId: string | null;
}

/** Units this user can see: their own unit and below. Bank Admins see the whole bank. */
export async function scopeUnits(trx: Trx, u: ScopeUser): Promise<string[]> {
  if (u.role === 'bank_admin') return (await trx('org_units').where('bank_id', u.bankId).select('id')).map((r: any) => r.id);
  return visibleUnitIds(trx, u.unitId);
}

export interface BranchUnit {
  id: string;
  name: string;
  code: string | null;
  parentId: string | null;
  parentName: string | null;
}

/** Branches = units in scope with no active unit below them. */
export async function branchUnits(trx: Trx, u: ScopeUser): Promise<BranchUnit[]> {
  const ids = await scopeUnits(trx, u);
  if (!ids.length) return [];
  return trx('org_units as o')
    .leftJoin('org_units as p', 'p.id', 'o.parent_id')
    .whereIn('o.id', ids)
    .where('o.is_active', true)
    .whereNotExists((q) => q.select(trx.raw('1')).from('org_units as c').whereRaw('c.parent_id = o.id').where('c.is_active', true))
    .orderBy(['p.name', 'o.name'])
    .select('o.id', 'o.name', 'o.code', 'o.parent_id', 'p.name as parent_name');
}

export async function assertUnitInScope(trx: Trx, u: ScopeUser, unitId: string, field = 'orgUnitId') {
  const ids = await scopeUnits(trx, u);
  if (!ids.includes(unitId)) throw new AppError('VALIDATION_ERROR', 'Choose a branch in your area', { [field]: 'Not in your area' });
}

export async function flagThreshold(trx: Trx, bankId: string | null): Promise<number> {
  if (!bankId) return DEFAULT_FLAG_THRESHOLD;
  const b = await trx('banks').where('id', bankId).first('settings');
  const v = Number(b?.settings?.flagThreshold);
  return Number.isFinite(v) && v > 0 ? v : DEFAULT_FLAG_THRESHOLD;
}
