// Model: data access for customers: queries, columns, types and data rules. Controllers call these; the request is passed only for the audit trail.
import type { Request } from 'express';
import { withCtx, type Ctx } from '../../db/knex';
import { audit } from '../../lib/audit';
import { bankTimezone } from '../../lib/bank';
import { assertUnitInScope, scopeUnits, ScopeUser } from '../../lib/branches';
import { snake } from '../../lib/case';
import { addDays, todayIn } from '../../lib/dates';
import { notFound } from '../../lib/errors';
import type { AuthUser } from '../../middleware/auth';

export async function load(trx: any, req: any, id: string) {
  const k = await trx('key_customers').where('id', id).whereNull('deleted_at').first();
  if (!k || !(await scopeUnits(trx, su(req))).includes(k.orgUnitId)) throw notFound('Customer');
  return k;
}

export const su = (req: any): ScopeUser => ({ id: req.user.id, bankId: req.user.bankId, role: req.user.role, unitId: req.user.unitId });

/** Database work for GET /customers. */
export const list = (ctx: Ctx, user: AuthUser, req: Request, q: { unitId?: string | undefined; due?: '0' | '1' | undefined; q?: string | undefined }) =>
  withCtx(ctx, async (trx) => {
    const units = await scopeUnits(trx, su(req));
    const today = todayIn(await bankTimezone(trx, user.bankId));
    const qb = trx('key_customers as k')
      .join('org_units as o', 'o.id', 'k.org_unit_id')
      .whereIn('k.org_unit_id', q.unitId ? units.filter((u) => u === q.unitId) : units)
      .whereNull('k.deleted_at')
      .select('k.*', 'o.name as unit_name')
      .orderByRaw('k.next_contact_date nulls last, k.name');
    if (q.due === '1') qb.where('k.next_contact_date', '<=', today);
    if (q.q) qb.whereILike('k.name', `%${q.q.replace(/[%_]/g, '')}%`);
    return (await qb.limit(500)).map((r: any) => ({ ...r, contactDue: !!r.nextContactDate && r.nextContactDate <= today }));
  });

/** Database work for POST /customers/:id/contacted. */
export const contacted = (ctx: Ctx, user: AuthUser, req: Request, id: string, body: { nextInDays: number; note?: string | undefined }) =>
  withCtx(ctx, async (trx) => {
    const k = await load(trx, req, id);
    const today = todayIn(await bankTimezone(trx, user.bankId));
    const note = body.note ? `${today}: ${body.note}${k.note ? `\n${k.note}` : ''}`.slice(0, 2000) : k.note;
    const [after] = await trx('key_customers')
      .where('id', id)
      .update({ last_contact_date: today, next_contact_date: addDays(today, body.nextInDays), note, updated_at: trx.fn.now() })
      .returning('*');
    return after;
  });

/** Database work for DELETE /customers/:id. */
export const remove = (ctx: Ctx, req: Request, id: string) =>
  withCtx(ctx, async (trx) => {
    await load(trx, req, id);
    await trx('key_customers').where('id', id).update({ deleted_at: trx.fn.now() });
    await audit(trx, ctx, 'delete', 'key_customer', id, { req });
  });

/** Database work for POST /customers. */
export const create = (
  ctx: Ctx,
  user: AuthUser,
  req: Request,
  body: {
    orgUnitId: string;
    name: string;
    phone?: string | null | undefined;
    relationship?: 'depositor' | 'borrower' | 'both' | null | undefined;
    lastContactDate?: string | null | undefined;
    nextContactDate?: string | null | undefined;
    note?: string | null | undefined;
  },
) =>
  withCtx(ctx, async (trx) => {
    await assertUnitInScope(trx, su(req), body.orgUnitId);
    const [k] = await trx('key_customers')
      .insert({ ...snake(body), bank_id: user.bankId, owner_id: user.id })
      .returning('*');
    await audit(trx, ctx, 'create', 'key_customer', k.id, { req });
    return k;
  });

/** Database work for PATCH /customers/:id. */
export const update = (
  ctx: Ctx,
  req: Request,
  id: string,
  body: {
    orgUnitId?: string | undefined;
    name?: string | undefined;
    phone?: string | null | undefined;
    relationship?: 'depositor' | 'borrower' | 'both' | null | undefined;
    lastContactDate?: string | null | undefined;
    nextContactDate?: string | null | undefined;
    note?: string | null | undefined;
  },
) =>
  withCtx(ctx, async (trx) => {
    await load(trx, req, id);
    if (body.orgUnitId) await assertUnitInScope(trx, su(req), body.orgUnitId);
    const [k] = await trx('key_customers')
      .where('id', id)
      .update({ ...snake(body), updated_at: trx.fn.now() })
      .returning('*');
    await audit(trx, ctx, 'update', 'key_customer', id, { req });
    return k;
  });
