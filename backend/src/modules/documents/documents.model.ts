// Model: the document library. Policies, procedures, circulars and forms with versions, their readers
// (everyone, some offices, some positions), read-and-confirm, and sign-off through Approvals for the kinds that need it.
// The Super Admin (or the organisation admin) sets the kinds of document, which need sign-off, and who publishes.
import { DEFAULT_DOCUMENT_SETTINGS, DEFAULT_DOCUMENT_TYPES, type DocumentAudience, type DocumentSettings, type DocumentStatus } from '@blp/shared';
import type { Request } from 'express';
import { withCtx, type Ctx, type Trx } from '../../db/knex';
import { removeItem } from '../../lib/listItems';
import { audit } from '../../lib/audit';
import { roleLabelMap } from '../../lib/bank';
import { signDownload } from '../../lib/downloads';
import { AppError, forbidden, notFound } from '../../lib/errors';
import { type Unit, under, unitsOf, visibleUnits } from '../../lib/orgUnits';
import type { AuthUser } from '../../middleware/auth';
import { registerApprovalSource, submitIn, typesOf as approvalTypesOf } from '../approvals/approvals.model';
import { notify } from '../notifications/notifications.model';

type Me = AuthUser;
const day = (d: any) => (d ? (d instanceof Date ? d.toISOString().slice(0, 10) : String(d).slice(0, 10)) : null);

/* ---------------- settings and kinds of document ---------------- */

export async function settingsOf(trx: Trx, bankId: string): Promise<DocumentSettings> {
  const r = await trx('document_settings').where('bank_id', bankId).first();
  return r ? { publishBy: r.publishBy, notifyReaders: r.notifyReaders } : { ...DEFAULT_DOCUMENT_SETTINGS };
}

export async function typesOf(trx: Trx, bankId: string) {
  let rows = await trx('document_types').where('bank_id', bankId).orderBy(['sort_order', 'name']);
  if (!rows.length) {
    await trx('document_types').insert(
      DEFAULT_DOCUMENT_TYPES.map((t, i) => ({
        bank_id: bankId,
        name: t.name,
        description: t.description || null,
        needs_signoff: t.needsSignoff,
        must_confirm: t.mustConfirm,
        sort_order: i,
      })),
    );
    rows = await trx('document_types').where('bank_id', bankId).orderBy(['sort_order', 'name']);
  }
  return rows
    .filter((r: any) => !r.archivedAt)
    .map((r: any) => ({
      id: r.id as string,
      name: r.name as string,
      description: (r.description ?? null) as string | null,
      needsSignoff: r.needsSignoff as boolean,
      mustConfirm: r.mustConfirm as boolean,
      active: r.active as boolean,
    }));
}

export const getSetup = (ctx: Ctx, bankId: string) =>
  withCtx(ctx, async (trx) => ({ settings: await settingsOf(trx, bankId), types: await typesOf(trx, bankId) }));

export const saveSettings = (ctx: Ctx, bankId: string, b: DocumentSettings, req?: Request) =>
  withCtx(ctx, async (trx) => {
    const before = await settingsOf(trx, bankId);
    const row = { publish_by: b.publishBy, notify_readers: b.notifyReaders, updated_at: trx.fn.now() };
    await trx('document_settings')
      .insert({ bank_id: bankId, ...row })
      .onConflict('bank_id')
      .merge(row);
    await audit(trx, ctx, 'update', 'document_settings', bankId, { before, after: b, req, bankId });
    return settingsOf(trx, bankId);
  });

export interface TypeItem {
  id?: string | undefined;
  name: string;
  description?: string | null | undefined;
  needsSignoff: boolean;
  mustConfirm: boolean;
  active: boolean;
  remove?: boolean | undefined;
}

/** Add, change, switch off or delete kinds of document (a kind in use is archived, its documents keep it). */
export const saveTypes = (ctx: Ctx, bankId: string, all: TypeItem[], req?: Request) =>
  withCtx(ctx, async (trx) => {
    await typesOf(trx, bankId);
    for (const t of all.filter((t) => t.id && t.remove)) await removeItem(trx, 'document_types', bankId, t.id!, [['documents', 'type_id']]);
    const items = all.filter((t) => !t.remove);
    const names = items.map((i) => i.name.trim().toLowerCase());
    if (new Set(names).size !== names.length) throw new AppError('VALIDATION_ERROR', 'Two kinds have the same name', { items: 'Duplicate' });
    for (const [i, t] of items.entries()) {
      const row = {
        name: t.name.trim(),
        description: t.description ?? null,
        needs_signoff: t.needsSignoff,
        must_confirm: t.mustConfirm,
        active: t.active,
        sort_order: i,
      };
      if (t.id) {
        const n = await trx('document_types').where({ id: t.id, bank_id: bankId }).whereNull('archived_at').update(row);
        if (!n) throw notFound('Kind of document');
      } else await trx('document_types').insert({ bank_id: bankId, ...row });
    }
    await audit(trx, ctx, 'update', 'document_types', bankId, { after: { count: items.length }, req, bankId });
    return typesOf(trx, bankId);
  });

/* ---------------- who reads and who publishes ---------------- */

/** May this person publish for this office? The admin always; heads for the offices they look after, when allowed. */
function canPublish(me: Me, s: DocumentSettings, units: Unit[], unitId: string | null) {
  if (me.role === 'bank_admin') return true;
  if (s.publishBy !== 'admin_and_heads' || !unitId) return false;
  return visibleUnits(me, units).some((u) => u.id === unitId);
}

/** Is this person among the readers of a document? */
function reads(me: Me, d: any, units: Unit[]) {
  const aud = d.audience as DocumentAudience;
  if (aud === 'all') return true;
  if (aud === 'roles') return (d.roleKeys ?? []).includes(me.role);
  const mine = units.find((u) => u.id === me.unitId);
  if (!mine) return false;
  return (d.unitIds ?? []).some((id: string) => {
    const u = units.find((x) => x.id === id);
    return u ? under(mine.path, u.path) : false;
  });
}

async function access(trx: Trx, me: Me, d: any) {
  const units = await unitsOf(trx, me.bankId!);
  const s = await settingsOf(trx, me.bankId!);
  const publisher = d.createdBy === me.id || canPublish(me, s, units, d.orgUnitId);
  const reader = d.status === 'published' && reads(me, d, units);
  const approver = d.approvalId ? !!(await trx('approval_steps').where({ request_id: d.approvalId, approver_id: me.id }).first('id')) : false;
  if (!publisher && !reader && !approver && !(d.status === 'archived' && reads(me, d, units) && me.role === 'bank_admin')) throw notFound('Document');
  return { units, s, publisher, reader, approver };
}

/** The people who read a document (active users of the organisation in its audience). */
async function readersOf(trx: Trx, bankId: string, d: any, units: Unit[]) {
  const q = trx('users').where({ bank_id: bankId, status: 'active' }).whereNot('role_key', 'super_admin').whereNot('id', d.createdBy);
  if (d.audience === 'roles') q.whereIn('role_key', d.roleKeys ?? []);
  if (d.audience === 'units') {
    const ids = units.filter((u) => (d.unitIds ?? []).some((root: string) => under(u.path, units.find((x) => x.id === root)?.path ?? '#'))).map((u) => u.id);
    q.whereIn('org_unit_id', ids.length ? ids : ['00000000-0000-0000-0000-000000000000']);
  }
  return (await q.select('id')).map((u: any) => u.id as string);
}

async function tellReaders(trx: Trx, bankId: string, d: any, updated: boolean) {
  const s = await settingsOf(trx, bankId);
  if (!s.notifyReaders) return;
  const units = await unitsOf(trx, bankId);
  const ids = await readersOf(trx, bankId, d, units);
  for (const uid of ids.filter((u) => u !== d.createdBy))
    await notify(trx, bankId, uid, {
      event: 'document.published',
      title: `${updated ? 'New version' : 'New document'}: ${d.title}`,
      body: d.mustConfirm ? 'Please read it and confirm' : (d.description ?? undefined)?.slice(0, 140),
      link: `/documents/${d.id}`,
    });
}

/* ---------------- the library ---------------- */

const base = (trx: Trx) =>
  trx('documents as d')
    .join('document_types as t', 't.id', 'd.type_id')
    .leftJoin('org_units as o', 'o.id', 'd.org_unit_id')
    .select('d.*', 't.name as type_name', 'o.name as unit_name');

const summaryOut = (d: any, read?: any) => ({
  id: d.id,
  title: d.title,
  typeName: d.typeName,
  referenceNo: d.referenceNo,
  office: d.unitName ?? null,
  status: d.status as DocumentStatus,
  version: d.version,
  mustConfirm: d.mustConfirm,
  effectiveOn: day(d.effectiveOn),
  reviewOn: day(d.reviewOn),
  publishedAt: d.publishedAt,
  updatedAt: d.updatedAt,
  tags: d.tags ?? [],
  confirmed: read ? !!read.confirmedAt : false,
});

export interface ListQuery {
  box?: 'library' | 'toconfirm' | 'mine' | undefined;
  typeId?: string | undefined;
  q?: string | undefined;
  archived?: boolean | undefined;
}

/** Database work for GET /documents: the published library I read, what I still must confirm, or what I publish (drafts included). */
export const list = (ctx: Ctx, me: Me, q: ListQuery) =>
  withCtx(ctx, async (trx) => {
    const units = await unitsOf(trx, me.bankId!);
    const s = await settingsOf(trx, me.bankId!);
    const box = q.box ?? 'library';
    const rows = await base(trx)
      .where('d.bank_id', me.bankId)
      .modify((x) => {
        if (q.typeId) x.where('d.type_id', q.typeId);
        if (q.q?.trim()) {
          const t = `%${q.q.trim().toLowerCase()}%`;
          x.where((w) =>
            w
              .whereRaw('lower(d.title) LIKE ?', [t])
              .orWhereRaw("lower(coalesce(d.description, '')) LIKE ?", [t])
              .orWhereRaw("lower(coalesce(d.reference_no, '')) LIKE ?", [t])
              .orWhereRaw('EXISTS (SELECT 1 FROM unnest(d.tags) g WHERE lower(g) LIKE ?)', [t]),
          );
        }
        if (box === 'mine') x.whereIn('d.status', q.archived ? ['archived'] : ['draft', 'pending', 'published']);
        else x.where('d.status', q.archived ? 'archived' : 'published');
      })
      .orderBy('d.updated_at', 'desc')
      .limit(500);
    const visible = rows.filter((d: any) =>
      box === 'mine' ? d.createdBy === me.id || canPublish(me, s, units, d.orgUnitId) : reads(me, d, units) || (q.archived && me.role === 'bank_admin'),
    );
    const readRows = visible.length
      ? await trx('document_reads')
          .where('user_id', me.id)
          .whereIn(
            'document_id',
            visible.map((d: any) => d.id),
          )
      : [];
    const readOf = (d: any) => readRows.find((r: any) => r.documentId === d.id && r.version === d.version);
    let items = visible.map((d: any) => summaryOut(d, readOf(d)));
    if (box === 'toconfirm')
      items = items.filter((d: any) => d.mustConfirm && !d.confirmed && !visible.find((v: any) => v.id === d.id && v.createdBy === me.id));
    return {
      items,
      canPublish: me.role === 'bank_admin' || (s.publishBy === 'admin_and_heads' && visibleUnits(me, units).length > 0),
    };
  });

/** For Today: documents I must still read and confirm. */
export async function toConfirm(trx: Trx, me: Me) {
  const units = await unitsOf(trx, me.bankId!);
  const rows = await base(trx).where({ 'd.bank_id': me.bankId, 'd.status': 'published', 'd.must_confirm': true }).orderBy('d.published_at', 'desc').limit(200);
  const mine = rows.filter((d: any) => reads(me, d, units) && d.createdBy !== me.id);
  if (!mine.length) return { count: 0, items: [] };
  const done = await trx('document_reads')
    .where('user_id', me.id)
    .whereNotNull('confirmed_at')
    .whereIn(
      'document_id',
      mine.map((d: any) => d.id),
    );
  const open = mine.filter((d: any) => !done.some((r: any) => r.documentId === d.id && r.version === d.version));
  return { count: open.length, items: open.slice(0, 5).map((d: any) => ({ id: d.id, title: d.title, typeName: d.typeName, publishedAt: d.publishedAt })) };
}

/** Database work for GET /documents/:id. Opening a published document records that I opened this version. */
export const get = (ctx: Ctx, me: Me, id: string) =>
  withCtx(ctx, async (trx) => {
    const d = await base(trx).where({ 'd.id': id, 'd.bank_id': me.bankId }).first();
    if (!d) throw notFound('Document');
    const a = await access(trx, me, d);
    if (d.status === 'published' && a.reader)
      await trx('document_reads')
        .insert({ bank_id: me.bankId, document_id: id, user_id: me.id, version: d.version })
        .onConflict(['document_id', 'user_id', 'version'])
        .ignore();
    const versions = await trx('document_versions as v')
      .join('files as f', 'f.id', 'v.file_id')
      .leftJoin('users as u', 'u.id', 'v.uploaded_by')
      .where('v.document_id', id)
      .orderBy('v.version', 'desc')
      .select('v.version', 'v.note', 'v.created_at', 'f.file_name', 'f.mime_type', 'f.size_bytes', 'u.full_name as by_name');
    const read = await trx('document_reads').where({ document_id: id, user_id: me.id, version: d.version }).first();
    const labels = await roleLabelMap(trx, me.bankId!);
    const by = await trx('users').where('id', d.createdBy).first('full_name');
    let readers: { total: number; opened: number; confirmed: number } | null = null;
    if (a.publisher && d.status === 'published') {
      const ids = await readersOf(trx, me.bankId!, d, a.units);
      const r = ids.length ? await trx('document_reads').where({ document_id: id, version: d.version }).whereIn('user_id', ids) : [];
      readers = { total: ids.length, opened: r.length, confirmed: r.filter((x: any) => x.confirmedAt).length };
    }
    return {
      ...summaryOut(d, read),
      typeId: d.typeId,
      description: d.description,
      orgUnitId: d.orgUnitId,
      audience: d.audience as DocumentAudience,
      unitIds: d.unitIds ?? [],
      roleKeys: d.roleKeys ?? [],
      audienceText:
        d.audience === 'all'
          ? 'Everyone'
          : d.audience === 'roles'
            ? (d.roleKeys ?? []).map((r: string) => (labels as any)[r] ?? r).join(', ')
            : (d.unitIds ?? []).map((u: string) => a.units.find((x) => x.id === u)?.name ?? '').join(', '),
      createdBy: by?.fullName ?? '',
      approvalId: d.approvalId,
      versions: versions.map((v: any) => ({
        version: v.version,
        note: v.note,
        at: v.createdAt,
        fileName: v.fileName,
        mimeType: v.mimeType,
        size: Number(v.sizeBytes),
        by: v.byName,
      })),
      readers,
      can: {
        edit: a.publisher && d.status !== 'pending',
        publish: a.publisher && d.status === 'draft',
        newVersion: a.publisher && (d.status === 'draft' || d.status === 'published'),
        archive: a.publisher && d.status === 'published',
        restore: a.publisher && d.status === 'archived',
        delete: a.publisher && (d.status === 'draft' || me.role === 'bank_admin'),
        confirm: a.reader && d.mustConfirm && !read?.confirmedAt && d.createdBy !== me.id,
      },
    };
  });

export interface DocInput {
  typeId: string;
  title: string;
  fileId: string;
  description?: string | null | undefined;
  referenceNo?: string | null | undefined;
  unitId?: string | undefined;
  audience?: DocumentAudience | undefined;
  unitIds?: string[] | undefined;
  roleKeys?: string[] | undefined;
  mustConfirm?: boolean | undefined;
  effectiveOn?: string | null | undefined;
  reviewOn?: string | null | undefined;
  tags?: string[] | undefined;
}

async function checkAudience(
  me: Me,
  units: Unit[],
  b: { audience?: DocumentAudience | undefined; unitIds?: string[] | undefined; roleKeys?: string[] | undefined },
) {
  const aud = b.audience ?? 'all';
  if (aud === 'units') {
    if (!b.unitIds?.length) throw new AppError('VALIDATION_ERROR', 'Choose the offices that read it', { unitIds: 'Required' });
    const allowed = me.role === 'bank_admin' ? units : visibleUnits(me, units);
    if (b.unitIds.some((u) => !allowed.some((x) => x.id === u)))
      throw new AppError('VALIDATION_ERROR', 'Choose offices you look after', { unitIds: 'Not allowed' });
  }
  if (aud === 'roles' && !b.roleKeys?.length) throw new AppError('VALIDATION_ERROR', 'Choose the positions that read it', { roleKeys: 'Required' });
  // A head (not the admin) publishes only to the offices they look after.
  if (me.role !== 'bank_admin' && aud !== 'units') throw new AppError('VALIDATION_ERROR', 'Choose the offices that read it', { audience: 'Only your offices' });
  return aud;
}

async function ownFile(trx: Trx, me: Me, fileId: string) {
  const f = await trx('files').where({ id: fileId, bank_id: me.bankId, owner_id: me.id }).first('id');
  if (!f) throw new AppError('VALIDATION_ERROR', 'Upload the file again', { fileId: 'Not found' });
}

/** Database work for POST /documents: a draft with its first version. */
export const create = (ctx: Ctx, me: Me, b: DocInput, req?: Request) =>
  withCtx(ctx, async (trx) => {
    const units = await unitsOf(trx, me.bankId!);
    const s = await settingsOf(trx, me.bankId!);
    const unitId = b.unitId ?? me.unitId ?? null;
    if (!canPublish(me, s, units, unitId)) throw forbidden();
    const t = await trx('document_types').where({ id: b.typeId, bank_id: me.bankId, active: true }).whereNull('archived_at').first();
    if (!t) throw new AppError('VALIDATION_ERROR', 'Choose the kind of document', { typeId: 'Not found' });
    const aud = await checkAudience(me, units, {
      ...b,
      audience: b.audience ?? (me.role === 'bank_admin' ? 'all' : 'units'),
      unitIds: b.unitIds ?? (me.role === 'bank_admin' ? [] : unitId ? [unitId] : []),
    });
    await ownFile(trx, me, b.fileId);
    const [d] = await trx('documents')
      .insert({
        bank_id: me.bankId,
        type_id: t.id,
        title: b.title,
        description: b.description ?? null,
        reference_no: b.referenceNo ?? null,
        org_unit_id: unitId,
        audience: aud,
        unit_ids: aud === 'units' ? (b.unitIds ?? (unitId ? [unitId] : [])) : [],
        role_keys: aud === 'roles' ? (b.roleKeys ?? []) : [],
        must_confirm: b.mustConfirm ?? t.mustConfirm,
        effective_on: b.effectiveOn ?? null,
        review_on: b.reviewOn ?? null,
        tags: (b.tags ?? []).map((x) => x.trim()).filter(Boolean),
        created_by: me.id,
      })
      .returning('*');
    await trx('document_versions').insert({ bank_id: me.bankId, document_id: d.id, version: 1, file_id: b.fileId, uploaded_by: me.id });
    await audit(trx, ctx, 'create', 'documents', d.id, { after: { title: b.title, type: t.name }, req });
    return { id: d.id as string, status: d.status as DocumentStatus };
  });

/** Database work for PATCH /documents/:id: details and readers (not while waiting for sign-off). */
export const update = (ctx: Ctx, me: Me, id: string, b: Partial<Omit<DocInput, 'fileId'>>, req?: Request) =>
  withCtx(ctx, async (trx) => {
    const d = await trx('documents').where({ id, bank_id: me.bankId }).first();
    if (!d) throw notFound('Document');
    const a = await access(trx, me, d);
    if (!a.publisher || d.status === 'pending') throw forbidden();
    const patch: Record<string, unknown> = {};
    if (b.audience !== undefined || b.unitIds !== undefined || b.roleKeys !== undefined) {
      const next = { audience: b.audience ?? d.audience, unitIds: b.unitIds ?? d.unitIds, roleKeys: b.roleKeys ?? d.roleKeys };
      const aud = await checkAudience(me, a.units, next);
      patch.audience = aud;
      patch.unit_ids = aud === 'units' ? next.unitIds : [];
      patch.role_keys = aud === 'roles' ? next.roleKeys : [];
    }
    if (b.typeId !== undefined) {
      const t = await trx('document_types').where({ id: b.typeId, bank_id: me.bankId }).whereNull('archived_at').first('id');
      if (!t) throw new AppError('VALIDATION_ERROR', 'Choose the kind of document', { typeId: 'Not found' });
      patch.type_id = b.typeId;
    }
    const map: [keyof DocInput, string][] = [
      ['title', 'title'],
      ['description', 'description'],
      ['referenceNo', 'reference_no'],
      ['mustConfirm', 'must_confirm'],
      ['effectiveOn', 'effective_on'],
      ['reviewOn', 'review_on'],
    ];
    for (const [k, col] of map) if ((b as any)[k] !== undefined) patch[col] = (b as any)[k];
    if (b.tags !== undefined) patch.tags = b.tags.map((x) => x.trim()).filter(Boolean);
    if (!Object.keys(patch).length) return { ok: true };
    await trx('documents')
      .where('id', id)
      .update({ ...patch, updated_at: trx.fn.now() });
    await audit(trx, ctx, 'update', 'documents', id, { after: { fields: Object.keys(patch) }, req });
    return { ok: true };
  });

/** Send for sign-off when the kind needs it; otherwise publish now. */
async function publishOrSign(trx: Trx, ctx: Ctx, me: Me, d: any, updated: boolean) {
  const t = await trx('document_types').where('id', d.typeId).first();
  if (t?.needsSignoff) {
    const types = (await approvalTypesOf(trx, me.bankId!)).filter((x) => x.active);
    const at = types.find((x) => x.key === 'document') ?? types.find((x) => !x.hasAmount) ?? types[0];
    if (!at) throw new AppError('VALIDATION_ERROR', 'Ask the admin to switch on the Document sign-off approval');
    const r = await submitIn(trx, ctx, me, {
      typeId: at.id,
      title: `${t.name}: ${d.title}${d.version > 1 ? ` (version ${d.version})` : ''}`.slice(0, 200),
      details: d.description ?? null,
      sourceType: 'document',
      sourceId: d.id,
    });
    await trx('documents').where('id', d.id).update({ status: 'pending', approval_id: r.id, updated_at: trx.fn.now() });
    return 'pending' as const;
  }
  await trx('documents').where('id', d.id).update({ status: 'published', published_at: trx.fn.now(), updated_at: trx.fn.now() });
  await tellReaders(trx, me.bankId!, { ...d, status: 'published' }, updated);
  return 'published' as const;
}

/** Database work for POST /documents/:id/publish. */
export const publish = (ctx: Ctx, me: Me, id: string, req?: Request) =>
  withCtx(ctx, async (trx) => {
    const d = await trx('documents').where({ id, bank_id: me.bankId }).first();
    if (!d) throw notFound('Document');
    const a = await access(trx, me, d);
    if (!a.publisher) throw forbidden();
    if (d.status !== 'draft') throw new AppError('CONFLICT', 'Only a draft can be published');
    const status = await publishOrSign(trx, ctx, me, d, d.version > 1);
    await audit(trx, ctx, 'publish', 'documents', id, { after: { status, version: d.version }, req });
    return { status };
  });

/** Database work for POST /documents/:id/versions: a new file. A published document goes to sign-off or is published again at once. */
export const addVersion = (ctx: Ctx, me: Me, id: string, b: { fileId: string; note?: string | null | undefined }, req?: Request) =>
  withCtx(ctx, async (trx) => {
    const d = await trx('documents').where({ id, bank_id: me.bankId }).forUpdate().first();
    if (!d) throw notFound('Document');
    const a = await access(trx, me, d);
    if (!a.publisher) throw forbidden();
    if (!['draft', 'published'].includes(d.status)) throw new AppError('CONFLICT', 'Not while it waits for sign-off or is archived');
    await ownFile(trx, me, b.fileId);
    const version = d.version + 1;
    await trx('document_versions').insert({ bank_id: me.bankId, document_id: id, version, file_id: b.fileId, note: b.note ?? null, uploaded_by: me.id });
    await trx('documents').where('id', id).update({ version, updated_at: trx.fn.now() });
    let status: DocumentStatus = d.status;
    if (d.status === 'published') {
      await trx('documents').where('id', id).update({ status: 'draft' });
      status = await publishOrSign(trx, ctx, me, { ...d, version, status: 'draft' }, true);
    }
    await audit(trx, ctx, 'version', 'documents', id, { after: { version, status }, req });
    return { version, status };
  });

/** Database work for POST /documents/:id/confirm: I have read this version. */
export const confirm = (ctx: Ctx, me: Me, id: string) =>
  withCtx(ctx, async (trx) => {
    const d = await trx('documents').where({ id, bank_id: me.bankId }).first();
    if (!d) throw notFound('Document');
    const a = await access(trx, me, d);
    if (!a.reader) throw forbidden();
    await trx('document_reads')
      .insert({ bank_id: me.bankId, document_id: id, user_id: me.id, version: d.version, confirmed_at: trx.fn.now() })
      .onConflict(['document_id', 'user_id', 'version'])
      .merge({ confirmed_at: trx.fn.now() });
    return { confirmed: true };
  });

/** Database work for POST /documents/:id/status: archive or restore. */
export const setStatus = (ctx: Ctx, me: Me, id: string, to: 'archived' | 'published', req?: Request) =>
  withCtx(ctx, async (trx) => {
    const d = await trx('documents').where({ id, bank_id: me.bankId }).first();
    if (!d) throw notFound('Document');
    const a = await access(trx, me, d);
    if (!a.publisher) throw forbidden();
    if (to === 'archived' && d.status !== 'published') throw new AppError('CONFLICT', 'Only a published document can be archived');
    if (to === 'published' && d.status !== 'archived') throw new AppError('CONFLICT', 'Only an archived document can be restored');
    await trx('documents').where('id', id).update({ status: to, updated_at: trx.fn.now() });
    await audit(trx, ctx, to === 'archived' ? 'archive' : 'restore', 'documents', id, { req });
    return { status: to };
  });

/** Database work for DELETE /documents/:id: a draft by its publisher, anything by the admin. */
export const remove = (ctx: Ctx, me: Me, id: string, req?: Request) =>
  withCtx(ctx, async (trx) => {
    const d = await trx('documents').where({ id, bank_id: me.bankId }).first();
    if (!d) throw notFound('Document');
    const a = await access(trx, me, d);
    if (!a.publisher || (d.status !== 'draft' && me.role !== 'bank_admin')) throw forbidden();
    await trx('documents').where('id', id).del();
    await audit(trx, ctx, 'delete', 'documents', id, { before: { title: d.title, status: d.status }, req });
    return { ok: true };
  });

/** Database work for GET /documents/:id/file?version=: a five-minute link to the file, for those who may see the document. */
export const fileLink = (ctx: Ctx, me: Me, id: string, version?: number) =>
  withCtx(ctx, async (trx) => {
    const d = await trx('documents').where({ id, bank_id: me.bankId }).first();
    if (!d) throw notFound('Document');
    const a = await access(trx, me, d);
    const v = version ?? d.version;
    // Readers get the current version only; publishers and approvers every version.
    if (!a.publisher && !a.approver && v !== d.version) throw notFound('Version');
    const row = await trx('document_versions').where({ document_id: id, version: v }).first('id');
    if (!row) throw notFound('Version');
    return { path: `/api/v1/public/download/${signDownload({ sub: me.id, bid: me.bankId!, what: 'document', arg: `${id}:${v}` })}` };
  });

export async function fileFor(trx: Trx, me: Me, arg: string) {
  const [id, vs] = arg.split(':');
  const d = id ? await trx('documents').where({ id, bank_id: me.bankId }).first() : null;
  if (!d) return null;
  try {
    const a = await access(trx, me, d);
    if (!a.publisher && !a.approver && Number(vs) !== d.version) return null;
  } catch {
    return null;
  }
  return trx('document_versions as v')
    .join('files as f', 'f.id', 'v.file_id')
    .where({ 'v.document_id': id, 'v.version': Number(vs) })
    .first('f.storage_key', 'f.file_name', 'f.mime_type');
}

/** Database work for GET /documents/:id/readers: who opened and confirmed the current version (publishers only). */
export const readers = (ctx: Ctx, me: Me, id: string) =>
  withCtx(ctx, async (trx) => {
    const d = await trx('documents').where({ id, bank_id: me.bankId }).first();
    if (!d) throw notFound('Document');
    const a = await access(trx, me, d);
    if (!a.publisher) throw forbidden();
    const ids = await readersOf(trx, me.bankId!, d, a.units);
    if (!ids.length) return [];
    const rows = await trx('users as u')
      .leftJoin('org_units as o', 'o.id', 'u.org_unit_id')
      .leftJoin('document_reads as r', function () {
        this.on('r.user_id', 'u.id')
          .andOn('r.document_id', trx.raw('?', [id]))
          .andOn('r.version', trx.raw('?', [d.version]));
      })
      .whereIn('u.id', ids)
      .orderByRaw('r.confirmed_at IS NULL DESC, u.full_name')
      .select('u.id', 'u.full_name', 'o.name as unit_name', 'r.opened_at', 'r.confirmed_at');
    return rows.map((r: any) => ({ id: r.id, name: r.fullName, office: r.unitName, openedAt: r.openedAt, confirmedAt: r.confirmedAt }));
  });

/** Offices and positions a publisher can choose as readers. */
export const audienceChoices = (ctx: Ctx, me: Me) =>
  withCtx(ctx, async (trx) => {
    const units = await unitsOf(trx, me.bankId!);
    const allowed = me.role === 'bank_admin' ? units : visibleUnits(me, units);
    const labels = await roleLabelMap(trx, me.bankId!);
    return {
      units: allowed.map((u) => ({ id: u.id, name: u.name, depth: u.path.split('.').length })),
      roles: Object.entries(labels)
        .filter(([k]) => k !== 'super_admin')
        .map(([key, label]) => ({ key, label })),
      canChooseAll: me.role === 'bank_admin',
    };
  });

/* ---------------- following the sign-off ---------------- */

registerApprovalSource('document', {
  async sync(trx, r) {
    const d = await trx('documents').where('id', r.sourceId).first();
    if (!d || d.status !== 'pending') return;
    if (r.status === 'approved') {
      await trx('documents').where('id', d.id).update({ status: 'published', published_at: trx.fn.now(), updated_at: trx.fn.now() });
      await tellReaders(trx, d.bankId, { ...d, status: 'published' }, d.version > 1);
    } else if (r.status !== 'pending') {
      await trx('documents').where('id', d.id).update({ status: 'draft', updated_at: trx.fn.now() });
    }
  },
  async notes(trx, sourceId) {
    const d = await base(trx).where('d.id', sourceId).first();
    if (!d) return [];
    const v = await trx('document_versions as v')
      .join('files as f', 'f.id', 'v.file_id')
      .where({ 'v.document_id': d.id, 'v.version': d.version })
      .first('f.file_name', 'v.note');
    return [
      { text: `${d.typeName} · version ${d.version}`, sub: [d.referenceNo, d.unitName].filter(Boolean).join(' · ') || undefined },
      ...(v ? [{ text: v.fileName, sub: v.note ? `What changed: ${v.note}` : 'Open it from the document' }] : []),
    ];
  },
});
