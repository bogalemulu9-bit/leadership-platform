// Model: data access for visits: queries, columns, types and data rules. Controllers call these; the request is passed only for the audit trail.
import { visitScore } from '@blp/shared';
import type { Request } from 'express';
import { withCtx, type Ctx, type Trx } from '../../db/knex';
import { audit } from '../../lib/audit';
import { bankTimezone } from '../../lib/bank';
import { assertUnitInScope, scopeUnits, ScopeUser } from '../../lib/branches';
import { todayIn } from '../../lib/dates';
import { AppError, forbidden, notFound } from '../../lib/errors';
import type { AuthUser } from '../../middleware/auth';
import { createFinding } from '../findings/findings.model';
import { notify } from '../notifications/notifications.model';
import { createTask } from '../tasks/tasks.model';

export async function loadVisit(trx: Trx, req: any, id: string) {
  const units = await scopeUnits(trx, su(req));
  const v = await trx('visits as v')
    .join('org_units as o', 'o.id', 'v.org_unit_id')
    .join('users as u', 'u.id', 'v.visitor_id')
    .where('v.id', id)
    .where((w) => (units.length ? w.whereIn('v.org_unit_id', units).orWhere('v.visitor_id', req.user.id) : w.where('v.visitor_id', req.user.id)))
    .first('v.*', 'o.name as unit_name', 'u.full_name as visitor_name');
  if (!v) throw notFound('Visit');
  return v;
}

export const su = (req: any): ScopeUser => ({ id: req.user.id, bankId: req.user.bankId, role: req.user.role, unitId: req.user.unitId });

/** Database work for GET /visits. */
export const list = (ctx: Ctx, user: AuthUser, req: Request, q: { status: 'planned' | 'all' | 'completed'; unitId?: string | undefined }) =>
  withCtx(ctx, async (trx) => {
    const units = await scopeUnits(trx, su(req));
    const today = todayIn(await bankTimezone(trx, user.bankId));
    const qb = trx('visits as v')
      .join('org_units as o', 'o.id', 'v.org_unit_id')
      .join('users as u', 'u.id', 'v.visitor_id')
      .where((w) => (units.length ? w.whereIn('v.org_unit_id', units).orWhere('v.visitor_id', user.id) : w.where('v.visitor_id', user.id)))
      .select(
        'v.id',
        'v.org_unit_id',
        'o.name as unit_name',
        'v.visitor_id',
        'u.full_name as visitor_name',
        'v.planned_date',
        'v.status',
        'v.score',
        'v.completed_at',
      )
      .select(trx.raw(`(select count(*) from visit_answers a where a.visit_id = v.id and a.answer = 'issue') as issues`));
    if (q.unitId) qb.where('v.org_unit_id', q.unitId);
    if (q.status === 'planned') qb.where('v.status', 'planned').orderBy('v.planned_date');
    else if (q.status === 'completed') qb.where('v.status', 'completed').orderBy('v.completed_at', 'desc');
    else qb.whereNot('v.status', 'cancelled').orderBy('v.planned_date', 'desc');
    return (await qb.limit(200)).map((r: any) => ({
      ...r,
      score: r.score == null ? null : Number(r.score),
      issues: Number(r.issues),
      late: r.status === 'planned' && r.plannedDate < today,
    }));
  });

/** Database work for POST /visits. */
export const create = (ctx: Ctx, user: AuthUser, req: Request, body: { orgUnitId: string; plannedDate: string; note?: string | null | undefined }) =>
  withCtx(ctx, async (trx) => {
    await assertUnitInScope(trx, su(req), body.orgUnitId);
    const t = await trx('checklist_templates').where({ bank_id: user.bankId, is_default: true }).first();
    if (!t) throw new AppError('CONFLICT', 'No checklist is set for your bank. Ask your Bank Admin.');
    const [v] = await trx('visits')
      .insert({
        bank_id: user.bankId,
        org_unit_id: body.orgUnitId,
        visitor_id: user.id,
        template_id: t.id,
        items: JSON.stringify(t.items),
        planned_date: body.plannedDate,
        note: body.note ?? null,
      })
      .returning('*');
    await audit(trx, ctx, 'create', 'visit', v.id, { req });
    return v;
  });

/** Database work for GET /visits/:id. */
export const get = (ctx: Ctx, user: AuthUser, req: Request, id: string) =>
  withCtx(ctx, async (trx) => {
    const v = await loadVisit(trx, req, id);
    const answers = await trx('visit_answers').where('visit_id', id).select('item_key', 'answer', 'note', 'photo_file_id');
    const findings = await trx('audit_findings').where('visit_id', id).whereNull('deleted_at').select('id', 'finding', 'status', 'severity');
    const tasks = await trx('tasks as t')
      .join('users as a', 'a.id', 't.assignee_id')
      .where({ 't.source_type': 'visit', 't.source_id': id })
      .whereNull('t.deleted_at')
      .select('t.id', 't.title', 't.status', 'a.full_name as assignee_name');
    return { ...v, score: v.score == null ? null : Number(v.score), answers, findings, tasks, canEdit: v.visitorId === user.id && v.status === 'planned' };
  });

/** Database work for PUT /visits/:id/answers. */
export const setAnswers = (
  ctx: Ctx,
  user: AuthUser,
  req: Request,
  id: string,
  body: { answers: { itemKey: string; answer: 'ok' | 'issue' | 'na'; note?: string | null | undefined; photoFileId?: string | null | undefined }[] },
) =>
  withCtx(ctx, async (trx) => {
    const v = await loadVisit(trx, req, id);
    if (v.visitorId !== user.id) throw forbidden('Only the visitor records answers');
    if (v.status !== 'planned') throw new AppError('CONFLICT', 'This visit is already finished');
    const keys = new Set((v.items as any[]).map((i) => i.key));
    for (const a of body.answers) {
      if (!keys.has(a.itemKey)) continue;
      if (a.answer === 'issue' && !a.note) throw new AppError('VALIDATION_ERROR', 'Say what the issue is', { [a.itemKey]: 'Write a short note' });
      await trx('visit_answers')
        .insert({ visit_id: id, bank_id: v.bankId, item_key: a.itemKey, answer: a.answer, note: a.note ?? null, photo_file_id: a.photoFileId ?? null })
        .onConflict(['visit_id', 'item_key'])
        .merge(['answer', 'note', 'photo_file_id']);
    }
    await trx('visits').where('id', id).update({ updated_at: trx.fn.now() });
  });

/** Database work for POST /visits/:id/complete. */
export const complete = (ctx: Ctx, user: AuthUser, req: Request, id: string, body: { note?: string | null | undefined }) =>
  withCtx(ctx, async (trx) => {
    const v = await loadVisit(trx, req, id);
    if (v.visitorId !== user.id) throw forbidden();
    if (v.status !== 'planned') throw new AppError('CONFLICT', 'This visit is already finished');
    const answers = await trx('visit_answers').where('visit_id', id).select('answer');
    const total = (v.items as any[]).length;
    if (answers.length < total)
      throw new AppError('VALIDATION_ERROR', `Answer every item first (${answers.length} of ${total} done). Use N/A when an item does not apply.`);
    const score = visitScore(answers);
    const issues = answers.filter((a: any) => a.answer === 'issue').length;
    await trx('visits')
      .where('id', id)
      .update({ status: 'completed', score, completed_at: trx.fn.now(), updated_at: trx.fn.now(), ...(body.note ? { note: body.note } : {}) });
    // Tell the branch's managers the result.
    const managers = await trx('users')
      .where({ org_unit_id: v.orgUnitId, status: 'active' })
      .whereIn('role_key', ['branch_manager', 'branch_supervisor'])
      .select('id');
    for (const m of managers) {
      await notify(trx, v.bankId, m.id, {
        event: 'visit.completed',
        title: `Visit report: ${v.unitName} scored ${score ?? '-'}%`,
        body: `${issues} issue${issues === 1 ? '' : 's'} found by ${v.visitorName}`,
        link: `/visits/${id}`,
      });
    }
    await audit(trx, ctx, 'complete', 'visit', id, { after: { score, issues }, req });
    return { score, issues };
  });

/** Database work for POST /visits/:id/cancel. */
export const cancel = (ctx: Ctx, user: AuthUser, req: Request, id: string) =>
  withCtx(ctx, async (trx) => {
    const v = await loadVisit(trx, req, id);
    if (v.visitorId !== user.id || v.status !== 'planned') throw forbidden('Only a planned visit of yours can be cancelled');
    await trx('visits').where('id', id).update({ status: 'cancelled', updated_at: trx.fn.now() });
  });

/** Database work for POST /visits/:id/issues/:itemKey/:what. */
export const issues = (
  ctx: Ctx,
  req: Request,
  id: string,
  what: 'finding' | 'task',
  body: { dueDate: string; severity: 'low' | 'medium' | 'high'; assigneeId?: string | null | undefined },
) =>
  withCtx(ctx, async (trx) => {
    const v = await loadVisit(trx, req, id);
    const item = (v.items as any[]).find((i) => i.key === req.params.itemKey);
    const ans = item && (await trx('visit_answers').where({ visit_id: id, item_key: item.key }).first());
    if (!item || ans?.answer !== 'issue') throw notFound('Issue');
    const text = `${v.unitName}: ${item.text}${ans.note ? ` (${ans.note})` : ''}`;
    if (what === 'task')
      return createTask(trx, ctx, { title: text.slice(0, 300), dueDate: body.dueDate, assigneeId: body.assigneeId, sourceType: 'visit', sourceId: id });
    return createFinding(trx, req, {
      orgUnitId: v.orgUnitId,
      finding: `${item.text}${ans.note ? `: ${ans.note}` : ''}`,
      source: 'own_visit',
      severity: body.severity,
      responsibleId: body.assigneeId ?? null,
      dueDate: body.dueDate,
      visitId: id,
    });
  });
