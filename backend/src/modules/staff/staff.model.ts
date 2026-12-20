// Model: data access for staff: queries, columns, types and data rules. Controllers call these; the request is passed only for the audit trail.
import type { Request } from 'express';
import { withCtx, type Ctx } from '../../db/knex';
import { bankTimezone } from '../../lib/bank';
import { scopeUnits, ScopeUser } from '../../lib/branches';
import { snake } from '../../lib/case';
import { todayIn } from '../../lib/dates';
import { AppError, notFound } from '../../lib/errors';
import type { AuthUser } from '../../middleware/auth';

export const own = async (trx: any, req: any, id: string) => {
  const r = await trx('staff_records').where({ id, author_id: req.user.id }).whereNull('deleted_at').first();
  if (!r) throw notFound('Record');
  return r;
};

/** Database work for GET /staff. */
export const list = (ctx: Ctx, user: AuthUser) =>
  withCtx(ctx, async (trx) => {
    const today = todayIn(await bankTimezone(trx, user.bankId));
    const rows = await trx('staff_records').where('author_id', user.id).whereNull('deleted_at').orderBy('event_date', 'desc');
    const map = new Map<string, any>();
    for (const r of rows) {
      const key = r.employeeUserId ?? `name:${r.employeeName.toLowerCase()}`;
      const e = map.get(key) ?? {
        key,
        employeeUserId: r.employeeUserId,
        employeeName: r.employeeName,
        total: 0,
        counts: { note: 0, mistake: 0, good_work: 0, warning: 0 },
        lastDate: r.eventDate,
        followUpDue: false,
        warnings: 0,
      };
      e.total++;
      e.counts[r.type]++;
      if (r.actionTaken === 'first_warning' || r.actionTaken === 'final_warning') e.warnings++;
      if (r.followUpDate && r.followUpDate <= today && r.status === 'open') e.followUpDue = true;
      map.set(key, e);
    }
    return [...map.values()];
  });

/** Database work for GET /staff/records. */
export const getRecords = (ctx: Ctx, user: AuthUser, q: { employeeUserId?: string | undefined; employeeName?: string | undefined }) =>
  withCtx(ctx, async (trx) => {
    const qb = trx('staff_records').where('author_id', user.id).whereNull('deleted_at').orderBy('event_date', 'desc').orderBy('created_at', 'desc');
    if (q.employeeUserId) qb.where('employee_user_id', q.employeeUserId);
    else if (q.employeeName) qb.whereNull('employee_user_id').whereRaw('lower(employee_name) = ?', [q.employeeName.toLowerCase()]);
    return qb.limit(500);
  });

export const su = (req: any): ScopeUser => ({ id: req.user.id, bankId: req.user.bankId, role: req.user.role, unitId: req.user.unitId });

/** Database work for GET /staff/people. */
export const getPeople = (ctx: Ctx, user: AuthUser, req: Request) =>
  withCtx(ctx, async (trx) => {
    const units = await scopeUnits(trx, su(req));
    return trx('users as u')
      .leftJoin('org_units as o', 'o.id', 'u.org_unit_id')
      .whereIn('u.org_unit_id', units)
      .where('u.status', 'active')
      .whereNot('u.id', user.id)
      .orderBy('u.full_name')
      .select('u.id', 'u.full_name', 'o.name as unit_name');
  });

/** Database work for DELETE /staff/records/:id. */
export const removeRecords = (ctx: Ctx, req: Request, id: string) =>
  withCtx(ctx, async (trx) => {
    await own(trx, req, id);
    await trx('staff_records').where('id', id).update({ deleted_at: trx.fn.now() });
  });

/** Database work for POST /staff/records. */
export const records = (
  ctx: Ctx,
  user: AuthUser,
  req: Request,
  body: {
    type: 'note' | 'mistake' | 'good_work' | 'warning';
    whatHappened: string;
    employeeUserId?: string | null | undefined;
    employeeName?: string | undefined;
    eventDate?: string | undefined;
    actionTaken?: 'comment' | 'advice' | 'first_warning' | 'final_warning' | 'escalated' | null | undefined;
    followUpDate?: string | null | undefined;
    evidenceFileId?: string | null | undefined;
    status?: 'escalated' | 'open' | 'improved' | 'closed' | undefined;
  },
) =>
  withCtx(ctx, async (trx) => {
    let name = body.employeeName;
    if (body.employeeUserId) {
      const units = await scopeUnits(trx, su(req));
      const u = await trx('users').where('id', body.employeeUserId).whereIn('org_unit_id', units).first('full_name');
      if (!u) throw new AppError('VALIDATION_ERROR', 'Choose someone in your team', { employeeUserId: 'Not in your team' });
      name = u.fullName;
    }
    if (!name) throw new AppError('VALIDATION_ERROR', 'Choose or write the employee', { employeeName: 'Required' });
    const [r] = await trx('staff_records')
      .insert({ ...snake({ ...body, employeeName: name }), bank_id: user.bankId, author_id: user.id })
      .returning('*');
    return r;
  });

/** Database work for PATCH /staff/records/:id. */
export const updateRecords = (
  ctx: Ctx,
  req: Request,
  id: string,
  body: {
    type?: 'note' | 'mistake' | 'good_work' | 'warning' | undefined;
    status?: 'escalated' | 'open' | 'improved' | 'closed' | undefined;
    whatHappened?: string | undefined;
    eventDate?: string | undefined;
    actionTaken?: 'comment' | 'advice' | 'first_warning' | 'final_warning' | 'escalated' | null | undefined;
    followUpDate?: string | null | undefined;
    evidenceFileId?: string | null | undefined;
  },
) =>
  withCtx(ctx, async (trx) => {
    await own(trx, req, id);
    const [r] = await trx('staff_records')
      .where('id', id)
      .update({ ...snake(body), updated_at: trx.fn.now() })
      .returning('*');
    return r;
  });
