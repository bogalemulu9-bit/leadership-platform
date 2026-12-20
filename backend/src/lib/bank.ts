import { BANK_ROLE_KEYS, DEFAULT_LEVEL_LABELS, DEFAULT_ROLE_LABELS, MODULE_KEYS, ORG_WORDS, type ModuleKey, type OrgType, type RoleKey } from '@blp/shared';
import { AppError } from './errors';
import type { Trx } from '../db/knex';

export async function roleLabelMap(trx: Trx, bankId: string | null): Promise<Record<RoleKey, string>> {
  const map = { ...DEFAULT_ROLE_LABELS };
  if (!bankId) return map;
  const rows = await trx('role_labels').where('bank_id', bankId);
  for (const r of rows) (map as any)[r.roleKey] = r.label;
  return map;
}

export async function levelLabels(trx: Trx, bankId: string): Promise<{ level: number; label: string }[]> {
  const rows = await trx('org_level_labels').where('bank_id', bankId).orderBy('level');
  return rows.length ? rows.map((r: any) => ({ level: r.level, label: r.label })) : DEFAULT_LEVEL_LABELS;
}

export async function enabledModules(trx: Trx, bankId: string | null): Promise<ModuleKey[]> {
  if (!bankId) return [];
  const rows = await trx('bank_modules').where({ bank_id: bankId, enabled: true }).select('module_key');
  const keys = new Set(rows.map((r: any) => r.moduleKey));
  return MODULE_KEYS.filter((k) => keys.has(k));
}

export const logoUrl = (bankId: string, logoFileId: string | null) => (logoFileId ? `/api/v1/public/banks/${bankId}/logo?v=${logoFileId.slice(0, 8)}` : null);

export function bankDto(b: any) {
  return {
    id: b.id,
    name: b.name,
    shortName: b.shortName,
    primaryColor: b.primaryColor,
    accentColor: b.accentColor,
    timezone: b.timezone,
    status: b.status,
    orgType: (b.orgType ?? 'bank') as OrgType,
    orgWord: ORG_WORDS[(b.orgType ?? 'bank') as OrgType],
    logoUrl: logoUrl(b.id, b.logoFileId),
  };
}

export async function bankTimezone(trx: Trx, bankId: string | null): Promise<string> {
  if (!bankId) return 'Africa/Addis_Ababa';
  const b = await trx('banks').where('id', bankId).first('timezone');
  return b?.timezone ?? 'Africa/Addis_Ababa';
}

// ---------------------------------------------------------------- Positions

export interface Position {
  id: string;
  name: string;
  baseRole: string;
  sortOrder: number;
}

/** The organisation's own positions ("Deputy Zone Head"), each working with the access of a standard position. */
export async function positionsOf(trx: Trx, bankId: string | null): Promise<Position[]> {
  if (!bankId) return [];
  const rows = await trx('positions')
    .where('bank_id', bankId)
    .orderBy([{ column: 'sort_order' }, { column: 'name' }]);
  return rows.map((r: any) => ({ id: r.id, name: r.name, baseRole: r.baseRole, sortOrder: r.sortOrder }));
}

/** Standard positions the organisation does not use: hidden from "Position" lists (people who have them keep them). */
export async function hiddenRoles(trx: Trx, bankId: string | null): Promise<string[]> {
  if (!bankId) return [];
  const rows = await trx('role_labels').where({ bank_id: bankId, hidden: true }).select('role_key');
  return rows.map((r: any) => r.roleKey);
}

/** A function giving each person's title: their own position, or what the organisation calls their standard position. */
export async function titleOf(trx: Trx, bankId: string | null) {
  const labels = await roleLabelMap(trx, bankId);
  const names = new Map((await positionsOf(trx, bankId)).map((p) => [p.id, p.name]));
  return (u: { roleKey: string; positionId?: string | null }) => (u.positionId && names.get(u.positionId)) || (labels as any)[u.roleKey] || u.roleKey;
}

/**
 * The position chosen for a person: a standard one (roleKey) or one of the organisation's own (positionId).
 * Returns the access role to store and the position, or null when neither was given.
 */
export async function resolvePosition(trx: Trx, bankId: string | null, body: { roleKey?: string | null; positionId?: string | null }) {
  if (body.positionId) {
    const p = await trx('positions').where({ id: body.positionId, bank_id: bankId }).first();
    if (!p) throw new AppError('VALIDATION_ERROR', 'This position does not exist', { positionId: 'Choose a position' });
    return { roleKey: p.baseRole as string, positionId: p.id as string };
  }
  if (body.roleKey) {
    if (!(BANK_ROLE_KEYS as string[]).includes(body.roleKey)) throw new AppError('VALIDATION_ERROR', 'Choose a position', { roleKey: 'Choose a position' });
    return { roleKey: body.roleKey, positionId: null };
  }
  return null;
}
