// Model: data access for notes: queries, columns, types and data rules. Controllers call these; the request is passed only for the audit trail.
// A note is private to its owner. The owner can share it with chosen people (to read, or to read and edit);
// nobody else sees it: not the admin, not the Super Admin, not the AI.
import { hasPermission, type NoteType, type RoleKey } from '@blp/shared';
import type { Request } from 'express';
import { withCtx, type Ctx, type Trx } from '../../db/knex';
import { audit } from '../../lib/audit';
import { titleOf } from '../../lib/bank';
import { AppError, forbidden, notFound } from '../../lib/errors';
import type { AuthUser } from '../../middleware/auth';
import { notify } from '../notifications/notifications.model';
import { createTask } from '../tasks/tasks.model';

const COLS = [
  'n.id',
  'n.owner_id',
  'n.type',
  'n.title',
  'n.body',
  'n.tags',
  'n.pinned',
  'n.appointment_id',
  'n.source',
  'n.attendees',
  'n.agenda',
  'n.decisions',
  'n.created_at',
  'n.updated_at',
  'o.full_name as owner_name',
  'e.full_name as edited_by_name',
];

type Access = 'owner' | 'edit' | 'view';

function base(trx: Trx) {
  return trx('notes as n').leftJoin('users as o', 'o.id', 'n.owner_id').leftJoin('users as e', 'e.id', 'n.edited_by').whereNull('n.deleted_at');
}

/** The note and what this person may do with it; "not found" when it is not theirs and not shared with them. */
async function access(trx: Trx, user: AuthUser, id: string): Promise<{ note: any; access: Access }> {
  const note = await base(trx).where('n.id', id).first(COLS);
  if (!note) throw notFound('Note');
  if (note.ownerId === user.id) return { note, access: 'owner' };
  const s = await trx('note_shares').where({ note_id: id, user_id: user.id }).first('can_edit');
  if (!s) throw notFound('Note');
  return { note, access: s.canEdit ? 'edit' : 'view' };
}

function dto(n: any, access: Access, extra: Record<string, unknown> = {}) {
  return {
    id: n.id,
    type: n.type,
    title: n.title,
    body: n.body,
    tags: access === 'owner' ? n.tags : [],
    pinned: access === 'owner' ? n.pinned : false,
    appointmentId: access === 'owner' ? n.appointmentId : null,
    source: n.source,
    attendees: n.attendees,
    agenda: n.agenda ?? [],
    decisions: n.decisions ?? [],
    createdAt: n.createdAt,
    updatedAt: n.updatedAt,
    access,
    ownerName: access === 'owner' ? undefined : n.ownerName,
    editedByName: n.editedByName,
    ...extra,
  };
}

/** Database work for GET /notes: my notes, or the notes shared with me. */
export const list = (
  ctx: Ctx,
  user: AuthUser,
  q: { limit: number; q?: string | undefined; type?: NoteType | undefined; tag?: string | undefined; scope?: 'mine' | 'shared' | undefined },
) =>
  withCtx(ctx, async (trx) => {
    const shared = q.scope === 'shared';
    const qb = base(trx);
    if (shared)
      qb.join('note_shares as s', function () {
        this.on('s.note_id', 'n.id').andOn('s.user_id', trx.raw('?', [user.id]));
      });
    else qb.where('n.owner_id', user.id);
    if (q.type) qb.where('n.type', q.type);
    if (q.tag && !shared) qb.whereRaw('? = any(n.tags)', [q.tag.toLowerCase()]);
    const text = q.q;
    if (text) {
      qb.where((w) =>
        w
          .whereRaw("n.search @@ plainto_tsquery('simple', ?)", [text])
          .orWhereILike('n.body', `%${text}%`)
          .orWhereILike('n.title', `%${text}%`)
          .orWhereILike('n.source', `%${text}%`)
          .orWhereRaw('? = any(n.tags)', [text.toLowerCase()]),
      );
    }
    const rows = await qb
      .orderBy(
        shared
          ? [{ column: 'n.updated_at', order: 'desc' }]
          : [
              { column: 'n.pinned', order: 'desc' },
              { column: 'n.updated_at', order: 'desc' },
            ],
      )
      .limit(q.limit)
      .select([...COLS, ...(shared ? ['s.can_edit'] : [])]);
    const counts = shared
      ? new Map()
      : new Map(
          (
            await trx('note_shares')
              .whereIn(
                'note_id',
                rows.map((r: any) => r.id),
              )
              .groupBy('note_id')
              .select('note_id')
              .count('* as n')
          ).map((r: any) => [r.noteId, Number(r.n)]),
        );
    return rows.map((r: any) => dto(r, shared ? (r.canEdit ? 'edit' : 'view') : 'owner', shared ? {} : { sharedWith: counts.get(r.id) ?? 0 }));
  });

type NoteBody = {
  body?: string | undefined;
  title?: string | null | undefined;
  type?: NoteType | undefined;
  tags?: string[] | undefined;
  pinned?: boolean | undefined;
  appointmentId?: string | null | undefined;
  source?: string | null | undefined;
  attendees?: string | null | undefined;
  agenda?: string[] | undefined;
  decisions?: string[] | undefined;
};

/** Database work for POST /notes. */
export const create = (ctx: Ctx, user: AuthUser, body: NoteBody & { body: string }) =>
  withCtx(ctx, async (trx) => {
    if (body.appointmentId) {
      const a = await trx('appointments').where({ id: body.appointmentId, owner_id: user.id }).first('id');
      if (!a) throw notFound('Appointment');
    }
    const [r] = await trx('notes')
      .insert({
        bank_id: user.bankId,
        owner_id: user.id,
        body: body.body,
        title: body.title ?? null,
        type: body.type ?? (body.appointmentId ? 'meeting' : 'quick'),
        tags: body.tags ?? [],
        pinned: body.pinned ?? false,
        appointment_id: body.appointmentId ?? null,
        source: body.source ?? null,
        attendees: body.attendees ?? null,
        agenda: body.agenda ?? [],
        decisions: body.decisions ?? [],
      })
      .returning('id');
    const n = await base(trx).where('n.id', r.id).first(COLS);
    return dto(n, 'owner', { sharedWith: 0 });
  });

/** Who this note is shared with (only the owner sees this). */
async function sharesOf(trx: Trx, user: AuthUser, noteId: string) {
  const title = await titleOf(trx, user.bankId);
  const rows = await trx('note_shares as s')
    .join('users as u', 'u.id', 's.user_id')
    .where('s.note_id', noteId)
    .orderBy('u.full_name')
    .select('u.id', 'u.full_name', 'u.role_key', 'u.position_id', 's.can_edit');
  return rows.map((u: any) => ({ userId: u.id, name: u.fullName, title: title(u), canEdit: u.canEdit }));
}

/** Database work for GET /notes/:id. */
export const get = (ctx: Ctx, user: AuthUser, id: string) =>
  withCtx(ctx, async (trx) => {
    const { note, access: a } = await access(trx, user, id);
    return dto(note, a, a === 'owner' ? { sharedWith: (await sharesOf(trx, user, id)).length, shares: await sharesOf(trx, user, id) } : {});
  });

/** Database work for PATCH /notes/:id. People it is shared with "to edit" can change the text, agenda and decisions, nothing else. */
export const update = (ctx: Ctx, user: AuthUser, id: string, body: NoteBody) =>
  withCtx(ctx, async (trx) => {
    const { access: a } = await access(trx, user, id);
    if (a === 'view') throw forbidden('This note was shared with you to read only');
    const owner = a === 'owner';
    await trx('notes')
      .where('id', id)
      .update({
        ...(body.body ? { body: body.body } : {}),
        ...(body.title !== undefined ? { title: body.title } : {}),
        ...(body.agenda ? { agenda: body.agenda } : {}),
        ...(body.decisions ? { decisions: body.decisions } : {}),
        ...(body.attendees !== undefined ? { attendees: body.attendees } : {}),
        ...(owner && body.source !== undefined ? { source: body.source } : {}),
        ...(owner && body.type ? { type: body.type } : {}),
        ...(owner && body.tags ? { tags: body.tags } : {}),
        ...(owner && body.pinned !== undefined ? { pinned: body.pinned } : {}),
        edited_by: user.id,
        updated_at: trx.fn.now(),
      });
    const n = await base(trx).where('n.id', id).first(COLS);
    return dto(n, a);
  });

/** Database work for DELETE /notes/:id (the owner only). */
export const remove = (ctx: Ctx, user: AuthUser, id: string) =>
  withCtx(ctx, (trx) => trx('notes').where({ id, owner_id: user.id }).whereNull('deleted_at').update({ deleted_at: trx.fn.now() }));

/** Database work for GET /notes/people: colleagues a note can be shared with. */
export const people = (ctx: Ctx, user: AuthUser, q?: string) =>
  withCtx(ctx, async (trx) => {
    const title = await titleOf(trx, user.bankId);
    const qb = trx('users as u')
      .leftJoin('org_units as o', 'o.id', 'u.org_unit_id')
      .where({ 'u.bank_id': user.bankId, 'u.status': 'active' })
      .whereNot('u.id', user.id)
      .orderBy('u.full_name')
      .limit(300)
      .select('u.id', 'u.full_name', 'u.role_key', 'u.position_id', 'o.name as unit_name');
    if (q) qb.where((w) => w.whereILike('u.full_name', `%${q}%`).orWhereILike('o.name', `%${q}%`));
    return (await qb)
      .filter((u: any) => hasPermission(u.roleKey as RoleKey, 'notes.use'))
      .map((u: any) => ({ id: u.id, name: u.fullName, title: title(u), office: u.unitName ?? '' }));
  });

/** Database work for PUT /notes/:id/shares: the owner chooses who sees the note. New people are told. */
export const setShares = (ctx: Ctx, user: AuthUser, id: string, list: { userId: string; canEdit: boolean }[], req?: Request) =>
  withCtx(ctx, async (trx) => {
    const { note, access: a } = await access(trx, user, id);
    if (a !== 'owner') throw forbidden('Only the owner can share this note');
    const ids = [...new Set(list.map((s) => s.userId))].filter((u) => u !== user.id);
    const ok = (await trx('users').where({ bank_id: user.bankId, status: 'active' }).whereIn('id', ids).select('id', 'role_key')).filter((u: any) =>
      hasPermission(u.roleKey as RoleKey, 'notes.use'),
    );
    if (ok.length !== ids.length) throw new AppError('VALIDATION_ERROR', 'Some of these people cannot receive notes');
    const before = new Set((await trx('note_shares').where('note_id', id).select('user_id')).map((r: any) => r.userId));
    await trx('note_shares').where('note_id', id).whereNotIn('user_id', ids).del();
    for (const uid of ids) {
      const canEdit = list.find((s) => s.userId === uid)!.canEdit;
      await trx('note_shares')
        .insert({ note_id: id, user_id: uid, bank_id: user.bankId, can_edit: canEdit, shared_by: user.id })
        .onConflict(['note_id', 'user_id'])
        .merge({ can_edit: canEdit });
      if (!before.has(uid)) {
        await notify(trx, user.bankId!, uid, {
          event: 'note.shared',
          title: `${user.fullName} shared a ${note.type === 'meeting' ? 'meeting note' : 'note'} with you`,
          body: note.title ?? undefined,
          link: `/notes/${id}`,
        });
      }
    }
    // The audit records who it was shared with, never what the note says.
    await audit(trx, ctx, 'share', 'notes', id, { after: { people: ids.length }, req });
    return sharesOf(trx, user, id);
  });

/** Database work for POST /notes/:id/leave: take a shared note out of my list. */
export const leave = (ctx: Ctx, user: AuthUser, id: string) =>
  withCtx(ctx, async (trx) => {
    const n = await trx('note_shares').where({ note_id: id, user_id: user.id }).del();
    if (!n) throw notFound('Note');
    return { ok: true };
  });

/** Database work for POST /notes/:id/to-task: turn a decision or a line of a note into a task. */
export const toTask = (ctx: Ctx, user: AuthUser, id: string, body: { title: string; dueDate: string; assigneeId?: string | null | undefined }) =>
  withCtx(ctx, async (trx) => {
    const { access: a } = await access(trx, user, id);
    if (a === 'view') throw forbidden('This note was shared with you to read only');
    return createTask(trx, ctx, { ...body, sourceType: 'note', sourceId: id });
  });
