// Model: the asset register. Equipment of each office: who holds it, its condition, service dates and history.
// A fault with a cost goes through Approvals (Repair request) when the organisation wants that.
// The admin and heads (for their offices) see and manage the register; everyone sees what they hold and their office's items.
import { DEFAULT_ASSET_CATEGORIES, DEFAULT_ASSET_SETTINGS, type AssetCondition, type AssetEventKind, type AssetSettings, type AssetStatus } from '@blp/shared';
import ExcelJS from 'exceljs';
import type { Request } from 'express';
import { withCtx, type Ctx, type Trx } from '../../db/knex';
import { removeItem } from '../../lib/listItems';
import { audit } from '../../lib/audit';
import { bankTimezone } from '../../lib/bank';
import { addDays, todayIn } from '../../lib/dates';
import { signDownload } from '../../lib/downloads';
import { AppError, forbidden, notFound } from '../../lib/errors';
import { type Unit, under, unitsOf, visibleUnits } from '../../lib/orgUnits';
import type { AuthUser } from '../../middleware/auth';
import { registerApprovalSource, submitIn, typesOf } from '../approvals/approvals.model';
import { notify } from '../notifications/notifications.model';
import { HEADS } from '../people/people.model';

type Me = AuthUser;
const num = (v: any) => (v === null || v === undefined ? null : Number(v));
const day = (d: any) => (d ? (d instanceof Date ? d.toISOString().slice(0, 10) : String(d).slice(0, 10)) : null);
const birr = (n: number) => `${n.toLocaleString('en-US', { maximumFractionDigits: 2 })} ETB`;
const addMonths = (d: string, m: number) => {
  const [y, mo, da] = d.split('-').map(Number) as [number, number, number];
  const t = new Date(Date.UTC(y, mo - 1 + m, Math.min(da, 28)));
  return t.toISOString().slice(0, 10);
};

/* ---------------- settings and categories ---------------- */

export async function settingsOf(trx: Trx, bankId: string): Promise<AssetSettings> {
  const r = await trx('asset_settings').where('bank_id', bankId).first();
  return r ? { manageBy: r.manageBy, repairApproval: r.repairApproval } : { ...DEFAULT_ASSET_SETTINGS };
}

export async function categoriesOf(trx: Trx, bankId: string, withArchived = false) {
  let rows = await trx('asset_categories').where('bank_id', bankId).orderBy(['sort_order', 'name']);
  if (!rows.length) {
    await trx('asset_categories').insert(
      DEFAULT_ASSET_CATEGORIES.map((c, i) => ({ bank_id: bankId, name: c.name, service_months: c.serviceMonths, sort_order: i })),
    );
    rows = await trx('asset_categories').where('bank_id', bankId).orderBy(['sort_order', 'name']);
  }
  return rows
    .filter((c: any) => withArchived || !c.archivedAt)
    .map((c: any) => ({
      id: c.id as string,
      name: c.name as string,
      description: (c.description ?? null) as string | null,
      serviceMonths: c.serviceMonths as number | null,
      active: c.active as boolean,
    }));
}

export const getSetup = (ctx: Ctx, bankId: string) =>
  withCtx(ctx, async (trx) => ({ settings: await settingsOf(trx, bankId), categories: await categoriesOf(trx, bankId) }));

export const saveSettings = (ctx: Ctx, bankId: string, b: AssetSettings, req?: Request) =>
  withCtx(ctx, async (trx) => {
    const before = await settingsOf(trx, bankId);
    const row = { manage_by: b.manageBy, repair_approval: b.repairApproval, updated_at: trx.fn.now() };
    await trx('asset_settings')
      .insert({ bank_id: bankId, ...row })
      .onConflict('bank_id')
      .merge(row);
    await audit(trx, ctx, 'update', 'asset_settings', bankId, { before, after: b, req, bankId });
    return settingsOf(trx, bankId);
  });

export const saveCategories = (
  ctx: Ctx,
  bankId: string,
  all: {
    id?: string | undefined;
    name: string;
    description?: string | null | undefined;
    serviceMonths: number | null;
    active: boolean;
    remove?: boolean | undefined;
  }[],
  req?: Request,
) =>
  withCtx(ctx, async (trx) => {
    await categoriesOf(trx, bankId);
    // Removed ones: deleted, or archived when assets use them.
    for (const c of all.filter((c) => c.id && c.remove)) await removeItem(trx, 'asset_categories', bankId, c.id!, [['assets', 'category_id']]);
    const items = all.filter((c) => !c.remove);
    const names = items.map((i) => i.name.trim().toLowerCase());
    if (new Set(names).size !== names.length) throw new AppError('VALIDATION_ERROR', 'Two categories have the same name', { items: 'Duplicate' });
    for (const [i, c] of items.entries()) {
      const row = { name: c.name.trim(), description: c.description ?? null, service_months: c.serviceMonths, active: c.active, sort_order: i };
      if (c.id) {
        const n = await trx('asset_categories').where({ id: c.id, bank_id: bankId }).whereNull('archived_at').update(row);
        if (!n) throw notFound('Category');
      } else await trx('asset_categories').insert({ bank_id: bankId, ...row });
    }
    await audit(trx, ctx, 'update', 'asset_categories', bankId, { after: { count: items.length }, req, bankId });
    return categoriesOf(trx, bankId);
  });

/* ---------------- who sees and manages what ---------------- */

/** Offices whose register this person sees: the admin all, heads theirs, everyone else their own office. */
function seenUnits(me: Me, units: Unit[]) {
  const v = visibleUnits(me, units);
  if (v.length) return v;
  return units.filter((u) => u.id === me.unitId);
}

function canManage(me: Me, s: AssetSettings, units: Unit[], unitId: string) {
  if (me.role === 'bank_admin') return true;
  return s.manageBy === 'admin_and_heads' && visibleUnits(me, units).some((u) => u.id === unitId);
}

async function loadAsset(trx: Trx, me: Me, id: string) {
  const a = await trx('assets').where({ id, bank_id: me.bankId }).first();
  if (!a) throw notFound('Asset');
  const units = await unitsOf(trx, me.bankId!);
  const sees = a.holderId === me.id || seenUnits(me, units).some((u) => u.id === a.orgUnitId);
  if (!sees) throw notFound('Asset');
  const s = await settingsOf(trx, me.bankId!);
  return { a, units, s, manage: canManage(me, s, units, a.orgUnitId) };
}

async function event(
  trx: Trx,
  me: Me,
  assetId: string,
  kind: AssetEventKind,
  e: { body?: string | null; cost?: number | null; details?: object; approvalId?: string | null } = {},
) {
  const [r] = await trx('asset_events')
    .insert({
      bank_id: me.bankId,
      asset_id: assetId,
      kind,
      body: e.body ?? null,
      cost: e.cost ?? null,
      details: JSON.stringify(e.details ?? {}),
      approval_id: e.approvalId ?? null,
      user_id: me.id,
    })
    .returning('id');
  return r.id as string;
}

/** The head of an office (to tell about faults), if there is one other than me. */
async function headOf(trx: Trx, unitId: string, notMe?: string) {
  const h = await trx('users').where({ org_unit_id: unitId, status: 'active' }).whereIn('role_key', HEADS).first('id');
  return h && h.id !== notMe ? (h.id as string) : null;
}

/* ---------------- the register ---------------- */

const listBase = (trx: Trx) =>
  trx('assets as a')
    .join('asset_categories as c', 'c.id', 'a.category_id')
    .join('org_units as o', 'o.id', 'a.org_unit_id')
    .leftJoin('users as h', 'h.id', 'a.holder_id')
    .select('a.*', 'c.name as category_name', 'o.name as unit_name', 'h.full_name as holder_name');

const summaryOut = (a: any, today: string) => ({
  id: a.id,
  tag: a.tag,
  name: a.name,
  category: a.categoryName,
  office: a.unitName,
  holderName: a.holderName ?? null,
  status: a.status as AssetStatus,
  condition: a.condition as AssetCondition,
  nextServiceOn: day(a.nextServiceOn),
  serviceDue: !!a.nextServiceOn && day(a.nextServiceOn)! <= addDays(today, 30) && !['disposed', 'lost'].includes(a.status),
});

export interface ListQuery {
  box?: 'office' | 'mine' | undefined;
  unitId?: string | undefined;
  categoryId?: string | undefined;
  status?: AssetStatus | undefined;
  q?: string | undefined;
  due?: boolean | undefined;
}

/** Database work for GET /assets: the register of an office and those under it, or what I hold. */
export const list = (ctx: Ctx, me: Me, q: ListQuery) =>
  withCtx(ctx, async (trx) => {
    const today = todayIn(await bankTimezone(trx, me.bankId));
    const units = await unitsOf(trx, me.bankId!);
    const seen = seenUnits(me, units);
    const s = await settingsOf(trx, me.bankId!);
    const base = listBase(trx).where('a.bank_id', me.bankId).orderBy(['o.name', 'c.name', 'a.name']).limit(500);
    let unit: Unit | undefined;
    if (q.box === 'mine') base.where('a.holder_id', me.id);
    else {
      if (!seen.length) return { items: [], counts: null, units: [], canAdd: false, unit: null };
      unit = q.unitId ? seen.find((u) => u.id === q.unitId) : (seen.find((u) => u.id === me.unitId) ?? seen[0]);
      if (!unit) throw notFound('Office');
      const root = unit;
      base.whereIn(
        'a.org_unit_id',
        units.filter((u) => under(u.path, root.path)).map((u) => u.id),
      );
    }
    if (!q.status) base.whereNotIn('a.status', ['disposed', 'lost']);
    else base.where('a.status', q.status);
    if (q.categoryId) base.where('a.category_id', q.categoryId);
    if (q.q?.trim()) {
      const t = `%${q.q.trim().toLowerCase()}%`;
      base.where((w) => w.whereRaw('lower(a.name) LIKE ?', [t]).orWhereRaw('lower(a.tag) LIKE ?', [t]).orWhereRaw('lower(a.serial_no) LIKE ?', [t]));
    }
    if (q.due) base.whereNotNull('a.next_service_on').where('a.next_service_on', '<=', addDays(today, 30));
    const items = (await base).map((a: any) => summaryOut(a, today));
    return {
      items,
      counts: {
        total: items.length,
        inUse: items.filter((i) => i.status === 'in_use').length,
        underRepair: items.filter((i) => i.status === 'under_repair').length,
        notWorking: items.filter((i) => i.condition === 'broken').length,
        serviceDue: items.filter((i) => i.serviceDue).length,
      },
      units: seen.map((u) => ({ id: u.id, name: u.name, depth: u.path.split('.').length })),
      unit: unit ? { id: unit.id, name: unit.name } : null,
      canAdd: !!unit && canManage(me, s, units, unit.id),
    };
  });

/** Database work for GET /assets/:id. */
export const get = (ctx: Ctx, me: Me, id: string) =>
  withCtx(ctx, async (trx) => {
    const { a, manage } = await loadAsset(trx, me, id);
    const today = todayIn(await bankTimezone(trx, me.bankId));
    const row = await listBase(trx).where('a.id', id).first();
    const events = await trx('asset_events as e')
      .leftJoin('users as u', 'u.id', 'e.user_id')
      .leftJoin('approval_requests as r', 'r.id', 'e.approval_id')
      .where('e.asset_id', id)
      .orderBy('e.at', 'desc')
      .limit(100)
      .select('e.*', 'u.full_name as by_name', 'r.status as approval_status');
    const openFault = await trx('asset_events')
      .where({ asset_id: id })
      .whereIn('kind', ['fault', 'repair_approved', 'repaired'])
      .orderBy('at', 'desc')
      .first('kind');
    return {
      ...summaryOut(row, today),
      categoryId: a.categoryId,
      orgUnitId: a.orgUnitId,
      holderId: a.holderId,
      serialNo: a.serialNo,
      model: a.model,
      purchaseDate: day(a.purchaseDate),
      purchaseCost: num(a.purchaseCost),
      warrantyUntil: day(a.warrantyUntil),
      underWarranty: !!a.warrantyUntil && day(a.warrantyUntil)! >= today,
      notes: a.notes,
      history: events.map((e: any) => ({
        id: e.id,
        kind: e.kind as AssetEventKind,
        body: e.body,
        cost: num(e.cost),
        details: e.details,
        by: e.byName,
        at: e.at,
        approvalId: e.approvalId,
        approvalStatus: e.approvalStatus ?? null,
      })),
      can: {
        manage: manage && !['disposed'].includes(a.status),
        report: !['disposed', 'lost'].includes(a.status),
        repaired: manage && (a.status === 'under_repair' || (openFault && openFault.kind !== 'repaired')),
      },
    };
  });

export interface AssetInput {
  name: string;
  categoryId: string;
  tag?: string | null | undefined;
  unitId?: string | undefined;
  holderId?: string | null | undefined;
  status?: AssetStatus | undefined;
  condition?: AssetCondition | undefined;
  serialNo?: string | null | undefined;
  model?: string | null | undefined;
  purchaseDate?: string | null | undefined;
  purchaseCost?: number | null | undefined;
  warrantyUntil?: string | null | undefined;
  nextServiceOn?: string | null | undefined;
  notes?: string | null | undefined;
}

async function checkHolder(trx: Trx, bankId: string, holderId: string | null | undefined) {
  if (!holderId) return;
  const u = await trx('users').where({ id: holderId, bank_id: bankId, status: 'active' }).first('id');
  if (!u) throw new AppError('VALIDATION_ERROR', 'Choose an active person', { holderId: 'Not found' });
}

async function nextTag(trx: Trx, bankId: string) {
  const r = await trx.raw(`SELECT max(substring(tag from 3)::int) AS n FROM assets WHERE bank_id = ? AND tag ~ '^A-[0-9]+$'`, [bankId]);
  return `A-${String(Number(r.rows[0]?.n ?? 0) + 1).padStart(5, '0')}`;
}

/** Database work for POST /assets. */
export const create = (ctx: Ctx, me: Me, b: AssetInput, req?: Request) =>
  withCtx(ctx, async (trx) => {
    const units = await unitsOf(trx, me.bankId!);
    const s = await settingsOf(trx, me.bankId!);
    const unitId = b.unitId ?? me.unitId;
    if (!unitId || !units.some((u) => u.id === unitId)) throw new AppError('VALIDATION_ERROR', 'Choose the office', { unitId: 'Required' });
    if (!canManage(me, s, units, unitId)) throw forbidden();
    const cat = await trx('asset_categories').where({ id: b.categoryId, bank_id: me.bankId, active: true }).first('name', 'service_months');
    if (!cat) throw new AppError('VALIDATION_ERROR', 'Choose a category', { categoryId: 'Not found' });
    await checkHolder(trx, me.bankId!, b.holderId);
    const tag = b.tag?.trim() || (await nextTag(trx, me.bankId!));
    const same = await trx('assets').where('bank_id', me.bankId).whereRaw('lower(tag) = lower(?)', [tag]).first('id');
    if (same) throw new AppError('CONFLICT', 'Another asset has this number', { tag: 'Already used' });
    const today = todayIn(await bankTimezone(trx, me.bankId));
    const next = b.nextServiceOn ?? (cat.serviceMonths ? addMonths(b.purchaseDate ?? today, cat.serviceMonths) : null);
    const [a] = await trx('assets')
      .insert({
        bank_id: me.bankId,
        tag,
        name: b.name,
        category_id: b.categoryId,
        org_unit_id: unitId,
        holder_id: b.holderId ?? null,
        status: b.status ?? 'in_use',
        condition: b.condition ?? 'good',
        serial_no: b.serialNo ?? null,
        model: b.model ?? null,
        purchase_date: b.purchaseDate ?? null,
        purchase_cost: b.purchaseCost ?? null,
        warranty_until: b.warrantyUntil ?? null,
        next_service_on: next,
        notes: b.notes ?? null,
        created_by: me.id,
      })
      .returning('*');
    await event(trx, me, a.id, 'created');
    await audit(trx, ctx, 'create', 'assets', a.id, { after: { tag, name: b.name, category: cat.name }, req });
    return { id: a.id as string, tag };
  });

/** Database work for PATCH /assets/:id: the details (not the office, holder or status: those have their own actions and history). */
export const update = (ctx: Ctx, me: Me, id: string, b: Partial<AssetInput>, req?: Request) =>
  withCtx(ctx, async (trx) => {
    const { a, manage } = await loadAsset(trx, me, id);
    if (!manage) throw forbidden();
    const patch: Record<string, unknown> = {};
    if (b.tag !== undefined && b.tag?.trim() && b.tag.trim().toLowerCase() !== a.tag.toLowerCase()) {
      const same = await trx('assets').where('bank_id', me.bankId).whereRaw('lower(tag) = lower(?)', [b.tag.trim()]).first('id');
      if (same) throw new AppError('CONFLICT', 'Another asset has this number', { tag: 'Already used' });
      patch.tag = b.tag.trim();
    }
    if (b.categoryId !== undefined) {
      const cat = await trx('asset_categories').where({ id: b.categoryId, bank_id: me.bankId }).first('id');
      if (!cat) throw new AppError('VALIDATION_ERROR', 'Choose a category', { categoryId: 'Not found' });
      patch.category_id = b.categoryId;
    }
    const map: [keyof AssetInput, string][] = [
      ['name', 'name'],
      ['serialNo', 'serial_no'],
      ['model', 'model'],
      ['purchaseDate', 'purchase_date'],
      ['purchaseCost', 'purchase_cost'],
      ['warrantyUntil', 'warranty_until'],
      ['nextServiceOn', 'next_service_on'],
      ['notes', 'notes'],
    ];
    for (const [k, col] of map) if (b[k] !== undefined) patch[col] = b[k];
    if (!Object.keys(patch).length) return { ok: true };
    await trx('assets')
      .where('id', id)
      .update({ ...patch, updated_at: trx.fn.now() });
    await event(trx, me, id, 'edited', { details: { fields: Object.keys(patch) } });
    await audit(trx, ctx, 'update', 'assets', id, { after: { fields: Object.keys(patch) }, req });
    return { ok: true };
  });

export type AssetAction =
  | { action: 'move'; unitId: string; note?: string | null | undefined }
  | { action: 'assign'; holderId: string | null; note?: string | null | undefined }
  | { action: 'condition'; condition: AssetCondition; note?: string | null | undefined }
  | { action: 'status'; status: AssetStatus; note?: string | null | undefined }
  | { action: 'service'; on?: string | undefined; cost?: number | null | undefined; note?: string | null | undefined }
  | { action: 'repaired'; cost?: number | null | undefined; note?: string | null | undefined }
  | { action: 'note'; note: string };

/** Database work for POST /assets/:id/actions: move, give to a person, condition, status, service, repaired, note. */
export const act = (ctx: Ctx, me: Me, id: string, b: AssetAction, req?: Request) =>
  withCtx(ctx, async (trx) => {
    const { a, units, s, manage } = await loadAsset(trx, me, id);
    if (b.action !== 'note' && !manage) throw forbidden();
    if (a.status === 'disposed' && b.action !== 'note') throw new AppError('CONFLICT', 'This asset is disposed');
    const note = ('note' in b ? b.note?.trim() : null) || null;
    const today = todayIn(await bankTimezone(trx, me.bankId));
    const upd = (p: Record<string, unknown>) =>
      trx('assets')
        .where('id', id)
        .update({ ...p, updated_at: trx.fn.now() });
    if (b.action === 'move') {
      const to = units.find((u) => u.id === b.unitId);
      if (!to) throw new AppError('VALIDATION_ERROR', 'Choose the office', { unitId: 'Not found' });
      if (!canManage(me, s, units, to.id))
        throw new AppError('VALIDATION_ERROR', 'You can only move it to an office you look after', { unitId: 'Not allowed' });
      const from = units.find((u) => u.id === a.orgUnitId);
      await upd({ org_unit_id: to.id, holder_id: null });
      await event(trx, me, id, 'moved', { body: note, details: { from: from?.name, to: to.name } });
    } else if (b.action === 'assign') {
      await checkHolder(trx, me.bankId!, b.holderId);
      const prev = a.holderId ? await trx('users').where('id', a.holderId).first('full_name') : null;
      const next = b.holderId ? await trx('users').where('id', b.holderId).first('full_name') : null;
      await upd({ holder_id: b.holderId, status: b.holderId && a.status === 'in_store' ? 'in_use' : a.status });
      await event(trx, me, id, b.holderId ? 'assigned' : 'returned', { body: note, details: { from: prev?.fullName ?? null, to: next?.fullName ?? null } });
      if (b.holderId && b.holderId !== me.id)
        await notify(trx, me.bankId!, b.holderId, {
          event: 'asset.assigned',
          title: `Given to you: ${a.name}`,
          body: `${a.tag}${a.serialNo ? ` · ${a.serialNo}` : ''}`,
          link: `/assets/${id}`,
        });
    } else if (b.action === 'condition') {
      await upd({ condition: b.condition });
      await event(trx, me, id, 'condition', { body: note, details: { from: a.condition, to: b.condition } });
    } else if (b.action === 'status') {
      if (b.status === 'under_repair') throw new AppError('VALIDATION_ERROR', 'Report a problem instead');
      await upd({ status: b.status, ...(b.status === 'disposed' || b.status === 'lost' || b.status === 'in_store' ? { holder_id: null } : {}) });
      await event(trx, me, id, b.status === 'disposed' ? 'disposed' : 'note', { body: note, details: { from: a.status, to: b.status } });
    } else if (b.action === 'service') {
      const on = b.on ?? today;
      if (on > today) throw new AppError('VALIDATION_ERROR', 'The date is in the future', { on: 'Check the date' });
      const cat = await trx('asset_categories').where('id', a.categoryId).first('service_months');
      const next = cat?.serviceMonths ? addMonths(on, cat.serviceMonths) : null;
      await upd({ next_service_on: next });
      await event(trx, me, id, 'service', { body: note, cost: b.cost ?? null, details: { on, next } });
    } else if (b.action === 'repaired') {
      await upd({ status: a.holderId ? 'in_use' : a.status === 'under_repair' ? 'in_use' : a.status, condition: 'good' });
      await event(trx, me, id, 'repaired', { body: note, cost: b.cost ?? null });
    } else {
      await event(trx, me, id, 'note', { body: b.note.trim() });
    }
    await audit(trx, ctx, b.action, 'assets', id, { after: { action: b.action }, req });
    return { ok: true };
  });

/**
 * Database work for POST /assets/:id/fault: anyone who sees the asset reports a problem. With a cost and repair approval on,
 * it becomes a Repair request in Approvals; otherwise the office head is told.
 */
export const reportFault = (
  ctx: Ctx,
  me: Me,
  id: string,
  b: { problem: string; cost?: number | null | undefined; notWorking?: boolean | undefined; fileIds?: string[] | undefined },
  req?: Request,
) =>
  withCtx(ctx, async (trx) => {
    const { a, s } = await loadAsset(trx, me, id);
    if (['disposed', 'lost'].includes(a.status)) throw new AppError('CONFLICT', 'This asset is no longer in use');
    if (b.notWorking) await trx('assets').where('id', id).update({ condition: 'broken', updated_at: trx.fn.now() });
    const eventId = await event(trx, me, id, 'fault', { body: b.problem, cost: b.cost ?? null });
    let approvalId: string | null = null;
    if (s.repairApproval && b.cost) {
      const type = await repairType(trx, me.bankId!);
      const r = await submitIn(trx, ctx, me, {
        typeId: type,
        title: `Repair: ${a.name} (${a.tag})`.slice(0, 200),
        details: b.problem,
        amount: b.cost,
        fileIds: b.fileIds ?? [],
        sourceType: 'asset_repair',
        sourceId: eventId,
      });
      approvalId = r.id;
      await trx('asset_events').where('id', eventId).update({ approval_id: approvalId });
    } else {
      const head = await headOf(trx, a.orgUnitId, me.id);
      if (head)
        await notify(trx, me.bankId!, head, {
          event: 'asset.fault',
          title: `Problem reported: ${a.name}`,
          body: b.problem.slice(0, 140),
          link: `/assets/${id}`,
        });
    }
    await audit(trx, ctx, 'fault', 'assets', id, { after: { cost: b.cost ?? null, approval: !!approvalId }, req });
    return { eventId, approvalId };
  });

/** The organisation's Repair request type; added for organisations set up before it existed. */
async function repairType(trx: Trx, bankId: string) {
  const types = await typesOf(trx, bankId);
  const t = types.find((x) => x.key === 'repair');
  if (t?.active) return t.id;
  if (!t) {
    const [r] = await trx('approval_types')
      .insert({ bank_id: bankId, key: 'repair', name: 'Repair request', has_amount: true, steps: JSON.stringify([{ rule: 'manager' }]), sort_order: 99 })
      .onConflict(trx.raw('(bank_id, lower(name))'))
      .ignore()
      .returning('id');
    if (r) return r.id as string;
  }
  const fallback = types.find((x) => x.active && x.hasAmount) ?? types.find((x) => x.active);
  if (!fallback) throw new AppError('VALIDATION_ERROR', 'Ask the admin to switch on the Repair request approval');
  return fallback.id;
}

/** For Today (heads and admin): items whose service is due within a week or overdue, and items not working. */
export async function attention(trx: Trx, me: Me) {
  const units = await unitsOf(trx, me.bankId!);
  const v = visibleUnits(me, units);
  if (!v.length) return null;
  const today = todayIn(await bankTimezone(trx, me.bankId));
  const ids = v.map((u) => u.id);
  const due = await listBase(trx)
    .where('a.bank_id', me.bankId)
    .whereIn('a.org_unit_id', ids)
    .whereNotIn('a.status', ['disposed', 'lost'])
    .whereNotNull('a.next_service_on')
    .where('a.next_service_on', '<=', addDays(today, 7))
    .orderBy('a.next_service_on')
    .limit(5);
  const broken = await trx('assets')
    .where('bank_id', me.bankId)
    .whereIn('org_unit_id', ids)
    .where('condition', 'broken')
    .whereNotIn('status', ['disposed', 'lost'])
    .count('* as n')
    .first();
  if (!due.length && !Number(broken?.n)) return null;
  return { serviceDue: due.map((a: any) => summaryOut(a, today)), notWorking: Number(broken?.n ?? 0) };
}

/** The register of an office (and those under it) as Excel. */
export const registerXlsx = (ctx: Ctx, me: Me, unitId: string) =>
  withCtx(ctx, async (trx) => {
    const units = await unitsOf(trx, me.bankId!);
    const root = seenUnits(me, units).find((u) => u.id === unitId);
    if (!root) throw forbidden();
    const rows = await listBase(trx)
      .where('a.bank_id', me.bankId)
      .whereIn(
        'a.org_unit_id',
        units.filter((u) => under(u.path, root.path)).map((u) => u.id),
      )
      .orderBy(['o.name', 'c.name', 'a.tag']);
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Assets');
    ws.columns = [
      { header: 'Number', key: 'tag', width: 12 },
      { header: 'Name', key: 'name', width: 30 },
      { header: 'Category', key: 'categoryName', width: 22 },
      { header: 'Office', key: 'unitName', width: 22 },
      { header: 'Held by', key: 'holderName', width: 22 },
      { header: 'Status', key: 'status', width: 13 },
      { header: 'Condition', key: 'condition', width: 11 },
      { header: 'Serial number', key: 'serialNo', width: 18 },
      { header: 'Model', key: 'model', width: 18 },
      { header: 'Bought', key: 'purchaseDate', width: 12 },
      { header: 'Cost (ETB)', key: 'purchaseCost', width: 14 },
      { header: 'Warranty until', key: 'warrantyUntil', width: 14 },
      { header: 'Next service', key: 'nextServiceOn', width: 13 },
    ];
    ws.getRow(1).font = { bold: true };
    for (const r of rows)
      ws.addRow({
        ...r,
        purchaseDate: day(r.purchaseDate),
        warrantyUntil: day(r.warrantyUntil),
        nextServiceOn: day(r.nextServiceOn),
        purchaseCost: num(r.purchaseCost),
        status: String(r.status).replace('_', ' '),
      });
    ws.getColumn('purchaseCost').numFmt = '#,##0.00';
    ws.views = [{ state: 'frozen', ySplit: 1 }];
    return Buffer.from(await wb.xlsx.writeBuffer());
  });

export const exportLink = (me: Me, unitId: string) => ({
  path: `/api/v1/public/download/${signDownload({ sub: me.id, bid: me.bankId!, what: 'assets', arg: unitId })}`,
});

/** The people of the offices this person sees, to give an asset to. */
export const people = (ctx: Ctx, me: Me) =>
  withCtx(ctx, async (trx) => {
    const units = await unitsOf(trx, me.bankId!);
    const ids = seenUnits(me, units).map((u) => u.id);
    const rows = await trx('users as u')
      .leftJoin('org_units as o', 'o.id', 'u.org_unit_id')
      .where({ 'u.bank_id': me.bankId, 'u.status': 'active' })
      .modify((q) => (me.role === 'bank_admin' ? q : q.whereIn('u.org_unit_id', ids)))
      .orderBy('u.full_name')
      .limit(500)
      .select('u.id', 'u.full_name', 'o.name as unit_name');
    return rows.map((u: any) => ({ id: u.id, name: u.fullName, office: u.unitName }));
  });

/* ---------------- following the repair approval ---------------- */

registerApprovalSource('asset_repair', {
  async sync(trx, r) {
    const e = await trx('asset_events').where('id', r.sourceId).first();
    if (!e) return;
    const a = await trx('assets').where('id', e.assetId).first();
    if (!a) return;
    if (r.status === 'approved') {
      await trx('assets').where('id', a.id).update({ status: 'under_repair', updated_at: trx.fn.now() });
      await trx('asset_events').insert({ bank_id: a.bankId, asset_id: a.id, kind: 'repair_approved', cost: r.amount, approval_id: e.approvalId });
    } else if (r.status === 'rejected') {
      await trx('asset_events').insert({ bank_id: a.bankId, asset_id: a.id, kind: 'repair_rejected', approval_id: e.approvalId });
    }
  },
  async notes(trx, sourceId) {
    const e = await trx('asset_events').where('id', sourceId).first('asset_id');
    if (!e) return [];
    const a = await trx('assets as a')
      .join('asset_categories as c', 'c.id', 'a.category_id')
      .join('org_units as o', 'o.id', 'a.org_unit_id')
      .where('a.id', e.assetId)
      .first('a.*', 'c.name as category_name', 'o.name as unit_name');
    if (!a) return [];
    const spent = await trx('asset_events').where({ asset_id: a.id }).whereIn('kind', ['repaired', 'service']).sum('cost as s').first();
    const today = new Date().toISOString().slice(0, 10);
    const warranty = a.warrantyUntil && day(a.warrantyUntil)! >= today;
    return [
      {
        text: `${a.name} · ${a.tag}`,
        sub: [a.categoryName, a.unitName, a.purchaseCost ? `bought for ${birr(Number(a.purchaseCost))}` : null].filter(Boolean).join(' · '),
      },
      ...(warranty ? [{ text: `Under warranty until ${day(a.warrantyUntil)}`, sub: 'Ask the supplier first', warn: true }] : []),
      ...(Number(spent?.s) ? [{ text: `Repairs and services so far: ${birr(Number(spent!.s))}` }] : []),
    ];
  },
});
