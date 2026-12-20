// Model: data access for watchlist: queries, columns, types and data rules. Controllers call these; the request is passed only for the audit trail.
import type { Request } from 'express';
import { withCtx, type Ctx } from '../../db/knex';
import { audit } from '../../lib/audit';
import { bankTimezone } from '../../lib/bank';
import { assertUnitInScope, branchUnits, scopeUnits, ScopeUser } from '../../lib/branches';
import { todayIn } from '../../lib/dates';
import { AppError, notFound } from '../../lib/errors';
import type { AuthUser } from '../../middleware/auth';

export async function loadInScope(trx: any, req: any, id: string) {
  const w = await trx('watchlist_loans').where('id', id).first();
  if (!w || !(await scopeUnits(trx, su(req))).includes(w.orgUnitId)) throw notFound('Loan');
  return w;
}

export const su = (req: any): ScopeUser => ({ id: req.user.id, bankId: req.user.bankId, role: req.user.role, unitId: req.user.unitId });

/** Database work for GET /watchlist/branches. */
export const getBranches = (ctx: Ctx, req: Request) => withCtx(ctx, (trx) => branchUnits(trx, su(req)));

/** Database work for GET /watchlist. */
export const list = (ctx: Ctx, user: AuthUser, req: Request, q: { status: 'active' | 'resolved'; unitId?: string | undefined; q?: string | undefined }) =>
  withCtx(ctx, async (trx) => {
    const units = await scopeUnits(trx, su(req));
    const today = todayIn(await bankTimezone(trx, user.bankId));
    const qb = trx('watchlist_loans as w')
      .join('org_units as o', 'o.id', 'w.org_unit_id')
      .whereIn('w.org_unit_id', q.unitId ? units.filter((x) => x === q.unitId) : units)
      .select(
        'w.id',
        'w.org_unit_id',
        'o.name as unit_name',
        'w.borrower_name',
        'w.amount',
        'w.days_overdue',
        'w.next_action',
        'w.next_action_date',
        'w.upload_id',
        'w.resolved_at',
        'w.updated_at',
      );
    if (q.status === 'active') qb.whereNull('w.resolved_at');
    else qb.whereNotNull('w.resolved_at');
    if (q.q) qb.whereILike('w.borrower_name', `%${q.q.replace(/[%_]/g, '')}%`);
    const items = (await qb.orderByRaw('w.days_overdue desc nulls last, w.amount desc').limit(500)).map((r: any) => ({
      ...r,
      amount: Number(r.amount),
      actionDue: !r.resolvedAt && (!r.nextActionDate || r.nextActionDate <= today),
    }));
    const byBranch = new Map<string, { unitId: string; unitName: string; count: number; amount: number }>();
    for (const it of items) {
      const b = byBranch.get(it.orgUnitId) ?? { unitId: it.orgUnitId, unitName: it.unitName, count: 0, amount: 0 };
      b.count++;
      b.amount += it.amount;
      byBranch.set(it.orgUnitId, b);
    }
    return {
      items,
      total: { count: items.length, amount: items.reduce((a, x) => a + x.amount, 0), over90: items.filter((x) => (x.daysOverdue ?? 0) > 90).length },
      branches: [...byBranch.values()].sort((a, b) => b.amount - a.amount),
    };
  });

/** Database work for POST /watchlist. */
export const create = (
  ctx: Ctx,
  user: AuthUser,
  req: Request,
  body: {
    borrowerName: string;
    amount: number;
    orgUnitId: string;
    daysOverdue?: number | null | undefined;
    nextAction?: string | null | undefined;
    nextActionDate?: string | null | undefined;
  },
) =>
  withCtx(ctx, async (trx) => {
    await assertUnitInScope(trx, su(req), body.orgUnitId);
    const [w] = await trx('watchlist_loans')
      .insert({
        bank_id: user.bankId,
        org_unit_id: body.orgUnitId,
        borrower_name: body.borrowerName,
        amount: body.amount,
        days_overdue: body.daysOverdue ?? null,
        next_action: body.nextAction ?? null,
        next_action_date: body.nextActionDate ?? null,
        created_by: user.id,
      })
      .returning('*');
    await audit(trx, ctx, 'create', 'watchlist_loan', w.id, { req });
    return w;
  });

/** Database work for PATCH /watchlist/:id. */
export const update = (
  ctx: Ctx,
  req: Request,
  id: string,
  body: {
    borrowerName?: string | undefined;
    amount?: number | undefined;
    daysOverdue?: number | null | undefined;
    nextAction?: string | null | undefined;
    nextActionDate?: string | null | undefined;
  },
) =>
  withCtx(ctx, async (trx) => {
    await loadInScope(trx, req, id);
    const patch: Record<string, unknown> = { updated_at: trx.fn.now() };
    if (body.borrowerName !== undefined) patch.borrower_name = body.borrowerName;
    if (body.amount !== undefined) patch.amount = body.amount;
    if (body.daysOverdue !== undefined) patch.days_overdue = body.daysOverdue;
    if (body.nextAction !== undefined) patch.next_action = body.nextAction;
    if (body.nextActionDate !== undefined) patch.next_action_date = body.nextActionDate;
    const [w] = await trx('watchlist_loans').where('id', id).update(patch).returning('*');
    await audit(trx, ctx, 'update', 'watchlist_loan', id, { after: body, req });
    return w;
  });

/** Database work for POST /watchlist/:id/resolve. */
export const resolve = (ctx: Ctx, req: Request, id: string, body: { resolved: boolean }) =>
  withCtx(ctx, async (trx) => {
    const w = await loadInScope(trx, req, id);
    if (!!w.resolvedAt === body.resolved) throw new AppError('CONFLICT', body.resolved ? 'Already resolved' : 'Already active');
    await trx('watchlist_loans')
      .where('id', id)
      .update({ resolved_at: body.resolved ? trx.fn.now() : null, updated_at: trx.fn.now() });
    await audit(trx, ctx, body.resolved ? 'resolve' : 'reopen', 'watchlist_loan', id, { req });
  });
