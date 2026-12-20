// Model: complaints and incidents. Customer complaints and internal incidents per office, each with a number,
// a handler (the office head by default), a deadline, a history, escalation to the manager above when overdue,
// and an optional SMS to the customer with the complaint number.
// Seen by the one who reported it, the handler, the heads above the office and the admin; the office's staff see
// the cases of their office unless the case is confidential (staff behaviour, fraud, security).
import {
  DEFAULT_CASE_CATEGORIES,
  DEFAULT_COMPLAINT_SETTINGS,
  DEFAULT_COMPLAINT_SMS,
  fillTemplate,
  normalizePhone,
  type CaseChannel,
  type CaseKind,
  type CaseSeverity,
  type CaseStatus,
  type ComplaintSettings,
} from '@blp/shared';
import ExcelJS from 'exceljs';
import type { Request } from 'express';
import { systemCtx, withCtx, type Ctx, type Trx } from '../../db/knex';
import { removeItem } from '../../lib/listItems';
import { audit } from '../../lib/audit';
import { bankTimezone } from '../../lib/bank';
import { addDays, todayIn } from '../../lib/dates';
import { signDownload } from '../../lib/downloads';
import { AppError, forbidden, notFound } from '../../lib/errors';
import { enqueue } from '../../lib/jobs';
import { type Unit, under, unitsOf, visibleUnits } from '../../lib/orgUnits';
import type { AuthUser } from '../../middleware/auth';
import { notify } from '../notifications/notifications.model';
import { HEADS } from '../people/people.model';

type Me = AuthUser;
const day = (d: any) => (d ? (d instanceof Date ? d.toISOString().slice(0, 10) : String(d).slice(0, 10)) : null);

/* ---------------- settings and categories ---------------- */

export async function settingsOf(trx: Trx, bankId: string): Promise<ComplaintSettings> {
  const r = await trx('complaint_settings').where('bank_id', bankId).first();
  return r
    ? { complaintDays: r.complaintDays, incidentDays: r.incidentDays, escalate: r.escalate, smsAcknowledge: r.smsAcknowledge, smsTemplate: r.smsTemplate }
    : { ...DEFAULT_COMPLAINT_SETTINGS };
}

export async function categoriesOf(trx: Trx, bankId: string) {
  let rows = await trx('case_categories').where('bank_id', bankId).orderBy(['kind', 'sort_order', 'name']);
  if (!rows.length) {
    await trx('case_categories').insert(
      DEFAULT_CASE_CATEGORIES.map((c, i) => ({
        bank_id: bankId,
        kind: c.kind,
        name: c.name,
        description: c.description || null,
        confidential: c.confidential ?? false,
        sort_order: i,
      })),
    );
    rows = await trx('case_categories').where('bank_id', bankId).orderBy(['kind', 'sort_order', 'name']);
  }
  return rows
    .filter((r: any) => !r.archivedAt)
    .map((r: any) => ({
      id: r.id as string,
      kind: r.kind as CaseKind,
      name: r.name as string,
      description: (r.description ?? null) as string | null,
      days: (r.days ?? null) as number | null,
      confidential: r.confidential as boolean,
      active: r.active as boolean,
    }));
}

export const getSetup = (ctx: Ctx, bankId: string) =>
  withCtx(ctx, async (trx) => ({ settings: await settingsOf(trx, bankId), categories: await categoriesOf(trx, bankId), defaultSms: DEFAULT_COMPLAINT_SMS }));

export const saveSettings = (ctx: Ctx, bankId: string, b: ComplaintSettings, req?: Request) =>
  withCtx(ctx, async (trx) => {
    const before = await settingsOf(trx, bankId);
    const tpl = b.smsTemplate?.trim() && b.smsTemplate.trim() !== DEFAULT_COMPLAINT_SMS ? b.smsTemplate.trim() : null;
    const row = {
      complaint_days: b.complaintDays,
      incident_days: b.incidentDays,
      escalate: b.escalate,
      sms_acknowledge: b.smsAcknowledge,
      sms_template: tpl,
      updated_at: trx.fn.now(),
    };
    await trx('complaint_settings')
      .insert({ bank_id: bankId, ...row })
      .onConflict('bank_id')
      .merge(row);
    await audit(trx, ctx, 'update', 'complaint_settings', bankId, { before, after: { ...b, smsTemplate: tpl }, req, bankId });
    return settingsOf(trx, bankId);
  });

export interface CategoryItem {
  id?: string | undefined;
  kind: CaseKind;
  name: string;
  description?: string | null | undefined;
  days?: number | null | undefined;
  confidential: boolean;
  active: boolean;
  remove?: boolean | undefined;
}

/** Add, change, switch off or delete categories (one in use is archived; its cases keep it). */
export const saveCategories = (ctx: Ctx, bankId: string, all: CategoryItem[], req?: Request) =>
  withCtx(ctx, async (trx) => {
    await categoriesOf(trx, bankId);
    for (const c of all.filter((c) => c.id && c.remove)) await removeItem(trx, 'case_categories', bankId, c.id!, [['cases', 'category_id']]);
    const items = all.filter((c) => !c.remove);
    const names = items.map((i) => `${i.kind}:${i.name.trim().toLowerCase()}`);
    if (new Set(names).size !== names.length) throw new AppError('VALIDATION_ERROR', 'Two categories have the same name', { items: 'Duplicate' });
    for (const [i, c] of items.entries()) {
      const row = {
        kind: c.kind,
        name: c.name.trim(),
        description: c.description ?? null,
        days: c.days ?? null,
        confidential: c.confidential,
        active: c.active,
        sort_order: i,
      };
      if (c.id) {
        const n = await trx('case_categories').where({ id: c.id, bank_id: bankId }).whereNull('archived_at').update(row);
        if (!n) throw notFound('Category');
      } else await trx('case_categories').insert({ bank_id: bankId, ...row });
    }
    await audit(trx, ctx, 'update', 'case_categories', bankId, { after: { count: items.length }, req, bankId });
    return categoriesOf(trx, bankId);
  });

/* ---------------- who sees and handles ---------------- */

/** The head of an office, or of the nearest office above it that has one. */
async function headFor(trx: Trx, units: Unit[], unitId: string, skip?: string) {
  let u = units.find((x) => x.id === unitId);
  while (u) {
    const h = await trx('users')
      .where({ org_unit_id: u.id, status: 'active' })
      .whereIn('role_key', HEADS)
      .whereNot('id', skip ?? '00000000-0000-0000-0000-000000000000')
      .first('id');
    if (h) return h.id as string;
    u = units.find((x) => x.id === u!.parentId);
  }
  return null;
}

function sees(me: Me, c: any, units: Unit[]) {
  if (me.role === 'bank_admin' || c.reportedBy === me.id || c.assignedTo === me.id) return true;
  if (visibleUnits(me, units).some((u) => u.id === c.orgUnitId)) return true;
  return !c.confidential && me.unitId === c.orgUnitId;
}
const handles = (me: Me, c: any, units: Unit[]) =>
  me.role === 'bank_admin' || c.assignedTo === me.id || visibleUnits(me, units).some((u) => u.id === c.orgUnitId);

async function event(trx: Trx, bankId: string, caseId: string, userId: string | null, kind: string, body?: string | null, details: object = {}) {
  await trx('case_events').insert({ bank_id: bankId, case_id: caseId, kind, body: body ?? null, details: JSON.stringify(details), user_id: userId });
}

/* ---------------- cases ---------------- */

const base = (trx: Trx) =>
  trx('cases as c')
    .join('case_categories as k', 'k.id', 'c.category_id')
    .join('org_units as o', 'o.id', 'c.org_unit_id')
    .leftJoin('users as a', 'a.id', 'c.assigned_to')
    .select('c.*', 'k.name as category_name', 'o.name as unit_name', 'a.full_name as assignee_name');

const summaryOut = (c: any, today: string) => ({
  id: c.id,
  number: c.number,
  kind: c.kind as CaseKind,
  title: c.title,
  category: c.categoryName,
  office: c.unitName,
  severity: c.severity as CaseSeverity,
  status: c.status as CaseStatus,
  assigneeName: c.assigneeName ?? null,
  dueOn: day(c.dueOn),
  overdue: ['open', 'in_progress'].includes(c.status) && day(c.dueOn)! < today,
  confidential: c.confidential,
  createdAt: c.createdAt,
});

export interface ListQuery {
  box?: 'mine' | 'office' | 'reported' | undefined;
  kind?: CaseKind | undefined;
  status?: 'active' | CaseStatus | undefined;
  unitId?: string | undefined;
  q?: string | undefined;
}

/** Database work for GET /complaints: cases I handle, cases of the offices I see, or cases I reported. */
export const list = (ctx: Ctx, me: Me, q: ListQuery) =>
  withCtx(ctx, async (trx) => {
    const units = await unitsOf(trx, me.bankId!);
    const today = todayIn(await bankTimezone(trx, me.bankId));
    const box = q.box ?? 'mine';
    const x = base(trx)
      .where('c.bank_id', me.bankId)
      .orderBy([{ column: 'c.due_on' }, { column: 'c.created_at', order: 'desc' }])
      .limit(500);
    if (box === 'mine') x.where('c.assigned_to', me.id);
    if (box === 'reported') x.where('c.reported_by', me.id);
    if (box === 'office') {
      const seen = visibleUnits(me, units);
      const root = q.unitId ? seen.find((u) => u.id === q.unitId) : undefined;
      const ids = root ? units.filter((u) => under(u.path, root.path)).map((u) => u.id) : seen.length ? seen.map((u) => u.id) : me.unitId ? [me.unitId] : [];
      x.whereIn('c.org_unit_id', ids);
    }
    if (q.kind) x.where('c.kind', q.kind);
    if (!q.status || q.status === 'active') x.whereIn('c.status', ['open', 'in_progress']);
    else x.where('c.status', q.status);
    if (q.q?.trim()) {
      const t = `%${q.q.trim().toLowerCase()}%`;
      x.where((w) =>
        w.whereRaw('lower(c.title) LIKE ?', [t]).orWhereRaw('lower(c.number) LIKE ?', [t]).orWhereRaw("lower(coalesce(c.customer_name, '')) LIKE ?", [t]),
      );
    }
    const rows = (await x).filter((c: any) => sees(me, c, units));
    return {
      items: rows.map((c: any) => summaryOut(c, today)),
      isHead: me.role === 'bank_admin' || visibleUnits(me, units).length > 0,
      units: visibleUnits(me, units).map((u) => ({ id: u.id, name: u.name, depth: u.path.split('.').length })),
    };
  });

/** For Today: cases I handle that are still open, and how many are overdue. */
export async function attention(trx: Trx, me: Me) {
  const today = todayIn(await bankTimezone(trx, me.bankId));
  const rows = await base(trx)
    .where({ 'c.bank_id': me.bankId, 'c.assigned_to': me.id })
    .whereIn('c.status', ['open', 'in_progress'])
    .orderBy('c.due_on')
    .limit(50);
  if (!rows.length) return null;
  const items = rows.map((c: any) => summaryOut(c, today));
  return { count: items.length, overdue: items.filter((i) => i.overdue).length, items: items.slice(0, 5) };
}

/** Database work for GET /complaints/:id. */
export const get = (ctx: Ctx, me: Me, id: string) =>
  withCtx(ctx, async (trx) => {
    const c = await base(trx).where({ 'c.id': id, 'c.bank_id': me.bankId }).first();
    const units = await unitsOf(trx, me.bankId!);
    if (!c || !sees(me, c, units)) throw notFound('Case');
    const today = todayIn(await bankTimezone(trx, me.bankId));
    const events = await trx('case_events as e')
      .leftJoin('users as u', 'u.id', 'e.user_id')
      .where('e.case_id', id)
      .orderBy('e.at', 'desc')
      .select('e.*', 'u.full_name as by_name');
    const by = await trx('users').where('id', c.reportedBy).first('full_name');
    const handler = handles(me, c, units);
    return {
      ...summaryOut(c, today),
      categoryId: c.categoryId,
      description: c.description,
      orgUnitId: c.orgUnitId,
      assignedTo: c.assignedTo,
      customerName: handler || c.reportedBy === me.id ? c.customerName : null,
      customerPhone: handler || c.reportedBy === me.id ? c.customerPhone : null,
      channel: c.channel as CaseChannel,
      occurredAt: c.occurredAt,
      resolution: c.resolution,
      resolvedAt: c.resolvedAt,
      escalatedAt: c.escalatedAt,
      reportedBy: by?.fullName ?? '',
      history: events.map((e: any) => ({ id: e.id, kind: e.kind, body: e.body, details: e.details, by: e.byName, at: e.at })),
      can: {
        handle: handler && c.status !== 'closed',
        assign: (me.role === 'bank_admin' || visibleUnits(me, units).some((u) => u.id === c.orgUnitId)) && c.status !== 'closed',
        close: handler && c.status === 'resolved',
        reopen: handler && (c.status === 'resolved' || c.status === 'closed'),
        note: true,
      },
    };
  });

export interface CaseInput {
  kind: CaseKind;
  categoryId: string;
  title: string;
  description?: string | null | undefined;
  unitId?: string | undefined;
  customerName?: string | null | undefined;
  customerPhone?: string | null | undefined;
  channel?: CaseChannel | undefined;
  severity?: CaseSeverity | undefined;
  occurredAt?: string | null | undefined;
}

async function nextNumber(trx: Trx, bankId: string, kind: CaseKind, year: string) {
  const prefix = `${kind === 'complaint' ? 'C' : 'I'}-${year}-`;
  const r = await trx.raw(`SELECT max(substring(number from ${prefix.length + 1})::int) AS n FROM cases WHERE bank_id = ? AND number LIKE ?`, [
    bankId,
    `${prefix}%`,
  ]);
  return `${prefix}${String(Number(r.rows[0]?.n ?? 0) + 1).padStart(4, '0')}`;
}

/** Database work for POST /complaints: anyone records a complaint or incident for their office (heads for offices they look after). */
export const create = (ctx: Ctx, me: Me, b: CaseInput, req?: Request) =>
  withCtx(ctx, async (trx) => {
    const units = await unitsOf(trx, me.bankId!);
    const unitId = b.unitId ?? me.unitId;
    if (!unitId) throw new AppError('VALIDATION_ERROR', 'Choose the office', { unitId: 'Required' });
    if (unitId !== me.unitId && me.role !== 'bank_admin' && !visibleUnits(me, units).some((u) => u.id === unitId))
      throw new AppError('VALIDATION_ERROR', 'Choose your office or one you look after', { unitId: 'Not allowed' });
    const cat = await trx('case_categories').where({ id: b.categoryId, bank_id: me.bankId, kind: b.kind, active: true }).whereNull('archived_at').first();
    if (!cat) throw new AppError('VALIDATION_ERROR', 'Choose a category', { categoryId: 'Not found' });
    const s = await settingsOf(trx, me.bankId!);
    const today = todayIn(await bankTimezone(trx, me.bankId));
    const days = cat.days ?? (b.kind === 'complaint' ? s.complaintDays : s.incidentDays);
    const phone = b.customerPhone ? normalizePhone(b.customerPhone) : null;
    if (b.customerPhone && !phone) throw new AppError('VALIDATION_ERROR', 'Check the phone number', { customerPhone: 'Not a phone number' });
    const assignee = await headFor(trx, units, unitId);
    let number = await nextNumber(trx, me.bankId!, b.kind, today.slice(0, 4));
    let row: any;
    for (let attempt = 0; ; attempt++) {
      try {
        [row] = await trx('cases')
          .insert({
            bank_id: me.bankId,
            kind: b.kind,
            number,
            category_id: cat.id,
            title: b.title,
            description: b.description ?? null,
            org_unit_id: unitId,
            customer_name: b.kind === 'complaint' ? (b.customerName ?? null) : null,
            customer_phone: b.kind === 'complaint' ? phone : null,
            channel: b.channel ?? 'in_person',
            severity: b.severity ?? (b.kind === 'incident' ? 'high' : 'medium'),
            confidential: cat.confidential,
            assigned_to: assignee,
            occurred_at: b.occurredAt ?? null,
            due_on: addDays(today, days),
            reported_by: me.id,
          })
          .returning('*');
        break;
      } catch (e: any) {
        if (e?.code !== '23505' || attempt > 3) throw e;
        number = await nextNumber(trx, me.bankId!, b.kind, today.slice(0, 4));
      }
    }
    await event(trx, me.bankId!, row.id, me.id, 'created');
    if (assignee && assignee !== me.id)
      await notify(trx, me.bankId!, assignee, {
        event: `case.${b.kind}`,
        title: `${b.kind === 'complaint' ? 'Complaint' : 'Incident'} ${number}: ${b.title}`,
        body: `${cat.name} · due ${addDays(today, days)}`,
        link: `/complaints/${row.id}`,
      });
    // The customer gets the complaint number by SMS, when the organisation wants that.
    if (b.kind === 'complaint' && phone && s.smsAcknowledge) {
      const bank = await trx('banks').where('id', me.bankId).first('name', 'short_name');
      const text = fillTemplate(s.smsTemplate ?? DEFAULT_COMPLAINT_SMS, {
        org: bank?.shortName || bank?.name || '',
        number,
        days: String(days),
        name: b.customerName ?? '',
      });
      await enqueue(trx, 'visitor.sms', { bankId: me.bankId, to: phone, text, visitId: null }, { bankId: me.bankId, maxAttempts: 3 });
      await event(trx, me.bankId!, row.id, null, 'sms', null, { to: phone.slice(0, -4) + '••••' });
    }
    await audit(trx, ctx, 'create', 'cases', row.id, { after: { number, kind: b.kind, category: cat.name }, req });
    return { id: row.id as string, number, dueOn: addDays(today, days), assignedTo: assignee };
  });

export type CaseAction =
  | { action: 'status'; status: 'in_progress' }
  | { action: 'resolve'; resolution: string }
  | { action: 'close' }
  | { action: 'reopen'; note: string }
  | { action: 'assign'; userId: string }
  | { action: 'severity'; severity: CaseSeverity }
  | { action: 'note'; note: string };

/** Database work for POST /complaints/:id/actions. */
export const act = (ctx: Ctx, me: Me, id: string, b: CaseAction, req?: Request) =>
  withCtx(ctx, async (trx) => {
    const c = await trx('cases').where({ id, bank_id: me.bankId }).forUpdate().first();
    const units = await unitsOf(trx, me.bankId!);
    if (!c || !sees(me, c, units)) throw notFound('Case');
    if (b.action !== 'note' && !handles(me, c, units)) throw forbidden();
    const upd = (p: Record<string, unknown>) =>
      trx('cases')
        .where('id', id)
        .update({ ...p, updated_at: trx.fn.now() });
    const tellReporter = async (title: string, body?: string) => {
      if (c.reportedBy !== me.id) await notify(trx, me.bankId!, c.reportedBy, { event: 'case.update', title, body, link: `/complaints/${id}` });
    };
    if (b.action === 'status') {
      if (c.status !== 'open') throw new AppError('CONFLICT', 'Only an open case can be started');
      await upd({ status: 'in_progress' });
      await event(trx, me.bankId!, id, me.id, 'status', null, { to: 'in_progress' });
    } else if (b.action === 'resolve') {
      if (!['open', 'in_progress'].includes(c.status)) throw new AppError('CONFLICT', 'This case is already resolved');
      await upd({ status: 'resolved', resolution: b.resolution, resolved_at: trx.fn.now() });
      await event(trx, me.bankId!, id, me.id, 'resolved', b.resolution);
      await tellReporter(`Resolved: ${c.number}`, b.resolution.slice(0, 140));
    } else if (b.action === 'close') {
      if (c.status !== 'resolved') throw new AppError('CONFLICT', 'Resolve the case first');
      await upd({ status: 'closed' });
      await event(trx, me.bankId!, id, me.id, 'closed');
    } else if (b.action === 'reopen') {
      if (!['resolved', 'closed'].includes(c.status)) throw new AppError('CONFLICT', 'This case is still open');
      await upd({ status: 'in_progress', resolved_at: null });
      await event(trx, me.bankId!, id, me.id, 'reopened', b.note);
    } else if (b.action === 'assign') {
      if (me.role !== 'bank_admin' && !visibleUnits(me, units).some((u) => u.id === c.orgUnitId)) throw forbidden();
      const u = await trx('users').where({ id: b.userId, bank_id: me.bankId, status: 'active' }).first('id', 'full_name');
      if (!u) throw new AppError('VALIDATION_ERROR', 'Choose an active person', { userId: 'Not found' });
      await upd({ assigned_to: u.id });
      await event(trx, me.bankId!, id, me.id, 'assigned', null, { to: u.fullName });
      if (u.id !== me.id)
        await notify(trx, me.bankId!, u.id, {
          event: 'case.assigned',
          title: `Given to you: ${c.number} ${c.title}`,
          body: `Due ${day(c.dueOn)}`,
          link: `/complaints/${id}`,
        });
    } else if (b.action === 'severity') {
      await upd({ severity: b.severity });
      await event(trx, me.bankId!, id, me.id, 'severity', null, { from: c.severity, to: b.severity });
    } else {
      await event(trx, me.bankId!, id, me.id, 'note', b.note);
      if (c.assignedTo && c.assignedTo !== me.id)
        await notify(trx, me.bankId!, c.assignedTo, {
          event: 'case.note',
          title: `Note on ${c.number}`,
          body: b.note.slice(0, 140),
          link: `/complaints/${id}`,
        });
    }
    await audit(trx, ctx, b.action, 'cases', id, { after: { action: b.action }, req });
    return { ok: true };
  });

/** People a head can give a case to: the people of the offices they look after. */
export const people = (ctx: Ctx, me: Me) =>
  withCtx(ctx, async (trx) => {
    const units = await unitsOf(trx, me.bankId!);
    const ids = visibleUnits(me, units).map((u) => u.id);
    if (!ids.length) return [];
    const rows = await trx('users as u')
      .leftJoin('org_units as o', 'o.id', 'u.org_unit_id')
      .where({ 'u.bank_id': me.bankId, 'u.status': 'active' })
      .whereIn('u.org_unit_id', ids)
      .orderBy('u.full_name')
      .limit(500)
      .select('u.id', 'u.full_name', 'o.name as unit_name');
    return rows.map((u: any) => ({ id: u.id, name: u.fullName, office: u.unitName }));
  });

/** Database work for GET /complaints/report: counts for the offices a head looks after, over a period. */
export const report = (ctx: Ctx, me: Me, q: { from?: string | undefined; to?: string | undefined; unitId?: string | undefined }) =>
  withCtx(ctx, (trx) => reportIn(trx, me, q));

async function reportIn(trx: Trx, me: Me, q: { from?: string | undefined; to?: string | undefined; unitId?: string | undefined }) {
  const units = await unitsOf(trx, me.bankId!);
  const seen = visibleUnits(me, units);
  if (!seen.length) throw forbidden();
  const root = q.unitId ? seen.find((u) => u.id === q.unitId) : (seen.find((u) => u.id === me.unitId) ?? seen[0]);
  if (!root) throw notFound('Office');
  const today = todayIn(await bankTimezone(trx, me.bankId));
  const from = q.from ?? addDays(today, -89);
  const to = q.to ?? today;
  const ids = units.filter((u) => under(u.path, root.path)).map((u) => u.id);
  const rows = await base(trx).where('c.bank_id', me.bankId).whereIn('c.org_unit_id', ids).whereRaw('c.created_at::date BETWEEN ? AND ?', [from, to]);
  const cnt = (f: (c: any) => boolean) => rows.filter(f).length;
  const closed = rows.filter((c: any) => c.resolvedAt);
  const avgDays = closed.length
    ? Math.round(
        (closed.reduce((a: number, c: any) => a + (new Date(c.resolvedAt).getTime() - new Date(c.createdAt).getTime()), 0) / closed.length / 86400000) * 10,
      ) / 10
    : null;
  const onTime = closed.length ? Math.round((closed.filter((c: any) => day(c.resolvedAt)! <= day(c.dueOn)!).length / closed.length) * 100) : null;
  const group = (key: (c: any) => string) => {
    const m = new Map<string, { name: string; total: number; open: number; overdue: number }>();
    for (const c of rows) {
      const k = key(c);
      const g = m.get(k) ?? { name: k, total: 0, open: 0, overdue: 0 };
      g.total++;
      if (['open', 'in_progress'].includes(c.status)) g.open++;
      if (summaryOut(c, today).overdue) g.overdue++;
      m.set(k, g);
    }
    return [...m.values()].sort((a, b) => b.total - a.total);
  };
  // Per office directly under the chosen one (its cases and those below it).
  const children = units.filter((u) => u.parentId === root.id);
  const byOffice = children
    .map((ch) => {
      const sub = units.filter((u) => under(u.path, ch.path)).map((u) => u.id);
      const mine = rows.filter((c: any) => sub.includes(c.orgUnitId));
      return {
        name: ch.name,
        total: mine.length,
        open: mine.filter((c: any) => ['open', 'in_progress'].includes(c.status)).length,
        overdue: mine.filter((c: any) => summaryOut(c, today).overdue).length,
      };
    })
    .filter((x) => x.total)
    .sort((a, b) => b.total - a.total);
  return {
    unit: { id: root.id, name: root.name },
    units: seen.map((u) => ({ id: u.id, name: u.name, depth: u.path.split('.').length })),
    from,
    to,
    totals: {
      complaints: cnt((c) => c.kind === 'complaint'),
      incidents: cnt((c) => c.kind === 'incident'),
      open: cnt((c) => ['open', 'in_progress'].includes(c.status)),
      overdue: cnt((c) => summaryOut(c, today).overdue),
      resolved: closed.length,
      avgDays,
      onTime,
    },
    byCategory: group((c) => c.categoryName),
    byOffice,
  };
}

export const reportXlsx = (ctx: Ctx, me: Me, arg: string) =>
  withCtx(ctx, async (trx) => {
    const [unitId, from, to] = arg.split(':');
    const r = await reportIn(trx, me, { unitId: unitId || undefined, from: from || undefined, to: to || undefined });
    const all = await unitsOf(trx, me.bankId!);
    const rootPath = all.find((x) => x.id === r.unit.id)!.path;
    const ids = all.filter((u) => under(u.path, rootPath)).map((u) => u.id);
    const rows = await base(trx)
      .where('c.bank_id', me.bankId)
      .whereIn('c.org_unit_id', ids)
      .whereRaw('c.created_at::date BETWEEN ? AND ?', [r.from, r.to])
      .orderBy('c.created_at');
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Cases');
    ws.columns = [
      { header: 'Number', key: 'number', width: 14 },
      { header: 'Kind', key: 'kind', width: 10 },
      { header: 'Category', key: 'categoryName', width: 28 },
      { header: 'Title', key: 'title', width: 36 },
      { header: 'Office', key: 'unitName', width: 22 },
      { header: 'Severity', key: 'severity', width: 10 },
      { header: 'Status', key: 'status', width: 12 },
      { header: 'Handler', key: 'assigneeName', width: 22 },
      { header: 'Received', key: 'created', width: 12 },
      { header: 'Due', key: 'due', width: 12 },
      { header: 'Resolved', key: 'resolved', width: 12 },
    ];
    ws.getRow(1).font = { bold: true };
    // Confidential cases are listed without their title.
    for (const c of rows)
      ws.addRow({
        ...c,
        title: c.confidential ? '(confidential)' : c.title,
        created: day(c.createdAt),
        due: day(c.dueOn),
        resolved: day(c.resolvedAt),
        status: String(c.status).replace('_', ' '),
      });
    ws.views = [{ state: 'frozen', ySplit: 1 }];
    return Buffer.from(await wb.xlsx.writeBuffer());
  });

export const exportLink = (me: Me, unitId: string, from: string, to: string) => ({
  path: `/api/v1/public/download/${signDownload({ sub: me.id, bid: me.bankId!, what: 'cases', arg: `${unitId}:${from}:${to}` })}`,
});

/* ---------------- escalation ---------------- */

/** Overdue cases: tell the manager above the office head, once per case. Run by the worker. */
export async function escalateOverdue() {
  await withCtx(systemCtx, async (trx) => {
    const rows = await trx('cases').whereIn('status', ['open', 'in_progress']).whereNull('escalated_at').select('*');
    const byBank = new Map<string, any[]>();
    for (const c of rows) byBank.set(c.bankId, [...(byBank.get(c.bankId) ?? []), c]);
    for (const [bankId, cases] of byBank) {
      const s = await settingsOf(trx, bankId);
      if (!s.escalate) continue;
      const today = todayIn(await bankTimezone(trx, bankId));
      const units = await unitsOf(trx, bankId);
      for (const c of cases.filter((x) => day(x.dueOn)! < today)) {
        const office = units.find((u) => u.id === c.orgUnitId);
        const head = await headFor(trx, units, c.orgUnitId);
        const above = office?.parentId ? await headFor(trx, units, office.parentId, head ?? undefined) : null;
        const to = above ?? (await trx('users').where({ bank_id: bankId, role_key: 'bank_admin', status: 'active' }).first('id'))?.id;
        await trx('cases').where('id', c.id).update({ escalated_at: trx.fn.now() });
        await event(trx, bankId, c.id, null, 'escalated', null, { overdueSince: day(c.dueOn) });
        if (to)
          await notify(trx, bankId, to, {
            event: 'case.escalated',
            title: `Overdue: ${c.number} ${c.confidential ? '' : c.title}`.trim(),
            body: `${office?.name ?? ''} · due ${day(c.dueOn)}`,
            link: `/complaints/${c.id}`,
          });
      }
    }
  });
}
