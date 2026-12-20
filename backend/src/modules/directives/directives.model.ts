// Model: data access for directives: queries, columns, types and data rules. Controllers call these; the request is passed only for the audit trail.
import type { Request } from 'express';
import { withCtx, type Ctx, type Trx } from '../../db/knex';
import { audit } from '../../lib/audit';
import { bankTimezone } from '../../lib/bank';
import { todayIn } from '../../lib/dates';
import { AppError, notFound } from '../../lib/errors';
import { visibleUnitIds } from '../../lib/scope';
import type { AuthUser } from '../../middleware/auth';
import { notify } from '../notifications/notifications.model';
import { createTask } from '../tasks/tasks.model';

export async function scopeOf(trx: Trx, unitId: string | null) {
  return visibleUnitIds(trx, unitId);
}

export async function checkAssignee(trx: Trx, units: string[], assigneeId?: string | null) {
  if (!assigneeId) return;
  const u = await trx('users').where({ id: assigneeId, status: 'active' }).whereIn('org_unit_id', units).first('id');
  if (!u) throw new AppError('VALIDATION_ERROR', 'Choose someone in your unit or below', { assigneeId: 'Not in your team' });
}

/** A directive is visible in its unit and the units above it, and to the person it is assigned to. */
export async function loadDirective(trx: Trx, id: string, units: string[], userId: string) {
  const d = await trx('directives as d')
    .leftJoin('users as a', 'a.id', 'd.assignee_id')
    .leftJoin('users as c', 'c.id', 'd.created_by')
    .where('d.id', id)
    .whereNull('d.deleted_at')
    .where((w) => (units.length ? w.whereIn('d.org_unit_id', units).orWhere('d.assignee_id', userId) : w.where('d.assignee_id', userId)))
    .first('d.*', 'a.full_name as assignee_name', 'c.full_name as creator_name');
  if (!d) throw notFound('Directive');
  return d;
}

/** Database work for GET /directives. */
export const list = (ctx: Ctx, user: AuthUser, q: { status: 'open' | 'done' | 'all' }) =>
  withCtx(ctx, async (trx) => {
    const units = await scopeOf(trx, user.unitId);
    const today = todayIn(await bankTimezone(trx, user.bankId));
    const qb = trx('directives as d')
      .leftJoin('users as a', 'a.id', 'd.assignee_id')
      .whereNull('d.deleted_at')
      .where((w) => (units.length ? w.whereIn('d.org_unit_id', units).orWhere('d.assignee_id', user.id) : w.where('d.assignee_id', user.id)))
      .select('d.id', 'd.title', 'd.from_name', 'd.due_date', 'd.memo_number', 'd.status', 'd.assignee_id', 'a.full_name as assignee_name', 'd.completed_at')
      .select(trx.raw("(select count(*) from tasks t where t.source_type = 'directive' and t.source_id = d.id and t.deleted_at is null) as task_count"))
      .select(
        trx.raw(
          "(select count(*) from tasks t where t.source_type = 'directive' and t.source_id = d.id and t.deleted_at is null and t.status = 'done') as tasks_done",
        ),
      );
    if (q.status === 'open') qb.whereNotIn('d.status', ['done', 'reported']);
    if (q.status === 'done') qb.whereIn('d.status', ['done', 'reported']);
    const rows = await qb.orderBy(q.status === 'open' ? 'd.due_date' : 'd.completed_at', q.status === 'open' ? 'asc' : 'desc');
    return rows.map((r: any) => ({ ...r, overdue: !['done', 'reported'].includes(r.status) && r.dueDate < today }));
  });

/** Database work for GET /directives/:id. */
export const get = (ctx: Ctx, user: AuthUser, id: string) =>
  withCtx(ctx, async (trx) => {
    const units = await scopeOf(trx, user.unitId);
    const d = await loadDirective(trx, id, units, user.id);
    const today = todayIn(await bankTimezone(trx, user.bankId));
    const tasks = await trx('tasks as t')
      .join('users as a', 'a.id', 't.assignee_id')
      .where({ 't.source_type': 'directive', 't.source_id': id })
      .whereNull('t.deleted_at')
      .orderBy('t.due_date')
      .select('t.id', 't.title', 't.status', 't.due_date', 'a.full_name as assignee_name');
    const allTasksDone = tasks.length > 0 && tasks.every((t: any) => t.status === 'done');
    return { ...d, overdue: !['done', 'reported'].includes(d.status) && d.dueDate < today, tasks, allTasksDone };
  });

/** Database work for POST /directives. */
export const create = (
  ctx: Ctx,
  user: AuthUser,
  req: Request,
  body: {
    title: string;
    fromName: string;
    dueDate: string;
    memoNumber?: string | null | undefined;
    assigneeId?: string | null | undefined;
    note?: string | null | undefined;
    fileId?: string | null | undefined;
  },
) =>
  withCtx(ctx, async (trx) => {
    const units = await scopeOf(trx, user.unitId);
    await checkAssignee(trx, units, body.assigneeId);
    const [d] = await trx('directives')
      .insert({
        bank_id: user.bankId,
        org_unit_id: user.unitId,
        created_by: user.id,
        title: body.title,
        from_name: body.fromName,
        due_date: body.dueDate,
        memo_number: body.memoNumber ?? null,
        assignee_id: body.assigneeId ?? null,
        status: body.assigneeId ? 'assigned' : 'received',
        note: body.note ?? null,
        file_id: body.fileId ?? null,
      })
      .returning('*');
    if (body.assigneeId && body.assigneeId !== user.id) {
      await notify(trx, user.bankId!, body.assigneeId, {
        event: 'directive.assigned',
        title: `Directive for you: ${body.title}`,
        body: `From ${body.fromName} · due ${body.dueDate}`,
        link: `/directives/${d.id}`,
      });
    }
    await audit(trx, ctx, 'create', 'directive', d.id, { after: d, req });
    return d;
  });

/** Database work for PATCH /directives/:id. */
export const update = (
  ctx: Ctx,
  user: AuthUser,
  req: Request,
  id: string,
  body: {
    title?: string | undefined;
    fromName?: string | undefined;
    dueDate?: string | undefined;
    memoNumber?: string | null | undefined;
    assigneeId?: string | null | undefined;
    note?: string | null | undefined;
    fileId?: string | null | undefined;
  },
) =>
  withCtx(ctx, async (trx) => {
    const units = await scopeOf(trx, user.unitId);
    const before = await loadDirective(trx, id, units, user.id);
    await checkAssignee(trx, units, body.assigneeId);
    const [after] = await trx('directives')
      .where('id', id)
      .update({
        ...(body.title ? { title: body.title } : {}),
        ...(body.fromName ? { from_name: body.fromName } : {}),
        ...(body.dueDate ? { due_date: body.dueDate } : {}),
        ...(body.memoNumber !== undefined ? { memo_number: body.memoNumber } : {}),
        ...(body.note !== undefined ? { note: body.note } : {}),
        ...(body.fileId !== undefined ? { file_id: body.fileId } : {}),
        ...(body.assigneeId !== undefined ? { assignee_id: body.assigneeId } : {}),
        ...(body.assigneeId && before.status === 'received' ? { status: 'assigned' } : {}),
        updated_at: trx.fn.now(),
      })
      .returning('*');
    if (body.assigneeId && body.assigneeId !== before.assigneeId && body.assigneeId !== user.id) {
      await notify(trx, user.bankId!, body.assigneeId, {
        event: 'directive.assigned',
        title: `Directive for you: ${after.title}`,
        body: `Due ${after.dueDate}`,
        link: `/directives/${id}`,
      });
    }
    await audit(trx, ctx, 'update', 'directive', id, { before, after, req });
    return after;
  });

/** Database work for POST /directives/:id/status. */
export const status = (ctx: Ctx, user: AuthUser, req: Request, id: string, body: { status: 'received' | 'assigned' | 'in_progress' | 'done' | 'reported' }) =>
  withCtx(ctx, async (trx) => {
    const units = await scopeOf(trx, user.unitId);
    const before = await loadDirective(trx, id, units, user.id);
    const done = ['done', 'reported'].includes(body.status);
    const [after] = await trx('directives')
      .where('id', id)
      .update({ status: body.status, completed_at: done ? (before.completedAt ?? trx.fn.now()) : null, updated_at: trx.fn.now() })
      .returning('*');
    await audit(trx, ctx, 'update', 'directive', id, { before: { status: before.status }, after: { status: body.status }, req });
    return after;
  });

/** Database work for POST /directives/:id/tasks. */
export const tasks = (
  ctx: Ctx,
  user: AuthUser,
  id: string,
  body: { title: string; dueDate: string; assigneeId?: string | null | undefined; note?: string | undefined },
) =>
  withCtx(ctx, async (trx) => {
    const units = await scopeOf(trx, user.unitId);
    const d = await loadDirective(trx, id, units, user.id);
    const t = await createTask(trx, ctx, { ...body, sourceType: 'directive', sourceId: id });
    if (d.status === 'received') await trx('directives').where('id', id).update({ status: 'in_progress', updated_at: trx.fn.now() });
    return t;
  });

/** Database work for DELETE /directives/:id. */
export const remove = (ctx: Ctx, user: AuthUser, req: Request, id: string) =>
  withCtx(ctx, async (trx) => {
    const units = await scopeOf(trx, user.unitId);
    const d = await loadDirective(trx, id, units, user.id);
    if (d.createdBy !== user.id) throw new AppError('FORBIDDEN', 'Only the person who recorded it can delete it');
    await trx('directives').where('id', id).update({ deleted_at: trx.fn.now() });
    await audit(trx, ctx, 'delete', 'directive', id, { before: d, req });
  });
