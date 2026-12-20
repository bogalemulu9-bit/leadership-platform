// Model: data access for findings: queries, columns, types and data rules. Controllers call these; the request is passed only for the audit trail.
import type { Request } from 'express';
import { z } from 'zod';
import { withCtx, type Ctx, type Trx } from '../../db/knex';
import { audit } from '../../lib/audit';
import { bankTimezone } from '../../lib/bank';
import { assertUnitInScope, scopeUnits, ScopeUser } from '../../lib/branches';
import { todayIn } from '../../lib/dates';
import { AppError, forbidden, notFound } from '../../lib/errors';
import type { AuthUser } from '../../middleware/auth';
import { notify } from '../notifications/notifications.model';
import { createTask } from '../tasks/tasks.model';
import { schema } from './findings.schema';

export async function checkResponsible(trx: Trx, unitIds: string[], id?: string | null) {
  if (!id) return;
  const u = await trx('users').where({ id, status: 'active' }).whereIn('org_unit_id', unitIds).first('id');
  if (!u) throw new AppError('VALIDATION_ERROR', 'Choose someone in your area', { responsibleId: 'Not in your area' });
}

export async function createFinding(trx: Trx, req: any, input: z.infer<typeof schema> & { visitId?: string }) {
  const units = await scopeUnits(trx, su(req));
  await assertUnitInScope(trx, su(req), input.orgUnitId);
  await checkResponsible(trx, units, input.responsibleId);
  const [f] = await trx('audit_findings')
    .insert({
      bank_id: req.user.bankId,
      org_unit_id: input.orgUnitId,
      created_by: req.user.id,
      finding: input.finding,
      source: input.source,
      severity: input.severity,
      responsible_id: input.responsibleId ?? null,
      due_date: input.dueDate,
      visit_id: input.visitId ?? null,
    })
    .returning('*');
  if (input.responsibleId && input.responsibleId !== req.user.id) {
    await notify(trx, req.user.bankId, input.responsibleId, {
      event: 'finding.assigned',
      title: `Audit finding to close by ${input.dueDate}`,
      body: input.finding.slice(0, 140),
      link: `/findings/${f.id}`,
    });
  }
  await audit(trx, req.ctx, 'create', 'finding', f.id, { req });
  return f;
}

/** Visible in the branch and above, and to the person responsible. */
export async function loadFinding(trx: Trx, req: any, id: string) {
  const units = await scopeUnits(trx, su(req));
  const f = await trx('audit_findings as f')
    .join('org_units as o', 'o.id', 'f.org_unit_id')
    .leftJoin('users as r', 'r.id', 'f.responsible_id')
    .join('users as c', 'c.id', 'f.created_by')
    .where('f.id', id)
    .whereNull('f.deleted_at')
    .where((w) => (units.length ? w.whereIn('f.org_unit_id', units).orWhere('f.responsible_id', req.user.id) : w.where('f.responsible_id', req.user.id)))
    .first('f.*', 'o.name as unit_name', 'r.full_name as responsible_name', 'c.full_name as creator_name');
  if (!f) throw notFound('Finding');
  return { f, units };
}

export const su = (req: any): ScopeUser => ({ id: req.user.id, bankId: req.user.bankId, role: req.user.role, unitId: req.user.unitId });

/** Database work for GET /findings. */
export const list = (
  ctx: Ctx,
  user: AuthUser,
  req: Request,
  q: { status: 'open' | 'closed' | 'all'; unitId?: string | undefined; mine?: '0' | '1' | undefined },
) =>
  withCtx(ctx, async (trx) => {
    const units = await scopeUnits(trx, su(req));
    const today = todayIn(await bankTimezone(trx, user.bankId));
    const qb = trx('audit_findings as f')
      .join('org_units as o', 'o.id', 'f.org_unit_id')
      .leftJoin('users as r', 'r.id', 'f.responsible_id')
      .whereNull('f.deleted_at')
      .where((w) => (units.length ? w.whereIn('f.org_unit_id', units).orWhere('f.responsible_id', user.id) : w.where('f.responsible_id', user.id)))
      .select(
        'f.id',
        'f.org_unit_id',
        'o.name as unit_name',
        'f.finding',
        'f.source',
        'f.severity',
        'f.status',
        'f.due_date',
        'f.responsible_id',
        'r.full_name as responsible_name',
        'f.closed_at',
      );
    if (q.unitId) qb.where('f.org_unit_id', q.unitId);
    if (q.mine === '1') qb.where('f.responsible_id', user.id);
    if (q.status === 'open') qb.whereNot('f.status', 'closed').orderByRaw(`f.due_date, case f.severity when 'high' then 0 when 'medium' then 1 else 2 end`);
    else if (q.status === 'closed') qb.where('f.status', 'closed').orderBy('f.closed_at', 'desc');
    else qb.orderBy('f.due_date', 'desc');
    return (await qb.limit(300)).map((r: any) => ({ ...r, overdue: r.status !== 'closed' && r.dueDate < today }));
  });

/** Database work for POST /findings. */
export const create = (
  ctx: Ctx,
  req: Request,
  body: {
    orgUnitId: string;
    finding: string;
    dueDate: string;
    source: 'internal_audit' | 'regulator' | 'own_visit';
    severity: 'low' | 'medium' | 'high';
    responsibleId?: string | null | undefined;
  },
) => withCtx(ctx, (trx) => createFinding(trx, req, body));

/** Database work for GET /findings/:id. */
export const get = (ctx: Ctx, user: AuthUser, req: Request, id: string) =>
  withCtx(ctx, async (trx) => {
    const { f, units } = await loadFinding(trx, req, id);
    const today = todayIn(await bankTimezone(trx, user.bankId));
    const tasks = await trx('tasks as t')
      .join('users as a', 'a.id', 't.assignee_id')
      .where({ 't.source_type': 'finding', 't.source_id': id })
      .whereNull('t.deleted_at')
      .select('t.id', 't.title', 't.status', 't.due_date', 'a.full_name as assignee_name');
    const aboveBranch = units.includes(f.orgUnitId) && user.unitId !== f.orgUnitId;
    return {
      ...f,
      overdue: f.status !== 'closed' && f.dueDate < today,
      tasks,
      can: { edit: f.createdBy === user.id || aboveBranch, delete: f.createdBy === user.id },
    };
  });

/** Database work for PATCH /findings/:id. */
export const update = (
  ctx: Ctx,
  user: AuthUser,
  req: Request,
  id: string,
  body: {
    dueDate?: string | undefined;
    finding?: string | undefined;
    source?: 'internal_audit' | 'regulator' | 'own_visit' | undefined;
    severity?: 'low' | 'medium' | 'high' | undefined;
    responsibleId?: string | null | undefined;
  },
) =>
  withCtx(ctx, async (trx) => {
    const { f, units } = await loadFinding(trx, req, id);
    if (f.createdBy !== user.id && !(units.includes(f.orgUnitId) && user.unitId !== f.orgUnitId))
      throw forbidden('Only the person who recorded it, or a manager above the branch, can change it');
    await checkResponsible(trx, units, body.responsibleId);
    const patch: Record<string, unknown> = { updated_at: trx.fn.now() };
    for (const [k, v] of Object.entries(body)) if (v !== undefined) patch[k.replace(/[A-Z]/g, (c) => '_' + c.toLowerCase())] = v;
    const [after] = await trx('audit_findings').where('id', id).update(patch).returning('*');
    if (body.responsibleId && body.responsibleId !== f.responsibleId && body.responsibleId !== user.id) {
      await notify(trx, f.bankId, body.responsibleId, {
        event: 'finding.assigned',
        title: `Audit finding to close by ${after.dueDate}`,
        body: after.finding.slice(0, 140),
        link: `/findings/${id}`,
      });
    }
    await audit(trx, ctx, 'update', 'finding', id, { after: body, req });
    return after;
  });

/** Database work for POST /findings/:id/status. */
export const status = (
  ctx: Ctx,
  user: AuthUser,
  req: Request,
  id: string,
  body: { status: 'in_progress' | 'open' | 'closed'; closingNote?: string | null | undefined; evidenceFileId?: string | null | undefined },
) =>
  withCtx(ctx, async (trx) => {
    const { f } = await loadFinding(trx, req, id);
    if (body.status === 'closed' && !body.closingNote) throw new AppError('VALIDATION_ERROR', 'Say how it was fixed', { closingNote: 'Required to close' });
    await trx('audit_findings')
      .where('id', id)
      .update({
        status: body.status,
        closing_note: body.status === 'closed' ? body.closingNote : f.closingNote,
        evidence_file_id: body.evidenceFileId ?? f.evidenceFileId,
        closed_at: body.status === 'closed' ? trx.fn.now() : null,
        updated_at: trx.fn.now(),
      });
    const other = user.id === f.createdBy ? f.responsibleId : f.createdBy;
    if (other && other !== user.id) {
      await notify(trx, f.bankId, other, {
        event: 'finding.status',
        title: `Finding ${body.status === 'closed' ? 'closed' : body.status.replace('_', ' ')}: ${f.unitName}`,
        body: (body.closingNote ?? f.finding).slice(0, 140),
        link: `/findings/${id}`,
      });
    }
    await audit(trx, ctx, 'status', 'finding', id, { after: body, req });
  });

/** Database work for POST /findings/:id/tasks. */
export const tasks = (ctx: Ctx, req: Request, id: string, body: { title: string; dueDate: string; assigneeId?: string | null | undefined }) =>
  withCtx(ctx, async (trx) => {
    await loadFinding(trx, req, id);
    return createTask(trx, ctx, { ...body, sourceType: 'finding', sourceId: id });
  });

/** Database work for DELETE /findings/:id. */
export const remove = (ctx: Ctx, user: AuthUser, req: Request, id: string) =>
  withCtx(ctx, async (trx) => {
    const { f } = await loadFinding(trx, req, id);
    if (f.createdBy !== user.id) throw forbidden('Only the person who recorded it can delete it');
    await trx('audit_findings').where('id', id).update({ deleted_at: trx.fn.now() });
    await audit(trx, ctx, 'delete', 'finding', id, { req });
  });
