// Model: data access for tasks: queries, columns, types and data rules. Controllers call these; the request is passed only for the audit trail.
import { hasPermission, TASK_STATUS_LABELS, type TaskStatus } from '@blp/shared';
import type { Request } from 'express';
import { withCtx, type Ctx, type Trx } from '../../db/knex';
import { audit } from '../../lib/audit';
import { bankTimezone, titleOf } from '../../lib/bank';
import { todayIn } from '../../lib/dates';
import { AppError, forbidden, notFound } from '../../lib/errors';
import { visibleUnitIds } from '../../lib/scope';
import type { AuthUser } from '../../middleware/auth';
import { notify } from '../notifications/notifications.model';
import { taskDto } from './tasks.view';

/** People this user may assign work to: themselves and active users in their unit or below. */
export async function assignableIds(trx: Trx, ctx: Ctx): Promise<Set<string>> {
  const units = await visibleUnitIds(trx, ctx.unitId);
  const rows = units.length ? await trx('users').whereIn('org_unit_id', units).where('status', 'active').whereNot('role_key', 'bank_admin').select('id') : [];
  return new Set([ctx.userId!, ...rows.map((r: any) => r.id)]);
}

/** Create a task. Used by this module and by directives and notes. */
export async function createTask(
  trx: Trx,
  ctx: Ctx,
  input: { title: string; dueDate: string; assigneeId?: string | null; note?: string | null; priority?: string; sourceType?: string; sourceId?: string },
) {
  const assigneeId = input.assigneeId || ctx.userId!;
  if (assigneeId !== ctx.userId) {
    if (!hasPermission(ctx.role as any, 'tasks.assign')) throw forbidden('You can only add tasks for yourself');
    const allowed = await assignableIds(trx, ctx);
    if (!allowed.has(assigneeId))
      throw new AppError('VALIDATION_ERROR', 'You can assign only to people in your unit or below', { assigneeId: 'Not in your team' });
  }
  const assignee = await trx('users').where('id', assigneeId).first('id', 'org_unit_id', 'full_name');
  if (!assignee) throw new AppError('VALIDATION_ERROR', 'Person not found', { assigneeId: 'Not found' });
  const [task] = await trx('tasks')
    .insert({
      bank_id: ctx.bankId,
      org_unit_id: assignee.orgUnitId,
      created_by: ctx.userId,
      assignee_id: assigneeId,
      is_private: assigneeId === ctx.userId,
      title: input.title,
      note: input.note ?? null,
      due_date: input.dueDate,
      priority: input.priority ?? 'normal',
      source_type: input.sourceType ?? null,
      source_id: input.sourceId ?? null,
    })
    .returning('*');
  if (assigneeId !== ctx.userId) {
    const me = await trx('users').where('id', ctx.userId).first('full_name');
    await notify(trx, ctx.bankId!, assigneeId, {
      event: 'task.assigned',
      title: `New task from ${me.fullName}`,
      body: `${input.title} · due ${input.dueDate}`,
      link: `/tasks/${task.id}`,
    });
  }
  await audit(trx, ctx, 'create', 'task', task.id, { after: task });
  return task;
}

export async function loadTask(trx: Trx, id: string, userId: string) {
  const t = await trx('tasks as t')
    .join('users as a', 'a.id', 't.assignee_id')
    .join('users as c', 'c.id', 't.created_by')
    .where('t.id', id)
    .whereNull('t.deleted_at')
    .first('t.*', 'a.full_name as assignee_name', 'c.full_name as creator_name');
  if (!t || (t.createdBy !== userId && t.assigneeId !== userId)) throw notFound('Task');
  return t;
}

/** Database work for GET /tasks. */
export const list = (
  ctx: Ctx,
  user: AuthUser,
  q: {
    view: 'all' | 'received' | 'assigned' | 'mine';
    status: 'open' | 'done' | 'all';
    limit: number;
    sourceType?: string | undefined;
    sourceId?: string | undefined;
    dueOn?: string | undefined;
  },
  me: string,
) =>
  withCtx(ctx, async (trx) => {
    const today = todayIn(await bankTimezone(trx, user.bankId));
    const qb = trx('tasks as t')
      .join('users as a', 'a.id', 't.assignee_id')
      .join('users as c', 'c.id', 't.created_by')
      .whereNull('t.deleted_at')
      .select('t.*', 'a.full_name as assignee_name', 'c.full_name as creator_name');
    if (q.view === 'mine') qb.where({ 't.assignee_id': me, 't.created_by': me });
    else if (q.view === 'assigned') qb.where('t.created_by', me).whereNot('t.assignee_id', me);
    else if (q.view === 'received') qb.where('t.assignee_id', me).whereNot('t.created_by', me);
    else qb.where((w) => w.where('t.assignee_id', me).orWhere('t.created_by', me));
    if (q.status === 'open') qb.whereNot('t.status', 'done');
    if (q.status === 'done') qb.where('t.status', 'done');
    if (q.sourceType) qb.where('t.source_type', q.sourceType);
    if (q.sourceId) qb.where('t.source_id', q.sourceId);
    if (q.dueOn) qb.where('t.due_date', q.dueOn);
    qb.orderByRaw(
      q.status === 'done' ? 't.completed_at desc nulls last' : "t.due_date asc, case t.priority when 'high' then 0 when 'normal' then 1 else 2 end",
    ).limit(q.limit);
    const rows = await qb;
    return rows.map((r: any) => taskDto(r, today));
  });

/** Database work for GET /tasks/:id. */
export const get = (ctx: Ctx, user: AuthUser, id: string) =>
  withCtx(ctx, async (trx) => {
    const today = todayIn(await bankTimezone(trx, user.bankId));
    const t = await loadTask(trx, id, user.id);
    const comments = await trx('task_comments as c')
      .join('users as u', 'u.id', 'c.author_id')
      .where('c.task_id', id)
      .orderBy('c.created_at')
      .select('c.id', 'c.body', 'c.new_status', 'c.file_id', 'c.created_at', 'u.full_name as author_name', 'c.author_id');
    return { ...taskDto(t, today), comments };
  });

/** Database work for POST /tasks/:id/comments. */
export const comments = (ctx: Ctx, user: AuthUser, id: string, body: { body: string; fileId?: string | undefined }) =>
  withCtx(ctx, async (trx) => {
    const t = await loadTask(trx, id, user.id);
    const [c] = await trx('task_comments')
      .insert({ bank_id: user.bankId, task_id: id, author_id: user.id, body: body.body, file_id: body.fileId ?? null })
      .returning('*');
    const other = user.id === t.assigneeId ? t.createdBy : t.assigneeId;
    if (other !== user.id) {
      await notify(trx, user.bankId!, other, {
        event: 'task.comment',
        title: `${user.fullName} commented`,
        body: `${t.title} · ${body.body}`,
        link: `/tasks/${id}`,
      });
    }
    return c;
  });

/** Database work for GET /tasks/assignees. */
export const getAssignees = (ctx: Ctx, user: AuthUser) =>
  withCtx(ctx, async (trx) => {
    if (!hasPermission(user.role, 'tasks.assign')) return [];
    const ids = [...(await assignableIds(trx, ctx))].filter((id) => id !== user.id);
    if (!ids.length) return [];
    const title = await titleOf(trx, user.bankId);
    const rows = await trx('users as u')
      .leftJoin('org_units as o', 'o.id', 'u.org_unit_id')
      .whereIn('u.id', ids)
      .orderBy([{ column: 'o.level' }, { column: 'u.full_name' }])
      .select('u.id', 'u.full_name', 'u.role_key', 'u.position_id', 'o.name as unit_name');
    return rows.map((r: any) => ({ id: r.id, fullName: r.fullName, roleLabel: title(r), unitName: r.unitName }));
  });

/** Database work for POST /tasks. */
export const create = (
  ctx: Ctx,
  body: {
    title: string;
    dueDate: string;
    assigneeId?: string | null | undefined;
    note?: string | null | undefined;
    priority?: 'low' | 'high' | 'normal' | undefined;
  },
) => withCtx(ctx, (trx) => createTask(trx, ctx, body));

/** Database work for PATCH /tasks/:id. */
export const update = (
  ctx: Ctx,
  user: AuthUser,
  req: Request,
  id: string,
  body: {
    title?: string | undefined;
    dueDate?: string | undefined;
    assigneeId?: string | null | undefined;
    note?: string | null | undefined;
    priority?: 'low' | 'high' | 'normal' | undefined;
  },
) =>
  withCtx(ctx, async (trx) => {
    const before = await loadTask(trx, id, user.id);
    if (before.createdBy !== user.id) throw forbidden('Only the person who created the task can edit it');
    if (body.assigneeId && body.assigneeId !== before.assigneeId) {
      const allowed = await assignableIds(trx, ctx);
      if (body.assigneeId !== user.id && (!hasPermission(user.role, 'tasks.assign') || !allowed.has(body.assigneeId))) {
        throw new AppError('VALIDATION_ERROR', 'You can assign only to people in your unit or below', { assigneeId: 'Not in your team' });
      }
    }
    const [after] = await trx('tasks')
      .where('id', id)
      .update({
        ...(body.title ? { title: body.title } : {}),
        ...(body.dueDate ? { due_date: body.dueDate } : {}),
        ...(body.note !== undefined ? { note: body.note } : {}),
        ...(body.priority ? { priority: body.priority } : {}),
        ...(body.assigneeId ? { assignee_id: body.assigneeId, is_private: body.assigneeId === user.id } : {}),
        updated_at: trx.fn.now(),
      })
      .returning('*');
    if (body.assigneeId && body.assigneeId !== before.assigneeId && body.assigneeId !== user.id) {
      await notify(trx, user.bankId!, body.assigneeId, {
        event: 'task.assigned',
        title: `New task from ${user.fullName}`,
        body: after.title,
        link: `/tasks/${id}`,
      });
    }
    await audit(trx, ctx, 'update', 'task', id, { before, after, req });
    return after;
  });

/** Database work for POST /tasks/:id/status. */
export const status = (
  ctx: Ctx,
  user: AuthUser,
  req: Request,
  id: string,
  body: { status: 'in_progress' | 'done' | 'new' | 'need_help'; comment?: string | undefined; fileId?: string | undefined },
) =>
  withCtx(ctx, async (trx) => {
    const t = await loadTask(trx, id, user.id);
    if (body.status === 'need_help' && !body.comment) {
      throw new AppError('VALIDATION_ERROR', 'Say what help you need', { comment: 'Required for Need help' });
    }
    const [after] = await trx('tasks')
      .where('id', id)
      .update({ status: body.status, completed_at: body.status === 'done' ? trx.fn.now() : null, updated_at: trx.fn.now() })
      .returning('*');
    await trx('task_comments').insert({
      bank_id: user.bankId,
      task_id: id,
      author_id: user.id,
      body: body.comment ?? null,
      file_id: body.fileId ?? null,
      new_status: body.status,
    });
    const other = user.id === t.assigneeId ? t.createdBy : t.assigneeId;
    if (other !== user.id) {
      await notify(trx, user.bankId!, other, {
        event: 'task.status',
        title: `${user.fullName}: ${TASK_STATUS_LABELS[body.status as TaskStatus]}`,
        body: body.comment ? `${t.title} · ${body.comment}` : t.title,
        link: `/tasks/${id}`,
      });
    }
    await audit(trx, ctx, 'update', 'task', id, { before: { status: t.status }, after: { status: body.status }, req });
    return after;
  });

/** Database work for DELETE /tasks/:id. */
export const remove = (ctx: Ctx, user: AuthUser, req: Request, id: string) =>
  withCtx(ctx, async (trx) => {
    const t = await loadTask(trx, id, user.id);
    if (t.createdBy !== user.id) throw forbidden('Only the person who created the task can delete it');
    await trx('tasks').where('id', id).update({ deleted_at: trx.fn.now() });
    await audit(trx, ctx, 'delete', 'task', id, { before: t, req });
  });
