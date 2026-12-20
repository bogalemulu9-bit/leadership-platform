// Model: approvals. A person sends a request of a type the organisation set up; it goes through that type's steps,
// one approver at a time. Each approver approves, sends it back for changes, or rejects it.
// A request is seen by the one who sent it, its approvers and the organisation admin. Comments stay out of the audit log.
import {
  BANK_ROLE_KEYS,
  DEFAULT_APPROVAL_TYPES,
  type ApprovalDecision,
  type ApprovalStatus,
  type ApprovalStepRule,
  type ApprovalStepStatus,
} from '@blp/shared';
import type { Request } from 'express';
import { withCtx, type Ctx, type Trx } from '../../db/knex';
import { removeItem } from '../../lib/listItems';
import { audit } from '../../lib/audit';
import { hiddenRoles, roleLabelMap } from '../../lib/bank';
import { signDownload } from '../../lib/downloads';
import { AppError, forbidden, notFound } from '../../lib/errors';
import type { AuthUser } from '../../middleware/auth';
import { notify } from '../notifications/notifications.model';
import { orgIndex, type OrgIndex } from '../people/people.model';

type Me = AuthUser;
const num = (v: any) => (v === null || v === undefined ? null : Number(v));
const money = (n: number) => `${n.toLocaleString('en-US', { maximumFractionDigits: 2 })} ETB`;

/* ---------------- other modules' records ---------------- */

/**
 * A module whose records are approved here (expenses, documents) registers how to follow a request:
 * sync is called in the same transaction each time the request changes; notes adds lines for the approver.
 */
export interface ApprovalSource {
  sync(trx: Trx, r: { sourceId: string; status: ApprovalStatus; amount: number | null }): Promise<void>;
  notes?(trx: Trx, sourceId: string): Promise<{ text: string; sub?: string; warn?: boolean }[]>;
  /** The screen that opens the record: kind and id for the app. */
  link?: string;
}
const sources = new Map<string, ApprovalSource>();
export const registerApprovalSource = (type: string, s: ApprovalSource) => void sources.set(type, s);
async function syncSource(trx: Trx, id: string) {
  const r = await trx('approval_requests').where('id', id).first('source_type', 'source_id', 'status', 'amount');
  const s = r?.sourceType ? sources.get(r.sourceType) : undefined;
  if (s && r.sourceId) await s.sync(trx, { sourceId: r.sourceId, status: r.status, amount: num(r.amount) });
}

/* ---------------- request types ---------------- */

export interface TypeInput {
  name?: string | undefined;
  description?: string | null | undefined;
  hasAmount?: boolean | undefined;
  steps?: ApprovalStepRule[] | undefined;
  active?: boolean | undefined;
}

const typeOut = (t: any) => ({
  id: t.id,
  key: t.key,
  name: t.name,
  description: t.description,
  hasAmount: t.hasAmount,
  steps: (t.steps ?? []) as ApprovalStepRule[],
  active: t.active,
});

/** The organisation's request types; the defaults are added the first time. */
export async function typesOf(trx: Trx, bankId: string) {
  let rows = await trx('approval_types').where('bank_id', bankId).orderBy(['sort_order', 'name']);
  if (!rows.length) {
    await trx('approval_types').insert(
      DEFAULT_APPROVAL_TYPES.map((d, i) => ({
        bank_id: bankId,
        key: d.key,
        name: d.name,
        has_amount: d.hasAmount,
        steps: JSON.stringify(d.steps),
        sort_order: i,
      })),
    );
    rows = await trx('approval_types').where('bank_id', bankId).orderBy(['sort_order', 'name']);
  }
  return rows.filter((r: any) => !r.archivedAt).map(typeOut);
}

async function checkSteps(trx: Trx, bankId: string, steps: ApprovalStepRule[]) {
  if (!steps.length) throw new AppError('VALIDATION_ERROR', 'Add at least one approval step', { steps: 'Required' });
  for (const s of steps) {
    if (s.rule === 'person') {
      const u = s.userId ? await trx('users').where({ id: s.userId, bank_id: bankId }).first('id') : null;
      if (!u) throw new AppError('VALIDATION_ERROR', 'Choose the person who approves', { steps: 'Choose a person' });
    }
    if (s.rule === 'role' && !s.roleKey) throw new AppError('VALIDATION_ERROR', 'Choose the position that approves', { steps: 'Choose a position' });
  }
  return steps.map((s) => ({
    rule: s.rule,
    ...(s.rule === 'role' ? { roleKey: s.roleKey } : {}),
    ...(s.rule === 'person' ? { userId: s.userId } : {}),
    ...(s.minAmount ? { minAmount: s.minAmount } : {}),
  }));
}

/** Database work for the setup screen (Super Admin or organisation admin). */
export const getSetup = (ctx: Ctx, bankId: string) =>
  withCtx(ctx, async (trx) => {
    const types = await typesOf(trx, bankId);
    const people = await trx('users').where({ bank_id: bankId, status: 'active' }).orderBy('full_name').select('id', 'full_name', 'role_key');
    const org = await orgIndex(trx, bankId);
    const labels = await roleLabelMap(trx, bankId);
    const hidden = await hiddenRoles(trx, bankId);
    const roles = BANK_ROLE_KEYS.filter((r) => !hidden.includes(r)).map((r) => ({ key: r, label: labels[r] }));
    return { types, roles, people: people.map((u: any) => ({ id: u.id, name: u.fullName, title: org.title(u) })) };
  });

export const addType = (ctx: Ctx, bankId: string, b: TypeInput & { name: string }, req?: Request) =>
  withCtx(ctx, async (trx) => {
    const same = await trx('approval_types').where('bank_id', bankId).whereNull('archived_at').whereRaw('lower(name) = lower(?)', [b.name]).first('id');
    if (same) throw new AppError('CONFLICT', 'There is already a request type with this name', { name: 'Already used' });
    const steps = await checkSteps(trx, bankId, b.steps ?? [{ rule: 'manager' }]);
    const max = await trx('approval_types').where('bank_id', bankId).max('sort_order as m').first();
    const [t] = await trx('approval_types')
      .insert({
        bank_id: bankId,
        name: b.name,
        description: b.description ?? null,
        has_amount: b.hasAmount ?? false,
        steps: JSON.stringify(steps),
        sort_order: Number(max?.m ?? 0) + 1,
      })
      .returning('*');
    await audit(trx, ctx, 'create', 'approval_types', t.id, { after: { name: b.name, steps: steps.length }, req, bankId });
    return typeOut(t);
  });

export const updateType = (ctx: Ctx, bankId: string, id: string, b: TypeInput, req?: Request) =>
  withCtx(ctx, async (trx) => {
    const t = await trx('approval_types').where({ id, bank_id: bankId }).whereNull('archived_at').first();
    if (!t) throw notFound('Request type');
    if (b.name && b.name.toLowerCase() !== t.name.toLowerCase()) {
      const same = await trx('approval_types').where('bank_id', bankId).whereNull('archived_at').whereRaw('lower(name) = lower(?)', [b.name]).first('id');
      if (same) throw new AppError('CONFLICT', 'There is already a request type with this name', { name: 'Already used' });
    }
    const patch: Record<string, unknown> = {};
    if (b.name !== undefined) patch.name = b.name;
    if (b.description !== undefined) patch.description = b.description;
    if (b.hasAmount !== undefined) patch.has_amount = b.hasAmount;
    if (b.active !== undefined) patch.active = b.active;
    if (b.steps !== undefined) patch.steps = JSON.stringify(await checkSteps(trx, bankId, b.steps));
    const [r] = await trx('approval_types').where('id', id).update(patch).returning('*');
    await audit(trx, ctx, 'update', 'approval_types', id, { before: { name: t.name, active: t.active }, after: { fields: Object.keys(patch) }, req, bankId });
    return typeOut(r);
  });

/** Remove a request type: deleted when never used, otherwise archived (its requests keep it). */
export const removeType = (ctx: Ctx, bankId: string, id: string, req?: Request) =>
  withCtx(ctx, async (trx) => {
    const r = await removeItem(trx, 'approval_types', bankId, id, [['approval_requests', 'type_id']]);
    await audit(trx, ctx, 'delete', 'approval_types', id, { after: r, req, bankId });
    return r;
  });

/* ---------------- who approves ---------------- */

/**
 * The approvers of a request, in order. Steps below their amount are left out, and so is anyone already in the
 * list or the requester. When nobody is found the organisation admin approves.
 */
export function approversFor(org: OrgIndex, requesterId: string, steps: ApprovalStepRule[], amount: number | null): string[] {
  const out: string[] = [];
  let last = requesterId;
  for (const s of steps) {
    if (s.minAmount && (amount === null || amount < s.minAmount)) continue;
    let who: string | null = null;
    if (s.rule === 'manager') who = org.managerOf(requesterId);
    else if (s.rule === 'next_manager') who = org.managerOf(last);
    else if (s.rule === 'person') who = s.userId && org.people.has(s.userId) ? s.userId : null;
    else if (s.rule === 'role' && s.roleKey) {
      let m = org.managerOf(requesterId);
      const seen = new Set<string>();
      while (m && !seen.has(m)) {
        if (org.people.get(m)?.role === s.roleKey) {
          who = m;
          break;
        }
        seen.add(m);
        m = org.managerOf(m);
      }
      if (!who)
        who = [...org.people.values()].filter((p) => p.role === s.roleKey && p.id !== requesterId).sort((a, b) => a.name.localeCompare(b.name))[0]?.id ?? null;
    }
    if (who) last = who;
    if (who && who !== requesterId && !out.includes(who)) out.push(who);
  }
  if (!out.length) {
    const admin = [...org.people.values()].filter((p) => p.role === 'bank_admin' && p.id !== requesterId).sort((a, b) => a.name.localeCompare(b.name))[0];
    if (admin) out.push(admin.id);
  }
  return out;
}

/** Database work for GET /approvals/preview: who a request of this type and amount would go to. */
export const preview = (ctx: Ctx, me: Me, typeId: string, amount: number | null) =>
  withCtx(ctx, async (trx) => {
    const t = await trx('approval_types').where({ id: typeId, bank_id: me.bankId, active: true }).first();
    if (!t) throw notFound('Request type');
    const org = await orgIndex(trx, me.bankId!);
    return approversFor(org, me.id, t.steps ?? [], amount).map((id) => {
      const p = org.people.get(id)!;
      return { id, name: p.name, title: org.title(p) };
    });
  });

/* ---------------- requests ---------------- */

async function loadRequest(trx: Trx, me: Me, id: string) {
  const r = await trx('approval_requests as r')
    .join('approval_types as t', 't.id', 'r.type_id')
    .where({ 'r.id': id, 'r.bank_id': me.bankId })
    .first('r.*', 't.name as type_name', 't.has_amount');
  if (!r) throw notFound('Request');
  return r;
}

async function access(trx: Trx, me: Me, r: any) {
  const steps = await trx('approval_steps').where({ request_id: r.id }).orderBy(['round', 'step_no']);
  const mine = r.requestedBy === me.id;
  const approver = steps.some((s: any) => s.approverId === me.id);
  const admin = me.role === 'bank_admin';
  if (!mine && !approver && !admin) throw notFound('Request');
  return { steps, mine, approver, admin };
}

const currentRound = (steps: any[], round: number) => steps.filter((s) => s.round === round);

async function startRound(trx: Trx, me: Me, r: { id: string; title: string; round: number }, approvers: string[]) {
  for (const [i, a] of approvers.entries())
    await trx('approval_steps').insert({
      request_id: r.id,
      bank_id: me.bankId,
      round: r.round,
      step_no: i + 1,
      approver_id: a,
      status: i === 0 ? 'pending' : 'waiting',
    });
  return approvers[0];
}

async function nameOf(trx: Trx, id: string) {
  return (await trx('users').where('id', id).first('full_name'))?.fullName ?? '';
}

async function tellApprover(trx: Trx, bankId: string, approverId: string, r: { id: string; title: string }, from: string, amount: number | null) {
  await notify(trx, bankId, approverId, {
    event: 'approval.waiting',
    title: `Approval needed: ${r.title}`,
    body: [`From ${from}`, amount !== null ? money(amount) : null].filter(Boolean).join(' · '),
    link: `/approvals/${r.id}`,
  });
}

async function attach(trx: Trx, me: Me, requestId: string, fileIds: string[]) {
  for (const f of [...new Set(fileIds)]) {
    const file = await trx('files').where({ id: f, bank_id: me.bankId, owner_id: me.id }).first('id');
    if (!file) throw new AppError('VALIDATION_ERROR', 'Upload the file again', { fileIds: 'Not found' });
    await trx('approval_files')
      .insert({ request_id: requestId, file_id: f, bank_id: me.bankId, added_by: me.id })
      .onConflict(['request_id', 'file_id'])
      .ignore();
  }
}

export interface RequestInput {
  typeId: string;
  title: string;
  details?: string | null | undefined;
  amount?: number | null | undefined;
  fileIds?: string[] | undefined;
  sourceType?: string | undefined;
  sourceId?: string | undefined;
}

/** Inside a transaction, so other modules (expenses, documents) can send a request together with their own work. */
export async function submitIn(trx: Trx, ctx: Ctx, me: Me, b: RequestInput, req?: Request) {
  const t = await trx('approval_types').where({ id: b.typeId, bank_id: me.bankId, active: true }).first();
  if (!t) throw new AppError('VALIDATION_ERROR', 'Choose what kind of request this is', { typeId: 'Not found' });
  const amount = t.hasAmount ? (b.amount ?? null) : null;
  if (t.hasAmount && amount === null) throw new AppError('VALIDATION_ERROR', 'Enter the amount', { amount: 'Required' });
  const org = await orgIndex(trx, me.bankId!);
  const approvers = approversFor(org, me.id, t.steps ?? [], amount);
  if (!approvers.length) throw new AppError('VALIDATION_ERROR', 'Nobody can approve this yet. Ask the admin to set your manager.', { typeId: 'No approver' });
  const [r] = await trx('approval_requests')
    .insert({
      bank_id: me.bankId,
      type_id: t.id,
      title: b.title,
      details: b.details ?? null,
      amount,
      requested_by: me.id,
      org_unit_id: org.people.get(me.id)?.unitId ?? null,
      source_type: b.sourceType ?? null,
      source_id: b.sourceId ?? null,
    })
    .returning('*');
  await attach(trx, me, r.id, b.fileIds ?? []);
  const first = await startRound(trx, me, r, approvers);
  await tellApprover(trx, me.bankId!, first!, r, org.people.get(me.id)?.name ?? '', amount);
  await audit(trx, ctx, 'create', 'approval_requests', r.id, { after: { type: t.name, steps: approvers.length, amount }, req });
  return { id: r.id as string, approvers };
}

/** Database work for POST /approvals. */
export const submit = (ctx: Ctx, me: Me, b: RequestInput, req?: Request) => withCtx(ctx, (trx) => submitIn(trx, ctx, me, b, req));

function stepOut(s: any, org: OrgIndex) {
  const p = org.people.get(s.approverId);
  return {
    id: s.id,
    stepNo: s.stepNo,
    approverId: s.approverId,
    approverName: p?.name ?? '',
    approverTitle: p ? org.title(p) : '',
    status: s.status as ApprovalStepStatus,
    comment: s.comment,
    decidedAt: s.decidedAt,
  };
}

function summary(r: any, steps: any[], org: OrgIndex, me: Me) {
  const round = currentRound(steps, r.round);
  const now = round.find((s) => s.status === 'pending');
  const by = org.people.get(r.requestedBy);
  return {
    id: r.id,
    typeName: r.typeName,
    title: r.title,
    amount: num(r.amount),
    status: r.status as ApprovalStatus,
    requestedBy: r.requestedBy,
    requesterName: by?.name ?? '',
    requesterTitle: by ? org.title(by) : '',
    createdAt: r.createdAt,
    decidedAt: r.decidedAt,
    steps: { done: round.filter((s) => s.status === 'approved').length, total: round.length },
    waitingFor: now ? (org.people.get(now.approverId)?.name ?? '') : null,
    myTurn: !!now && now.approverId === me.id && r.status === 'pending',
  };
}

/** Database work for GET /approvals. box: todo (waiting for me), mine (I sent), done (I decided), all (admin). */
export const list = (ctx: Ctx, me: Me, q: { box?: 'todo' | 'mine' | 'done' | 'all' | undefined; status?: ApprovalStatus | undefined }) =>
  withCtx(ctx, async (trx) => {
    const box = q.box ?? 'todo';
    if (box === 'all' && me.role !== 'bank_admin') throw forbidden();
    const base = trx('approval_requests as r')
      .join('approval_types as t', 't.id', 'r.type_id')
      .where('r.bank_id', me.bankId)
      .select('r.*', 't.name as type_name')
      .orderBy('r.created_at', 'desc')
      .limit(200);
    if (box === 'todo')
      base.whereExists(
        trx('approval_steps as s').whereRaw('s.request_id = r.id AND s.round = r.round').where({ 's.approver_id': me.id, 's.status': 'pending' }),
      );
    if (box === 'mine') base.where('r.requested_by', me.id);
    if (box === 'done') base.whereExists(trx('approval_steps as s').whereRaw('s.request_id = r.id').where('s.approver_id', me.id).whereNotNull('s.decided_at'));
    if (q.status) base.where('r.status', q.status);
    const rows = await base;
    const org = await orgIndex(trx, me.bankId!);
    const steps = rows.length
      ? await trx('approval_steps')
          .whereIn(
            'request_id',
            rows.map((r: any) => r.id),
          )
          .orderBy(['round', 'step_no'])
      : [];
    return rows.map((r: any) =>
      summary(
        r,
        steps.filter((s: any) => s.requestId === r.id),
        org,
        me,
      ),
    );
  });

/** How many requests are waiting for this person (for Today and the menu). */
export async function waitingFor(trx: Trx, me: Me) {
  const rows = await trx('approval_requests as r')
    .join('approval_steps as s', function () {
      this.on('s.request_id', 'r.id').andOn('s.round', 'r.round');
    })
    .join('users as u', 'u.id', 'r.requested_by')
    .where({ 'r.bank_id': me.bankId, 'r.status': 'pending', 's.approver_id': me.id, 's.status': 'pending' })
    .orderBy('r.created_at')
    .select('r.id', 'r.title', 'r.amount', 'r.created_at', 'u.full_name as requester_name');
  return {
    count: rows.length,
    items: rows.slice(0, 5).map((r: any) => ({ id: r.id, title: r.title, amount: num(r.amount), requesterName: r.requesterName, createdAt: r.createdAt })),
  };
}

/** Database work for GET /approvals/:id. */
export const get = (ctx: Ctx, me: Me, id: string) =>
  withCtx(ctx, async (trx) => {
    const r = await loadRequest(trx, me, id);
    const a = await access(trx, me, r);
    const org = await orgIndex(trx, me.bankId!);
    const files = await trx('approval_files as af')
      .join('files as f', 'f.id', 'af.file_id')
      .where('af.request_id', id)
      .orderBy('af.created_at')
      .select('f.id', 'f.file_name', 'f.mime_type', 'f.size_bytes');
    const rounds = [...new Set(a.steps.map((s: any) => s.round))].sort((x, y) => y - x);
    return {
      ...summary(r, a.steps, org, me),
      details: r.details,
      typeId: r.typeId,
      hasAmount: r.hasAmount,
      round: r.round,
      stepList: currentRound(a.steps, r.round).map((s) => stepOut(s, org)),
      // Earlier rounds (before it was sent back and sent again), newest first.
      history: rounds.filter((n) => n !== r.round).map((n) => ({ round: n, steps: currentRound(a.steps, n).map((s) => stepOut(s, org)) })),
      files: files.map((f: any) => ({ id: f.id, name: f.fileName, mimeType: f.mimeType, size: Number(f.sizeBytes) })),
      // What the module the request came from wants the approver to know (for example the office's budget).
      notes: r.sourceType && r.sourceId ? ((await sources.get(r.sourceType)?.notes?.(trx, r.sourceId)) ?? []) : [],
      source: r.sourceType && r.sourceId ? { type: r.sourceType as string, id: r.sourceId as string } : null,
      can: {
        decide: r.status === 'pending' && currentRound(a.steps, r.round).some((s) => s.status === 'pending' && s.approverId === me.id),
        edit: a.mine && r.status === 'returned',
        cancel: a.mine && (r.status === 'pending' || r.status === 'returned'),
        reassign: a.admin && r.status === 'pending',
        attach: (a.mine || a.approver) && (r.status === 'pending' || r.status === 'returned'),
      },
    };
  });

/** Database work for POST /approvals/:id/decide. */
export const decide = (ctx: Ctx, me: Me, id: string, b: { decision: ApprovalDecision; comment?: string | null | undefined }, req?: Request) =>
  withCtx(ctx, async (trx) => {
    const r = await trx('approval_requests').where({ id, bank_id: me.bankId }).forUpdate().first();
    if (!r) throw notFound('Request');
    const steps = await trx('approval_steps').where({ request_id: id, round: r.round }).orderBy('step_no');
    const step = steps.find((s: any) => s.status === 'pending');
    if (r.status !== 'pending' || !step || step.approverId !== me.id) {
      if (!steps.some((s: any) => s.approverId === me.id) && me.role !== 'bank_admin' && r.requestedBy !== me.id) throw notFound('Request');
      throw new AppError('CONFLICT', 'This request is not waiting for you');
    }
    const comment = b.comment?.trim() || null;
    if (b.decision !== 'approve' && !comment)
      throw new AppError('VALIDATION_ERROR', b.decision === 'reject' ? 'Say why it is rejected' : 'Say what needs to change', { comment: 'Required' });
    const status: ApprovalStepStatus = b.decision === 'approve' ? 'approved' : b.decision === 'reject' ? 'rejected' : 'returned';
    await trx('approval_steps').where('id', step.id).update({ status, comment, decided_at: trx.fn.now() });
    const who = await nameOf(trx, me.id);
    const next = steps.find((s: any) => s.stepNo > step.stepNo && s.status === 'waiting');
    let final: ApprovalStatus = 'pending';
    if (b.decision === 'approve' && next) {
      await trx('approval_steps').where('id', next.id).update({ status: 'pending' });
      await tellApprover(trx, me.bankId!, next.approverId, r, await nameOf(trx, r.requestedBy), num(r.amount));
      await notify(trx, me.bankId!, r.requestedBy, {
        event: 'approval.progress',
        title: `${who} approved: ${r.title}`,
        body: 'Now with the next approver',
        link: `/approvals/${id}`,
      });
    } else {
      final = b.decision === 'approve' ? 'approved' : b.decision === 'reject' ? 'rejected' : 'returned';
      await trx('approval_requests')
        .where('id', id)
        .update({ status: final, updated_at: trx.fn.now(), decided_at: final === 'returned' ? null : trx.fn.now() });
      const title = final === 'approved' ? `Approved: ${r.title}` : final === 'rejected' ? `Rejected by ${who}: ${r.title}` : `Sent back by ${who}: ${r.title}`;
      await notify(trx, me.bankId!, r.requestedBy, { event: `approval.${final}`, title, body: comment ?? undefined, link: `/approvals/${id}` });
    }
    await syncSource(trx, id);
    await audit(trx, ctx, b.decision, 'approval_requests', id, { after: { step: step.stepNo, status: final }, req });
    return { status: final };
  });

/** Database work for POST /approvals/:id/resubmit: after it was sent back, change it and send it again from the first step. */
export const resubmit = (
  ctx: Ctx,
  me: Me,
  id: string,
  b: { title?: string | undefined; details?: string | null | undefined; amount?: number | null | undefined; fileIds?: string[] | undefined },
  req?: Request,
) =>
  withCtx(ctx, async (trx) => {
    const r = await loadRequest(trx, me, id);
    if (r.requestedBy !== me.id) throw notFound('Request');
    if (r.status !== 'returned') throw new AppError('CONFLICT', 'Only a request that was sent back can be sent again');
    const t = await trx('approval_types').where('id', r.typeId).first();
    const amount = t.hasAmount ? (b.amount !== undefined ? b.amount : num(r.amount)) : null;
    if (t.hasAmount && amount === null) throw new AppError('VALIDATION_ERROR', 'Enter the amount', { amount: 'Required' });
    const org = await orgIndex(trx, me.bankId!);
    const approvers = approversFor(org, me.id, t.steps ?? [], amount);
    if (!approvers.length) throw new AppError('VALIDATION_ERROR', 'Nobody can approve this yet. Ask the admin to set your manager.');
    const round = r.round + 1;
    await trx('approval_requests')
      .where('id', id)
      .update({
        title: b.title ?? r.title,
        details: b.details !== undefined ? b.details : r.details,
        amount,
        round,
        status: 'pending',
        updated_at: trx.fn.now(),
        decided_at: null,
      });
    await attach(trx, me, id, b.fileIds ?? []);
    const first = await startRound(trx, me, { id, title: b.title ?? r.title, round }, approvers);
    await tellApprover(trx, me.bankId!, first!, { id, title: b.title ?? r.title }, org.people.get(me.id)?.name ?? '', amount);
    await syncSource(trx, id);
    await audit(trx, ctx, 'resubmit', 'approval_requests', id, { after: { round }, req });
    return { id, round };
  });

/** Database work for POST /approvals/:id/cancel. */
export const cancel = (ctx: Ctx, me: Me, id: string, req?: Request) =>
  withCtx(ctx, async (trx) => {
    const r = await loadRequest(trx, me, id);
    if (r.requestedBy !== me.id) throw notFound('Request');
    if (!['pending', 'returned'].includes(r.status)) throw new AppError('CONFLICT', 'This request is already decided');
    await trx('approval_requests').where('id', id).update({ status: 'cancelled', updated_at: trx.fn.now(), decided_at: trx.fn.now() });
    const pending = await trx('approval_steps').where({ request_id: id, round: r.round, status: 'pending' }).first('approver_id');
    if (pending)
      await notify(trx, me.bankId!, pending.approverId, {
        event: 'approval.cancelled',
        title: `Cancelled: ${r.title}`,
        body: 'No need to approve it',
        link: `/approvals/${id}`,
      });
    await syncSource(trx, id);
    await audit(trx, ctx, 'cancel', 'approval_requests', id, { req });
    return { status: 'cancelled' as const };
  });

/** Database work for POST /approvals/:id/reassign: the admin gives the waiting step to someone else (for example when the approver is on leave). */
export const reassign = (ctx: Ctx, me: Me, id: string, approverId: string, req?: Request) =>
  withCtx(ctx, async (trx) => {
    if (me.role !== 'bank_admin') throw forbidden();
    const r = await loadRequest(trx, me, id);
    if (r.status !== 'pending') throw new AppError('CONFLICT', 'This request is not waiting');
    const u = await trx('users').where({ id: approverId, bank_id: me.bankId, status: 'active' }).first('id');
    if (!u || approverId === r.requestedBy) throw new AppError('VALIDATION_ERROR', 'Choose another active person', { approverId: 'Not allowed' });
    const step = await trx('approval_steps').where({ request_id: id, round: r.round, status: 'pending' }).first();
    await trx('approval_steps').where('id', step.id).update({ approver_id: approverId });
    await tellApprover(trx, me.bankId!, approverId, r, await nameOf(trx, r.requestedBy), num(r.amount));
    await audit(trx, ctx, 'reassign', 'approval_requests', id, { before: { approverId: step.approverId }, after: { approverId }, req });
    return { ok: true };
  });

/** Database work for POST /approvals/:id/files. */
export const addFile = (ctx: Ctx, me: Me, id: string, fileId: string) =>
  withCtx(ctx, async (trx) => {
    const r = await loadRequest(trx, me, id);
    const a = await access(trx, me, r);
    if (!(a.mine || a.approver) || !['pending', 'returned'].includes(r.status)) throw forbidden();
    await attach(trx, me, id, [fileId]);
    return { ok: true };
  });

/** Database work for GET /approvals/:id/files/:fid/link: a five-minute link, for those who can see the request. */
export const fileLink = (ctx: Ctx, me: Me, id: string, fileId: string) =>
  withCtx(ctx, async (trx) => {
    const r = await loadRequest(trx, me, id);
    await access(trx, me, r);
    const f = await trx('approval_files').where({ request_id: id, file_id: fileId }).first('file_id');
    if (!f) throw notFound('File');
    return { path: `/api/v1/public/download/${signDownload({ sub: me.id, bid: me.bankId!, what: 'approval-file', arg: `${id}:${fileId}` })}` };
  });

/** For the download link: the file, after checking again that this person can still see the request. */
export async function fileFor(trx: Trx, me: Me, arg: string) {
  const [id, fileId] = arg.split(':');
  if (!id || !fileId) return null;
  try {
    const r = await loadRequest(trx, me, id);
    await access(trx, me, r);
  } catch {
    return null;
  }
  return trx('approval_files as af')
    .join('files as f', 'f.id', 'af.file_id')
    .where({ 'af.request_id': id, 'af.file_id': fileId })
    .first('f.storage_key', 'f.file_name', 'f.mime_type');
}
