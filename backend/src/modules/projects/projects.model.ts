// Model: projects with a team, milestones, a budget, progress updates and their tasks.
// A project is seen by its owner, its team, the leaders above the owner in the structure, and the admin.
import { type ProjectHealth, type ProjectStatus } from '@blp/shared';
import type { Request } from 'express';
import { withCtx, type Ctx, type Trx } from '../../db/knex';
import { audit } from '../../lib/audit';
import { bankTimezone } from '../../lib/bank';
import { todayIn } from '../../lib/dates';
import { AppError, forbidden, notFound } from '../../lib/errors';
import type { AuthUser } from '../../middleware/auth';
import { notify } from '../notifications/notifications.model';
import { orgIndex, type OrgIndex } from '../people/people.model';
import { createTask } from '../tasks/tasks.model';

type Me = AuthUser;
const day = (d: any) => (d ? (d instanceof Date ? d.toISOString().slice(0, 10) : String(d).slice(0, 10)) : null);
const num = (v: any) => (v === null || v === undefined ? null : Number(v));

interface Role {
  see: boolean;
  /** Owner, creator or admin: change the project, its team and milestones. */
  manage: boolean;
  /** Owner and team members: post updates, tick milestones, add tasks. */
  work: boolean;
}

async function roleIn(trx: Trx, org: OrgIndex, me: Me, p: any): Promise<Role> {
  const admin = me.role === 'bank_admin';
  const m = await trx('project_members').where({ project_id: p.id, user_id: me.id }).first('role');
  const owner = p.ownerId === me.id || p.createdBy === me.id;
  const above = org.teamOf(me.id).includes(p.ownerId);
  return { see: admin || owner || !!m || above, manage: admin || owner, work: owner || m?.role === 'member' };
}

/** Progress (from milestones when there are any, otherwise the last update) and health. */
function health(p: any, ms: any[], today: string): { progress: number; health: ProjectHealth } {
  const progress = ms.length ? Math.round((ms.filter((m) => m.doneAt).length / ms.length) * 100) : (p.progress ?? 0);
  if (p.status === 'done' || p.status === 'cancelled') return { progress, health: 'closed' };
  const end = day(p.endDate);
  if (end && end < today) return { progress, health: 'late' };
  const lateMilestone = ms.some((m) => !m.doneAt && day(m.dueDate) && day(m.dueDate)! < today);
  const budget = num(p.budget);
  const spentAhead = budget && budget > 0 ? Number(p.spent) / budget > progress / 100 + 0.15 : false;
  return { progress, health: lateMilestone || spentAhead ? 'at_risk' : 'on_track' };
}

function summary(p: any, ms: any[], org: OrgIndex, today: string, extra: Record<string, unknown> = {}) {
  const o = org.people.get(p.ownerId);
  return {
    id: p.id,
    name: p.name,
    goal: p.goal,
    status: p.status as ProjectStatus,
    priority: p.priority,
    ownerId: p.ownerId,
    ownerName: o?.name ?? '',
    office: p.unitName ?? null,
    startDate: day(p.startDate),
    endDate: day(p.endDate),
    budget: num(p.budget),
    spent: Number(p.spent),
    milestones: { done: ms.filter((m) => m.doneAt).length, total: ms.length },
    ...health(p, ms, today),
    ...extra,
  };
}

const base = (trx: Trx) =>
  trx('projects as p').leftJoin('org_units as o', 'o.id', 'p.org_unit_id').whereNull('p.deleted_at').select('p.*', 'o.name as unit_name');

/** Database work for GET /projects: projects I own or work on, and those of the people under me. */
export const list = (ctx: Ctx, me: Me, q: { scope?: 'mine' | 'all' | undefined; status?: string | undefined }) =>
  withCtx(ctx, async (trx) => {
    const org = await orgIndex(trx, me.bankId!);
    const today = todayIn(await bankTimezone(trx, me.bankId));
    const mine = new Set((await trx('project_members').where('user_id', me.id).select('project_id')).map((r: any) => r.projectId));
    const team = new Set(org.teamOf(me.id));
    const rows = await base(trx)
      .where('p.bank_id', me.bankId)
      .orderBy([{ column: 'p.end_date', order: 'asc', nulls: 'last' } as any, { column: 'p.name' }]);
    const visible = rows.filter((p: any) => {
      const involved = p.ownerId === me.id || p.createdBy === me.id || mine.has(p.id);
      if (q.scope === 'mine') return involved;
      return involved || me.role === 'bank_admin' || team.has(p.ownerId);
    });
    const filtered =
      q.status === 'open'
        ? visible.filter((p: any) => !['done', 'cancelled'].includes(p.status))
        : q.status
          ? visible.filter((p: any) => p.status === q.status)
          : visible;
    const ms = filtered.length
      ? await trx('project_milestones').whereIn(
          'project_id',
          filtered.map((p: any) => p.id),
        )
      : [];
    return filtered.map((p: any) =>
      summary(
        p,
        ms.filter((m: any) => m.projectId === p.id),
        org,
        today,
        { involved: p.ownerId === me.id || mine.has(p.id) },
      ),
    );
  });

export interface ProjectInput {
  name?: string | undefined;
  goal?: string | null | undefined;
  ownerId?: string | undefined;
  status?: ProjectStatus | undefined;
  priority?: 'low' | 'normal' | 'high' | undefined;
  startDate?: string | null | undefined;
  endDate?: string | null | undefined;
  budget?: number | null | undefined;
  spent?: number | undefined;
}

async function checkPerson(trx: Trx, bankId: string, id: string, field: string) {
  const u = await trx('users').where({ id, bank_id: bankId, status: 'active' }).first('id', 'org_unit_id');
  if (!u) throw new AppError('VALIDATION_ERROR', 'Choose an active person of your organisation', { [field]: 'Not found' });
  return u;
}

/** Database work for POST /projects. */
export const create = (
  ctx: Ctx,
  me: Me,
  b: ProjectInput & { name: string; memberIds?: string[] | undefined; milestones?: { title: string; dueDate?: string | null | undefined }[] | undefined },
  req?: Request,
) =>
  withCtx(ctx, async (trx) => {
    const ownerId = b.ownerId ?? me.id;
    const owner = await checkPerson(trx, me.bankId!, ownerId, 'ownerId');
    if (b.startDate && b.endDate && b.endDate < b.startDate)
      throw new AppError('VALIDATION_ERROR', 'The end is before the start', { endDate: 'Check the dates' });
    const [p] = await trx('projects')
      .insert({
        bank_id: me.bankId,
        name: b.name,
        goal: b.goal ?? null,
        owner_id: ownerId,
        org_unit_id: owner.orgUnitId,
        status: b.status ?? 'active',
        priority: b.priority ?? 'normal',
        start_date: b.startDate ?? null,
        end_date: b.endDate ?? null,
        budget: b.budget ?? null,
        created_by: me.id,
      })
      .returning('*');
    for (const [i, m] of (b.milestones ?? []).entries())
      await trx('project_milestones').insert({ project_id: p.id, bank_id: me.bankId, title: m.title, due_date: m.dueDate ?? null, sort_order: i });
    const members = [...new Set(b.memberIds ?? [])].filter((u) => u !== ownerId);
    for (const u of members) {
      await checkPerson(trx, me.bankId!, u, 'memberIds');
      await trx('project_members').insert({ project_id: p.id, user_id: u, bank_id: me.bankId, role: 'member' });
    }
    const who = (await trx('users').where('id', me.id).first('full_name'))?.fullName ?? '';
    for (const u of [...members, ...(ownerId !== me.id ? [ownerId] : [])])
      await notify(trx, me.bankId!, u, {
        event: 'project.added',
        title: `${who} added you to a project: ${b.name}`,
        body: ownerId === u ? 'You are the owner' : undefined,
        link: `/projects/${p.id}`,
      });
    await audit(trx, ctx, 'create', 'projects', p.id, { after: { name: b.name, ownerId, members: members.length }, req });
    return { id: p.id };
  });

/** Database work for GET /projects/:id. */
export const get = (ctx: Ctx, me: Me, id: string) =>
  withCtx(ctx, async (trx) => {
    const org = await orgIndex(trx, me.bankId!);
    const p = await base(trx).where('p.id', id).where('p.bank_id', me.bankId).first();
    if (!p) throw notFound('Project');
    const r = await roleIn(trx, org, me, p);
    if (!r.see) throw notFound('Project');
    const today = todayIn(await bankTimezone(trx, me.bankId));
    const ms = await trx('project_milestones')
      .where('project_id', id)
      .orderBy([{ column: 'sort_order' }, { column: 'due_date' }]);
    const members = await trx('project_members').where('project_id', id).select('user_id', 'role');
    const updates = await trx('project_updates as u')
      .leftJoin('users as w', 'w.id', 'u.user_id')
      .where('u.project_id', id)
      .orderBy('u.created_at', 'desc')
      .limit(30)
      .select('u.*', 'w.full_name as by_name');
    const tasks = await trx('tasks as t')
      .leftJoin('users as a', 'a.id', 't.assignee_id')
      .where({ 't.source_type': 'project', 't.source_id': id })
      .whereNull('t.deleted_at')
      .orderBy('t.due_date')
      .select('t.id', 't.title', 't.due_date', 't.status', 'a.full_name as assignee');
    const person = (uid: string) => {
      const x = org.people.get(uid);
      return { id: uid, name: x?.name ?? '', title: x ? org.title({ roleKey: x.role, positionId: x.positionId }) : '' };
    };
    return {
      ...summary(p, ms, org, today),
      createdBy: p.createdBy,
      members: members.map((m: any) => ({ ...person(m.userId), role: m.role })),
      owner: person(p.ownerId),
      milestoneList: ms.map((m: any) => ({
        id: m.id,
        title: m.title,
        dueDate: day(m.dueDate),
        done: !!m.doneAt,
        late: !m.doneAt && !!day(m.dueDate) && day(m.dueDate)! < today,
      })),
      updates: updates.map((u: any) => ({ id: u.id, body: u.body, progress: u.progress, spentAdd: num(u.spentAdd), by: u.byName, at: u.createdAt })),
      tasks: tasks.map((t: any) => ({ id: t.id, title: t.title, dueDate: day(t.dueDate), status: t.status, assignee: t.assignee })),
      can: r,
    };
  });

async function loadFor(trx: Trx, me: Me, id: string, need: 'manage' | 'work') {
  const org = await orgIndex(trx, me.bankId!);
  const p = await trx('projects').where({ id, bank_id: me.bankId }).whereNull('deleted_at').first();
  if (!p) throw notFound('Project');
  const r = await roleIn(trx, org, me, p);
  if (!r.see) throw notFound('Project');
  if (!r[need]) throw forbidden(need === 'manage' ? 'Only the owner can change this' : 'Only the project team can do this');
  return { p, org };
}

/** Database work for PATCH /projects/:id. */
export const update = (ctx: Ctx, me: Me, id: string, b: ProjectInput, req?: Request) =>
  withCtx(ctx, async (trx) => {
    const { p } = await loadFor(trx, me, id, 'manage');
    const cols: Record<string, unknown> = {};
    if (b.name) cols.name = b.name;
    if (b.goal !== undefined) cols.goal = b.goal;
    if (b.status) cols.status = b.status;
    if (b.priority) cols.priority = b.priority;
    if (b.startDate !== undefined) cols.start_date = b.startDate;
    if (b.endDate !== undefined) cols.end_date = b.endDate;
    if (b.budget !== undefined) cols.budget = b.budget;
    if (b.spent !== undefined) cols.spent = b.spent;
    if (b.ownerId && b.ownerId !== p.ownerId) {
      const o = await checkPerson(trx, me.bankId!, b.ownerId, 'ownerId');
      cols.owner_id = b.ownerId;
      cols.org_unit_id = o.orgUnitId;
      await notify(trx, me.bankId!, b.ownerId, { event: 'project.added', title: `You are now the owner of: ${b.name ?? p.name}`, link: `/projects/${id}` });
    }
    const start = (cols.start_date as string | undefined) ?? day(p.startDate);
    const end = (cols.end_date as string | undefined) ?? day(p.endDate);
    if (start && end && end < start) throw new AppError('VALIDATION_ERROR', 'The end is before the start', { endDate: 'Check the dates' });
    await trx('projects')
      .where('id', id)
      .update({ ...cols, updated_at: trx.fn.now() });
    await audit(trx, ctx, 'update', 'projects', id, { before: { status: p.status }, after: { fields: Object.keys(cols), status: cols.status }, req });
    return { id };
  });

/** Database work for DELETE /projects/:id. */
export const remove = (ctx: Ctx, me: Me, id: string, req?: Request) =>
  withCtx(ctx, async (trx) => {
    await loadFor(trx, me, id, 'manage');
    await trx('projects').where('id', id).update({ deleted_at: trx.fn.now() });
    await audit(trx, ctx, 'delete', 'projects', id, { req });
    return { ok: true };
  });

/** Database work for PUT /projects/:id/members: the project team (members work on it; viewers follow it). */
export const setMembers = (ctx: Ctx, me: Me, id: string, list: { userId: string; role: 'member' | 'viewer' }[], req?: Request) =>
  withCtx(ctx, async (trx) => {
    const { p } = await loadFor(trx, me, id, 'manage');
    const before = new Set((await trx('project_members').where('project_id', id).select('user_id')).map((r: any) => r.userId));
    const keep = list.filter((m) => m.userId !== p.ownerId);
    for (const m of keep) await checkPerson(trx, me.bankId!, m.userId, 'userId');
    await trx('project_members').where('project_id', id).del();
    if (keep.length) await trx('project_members').insert(keep.map((m) => ({ project_id: id, user_id: m.userId, bank_id: me.bankId, role: m.role })));
    const who = (await trx('users').where('id', me.id).first('full_name'))?.fullName ?? '';
    for (const m of keep)
      if (!before.has(m.userId))
        await notify(trx, me.bankId!, m.userId, { event: 'project.added', title: `${who} added you to a project: ${p.name}`, link: `/projects/${id}` });
    await audit(trx, ctx, 'update', 'project_members', id, { after: { count: keep.length }, req });
    return { count: keep.length };
  });

/** Database work for POST /projects/:id/milestones. */
export const addMilestone = (ctx: Ctx, me: Me, id: string, b: { title: string; dueDate?: string | null | undefined }) =>
  withCtx(ctx, async (trx) => {
    await loadFor(trx, me, id, 'manage');
    const max = await trx('project_milestones').where('project_id', id).max('sort_order as m').first();
    const [m] = await trx('project_milestones')
      .insert({ project_id: id, bank_id: me.bankId, title: b.title, due_date: b.dueDate ?? null, sort_order: Number(max?.m ?? -1) + 1 })
      .returning('id');
    return { id: m.id };
  });

/** Database work for PATCH /projects/:id/milestones/:mid: the owner changes it; the team ticks it done. */
export const updateMilestone = (
  ctx: Ctx,
  me: Me,
  id: string,
  mid: string,
  b: { title?: string | undefined; dueDate?: string | null | undefined; done?: boolean | undefined },
  req?: Request,
) =>
  withCtx(ctx, async (trx) => {
    const onlyDone = b.title === undefined && b.dueDate === undefined;
    const { p } = await loadFor(trx, me, id, onlyDone ? 'work' : 'manage');
    const m = await trx('project_milestones').where({ id: mid, project_id: id }).first();
    if (!m) throw notFound('Milestone');
    await trx('project_milestones')
      .where('id', mid)
      .update({
        ...(b.title ? { title: b.title } : {}),
        ...(b.dueDate !== undefined ? { due_date: b.dueDate } : {}),
        ...(b.done !== undefined ? { done_at: b.done ? trx.fn.now() : null } : {}),
      });
    if (b.done && !m.doneAt && p.ownerId !== me.id)
      await notify(trx, me.bankId!, p.ownerId, { event: 'project.milestone', title: `Milestone done: ${m.title}`, body: p.name, link: `/projects/${id}` });
    if (b.done !== undefined) await audit(trx, ctx, b.done ? 'complete' : 'reopen', 'project_milestones', mid, { req });
    return { id: mid };
  });

/** Database work for DELETE /projects/:id/milestones/:mid. */
export const removeMilestone = (ctx: Ctx, me: Me, id: string, mid: string) =>
  withCtx(ctx, async (trx) => {
    await loadFor(trx, me, id, 'manage');
    const n = await trx('project_milestones').where({ id: mid, project_id: id }).del();
    if (!n) throw notFound('Milestone');
    return { ok: true };
  });

/** Database work for POST /projects/:id/updates: a progress note, optionally with progress (%) and money spent. */
export const addUpdate = (
  ctx: Ctx,
  me: Me,
  id: string,
  b: { body: string; progress?: number | null | undefined; spentAdd?: number | null | undefined },
  req?: Request,
) =>
  withCtx(ctx, async (trx) => {
    const { p } = await loadFor(trx, me, id, 'work');
    const [u] = await trx('project_updates')
      .insert({ project_id: id, bank_id: me.bankId, user_id: me.id, body: b.body, progress: b.progress ?? null, spent_add: b.spentAdd ?? null })
      .returning('id');
    await trx('projects')
      .where('id', id)
      .update({
        ...(b.progress !== null && b.progress !== undefined ? { progress: b.progress } : {}),
        ...(b.spentAdd ? { spent: trx.raw('spent + ?', [b.spentAdd]) } : {}),
        updated_at: trx.fn.now(),
      });
    if (p.ownerId !== me.id) {
      const who = (await trx('users').where('id', me.id).first('full_name'))?.fullName ?? '';
      await notify(trx, me.bankId!, p.ownerId, {
        event: 'project.update',
        title: `${who} posted an update: ${p.name}`,
        body: b.body.slice(0, 120),
        link: `/projects/${id}`,
      });
    }
    await audit(trx, ctx, 'create', 'project_updates', u.id, { after: { projectId: id, progress: b.progress ?? null, spent: b.spentAdd ?? null }, req });
    return { id: u.id };
  });

/** Database work for POST /projects/:id/tasks: a task for the project (the usual rules for giving tasks apply). */
export const addTask = (
  ctx: Ctx,
  me: Me,
  id: string,
  b: { title: string; dueDate: string; assigneeId?: string | null | undefined; priority?: string | undefined },
) =>
  withCtx(ctx, async (trx) => {
    await loadFor(trx, me, id, 'work');
    return createTask(trx, ctx, {
      title: b.title,
      dueDate: b.dueDate,
      assigneeId: b.assigneeId ?? null,
      ...(b.priority ? { priority: b.priority } : {}),
      sourceType: 'project',
      sourceId: id,
    });
  });
