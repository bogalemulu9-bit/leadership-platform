// Model: my own contacts (people I deal with: customers, partners, officials), with a follow-up date.
// Private to their owner. Sending a contact to a colleague puts a copy in their own contacts.
import { hasPermission, type RoleKey } from '@blp/shared';
import { withCtx, type Ctx, type Trx } from '../../db/knex';
import { AppError, notFound } from '../../lib/errors';
import type { AuthUser } from '../../middleware/auth';
import { notify } from '../notifications/notifications.model';
import type { PersonalInput } from './contacts.schema';

export const COLS = ['id', 'name', 'phone', 'title', 'organisation', 'department', 'email', 'note', 'tags', 'follow_up_on', 'follow_up_note', 'updated_at'];

const mine = (trx: Trx, user: AuthUser) => trx('contacts').where({ kind: 'personal', owner_id: user.id }).whereNull('deleted_at');

/** Database work for GET /contacts/mine. "due": only those whose follow-up date has come. */
export const list = (ctx: Ctx, user: AuthUser, q: { q?: string | undefined; tag?: string | undefined; due?: string | undefined }) =>
  withCtx(ctx, (trx) => {
    const qb = mine(trx, user);
    if (q.q)
      qb.where((w) =>
        w
          .whereILike('name', `%${q.q}%`)
          .orWhereILike('organisation', `%${q.q}%`)
          .orWhereILike('title', `%${q.q}%`)
          .orWhereILike('phone', `%${q.q}%`)
          .orWhereRaw('? = any(tags)', [q.q!.toLowerCase()]),
      );
    if (q.tag) qb.whereRaw('? = any(tags)', [q.tag.toLowerCase()]);
    if (q.due) qb.whereNotNull('follow_up_on').where('follow_up_on', '<=', q.due).orderBy('follow_up_on');
    return qb.orderBy('name').select(COLS);
  });

const cols = (b: Partial<PersonalInput>) => ({
  ...(b.name ? { name: b.name } : {}),
  ...(b.phone ? { phone: b.phone } : {}),
  ...(b.title !== undefined ? { title: b.title } : {}),
  ...(b.organisation !== undefined ? { organisation: b.organisation } : {}),
  ...(b.department !== undefined ? { department: b.department } : {}),
  ...(b.email !== undefined ? { email: b.email } : {}),
  ...(b.note !== undefined ? { note: b.note } : {}),
  ...(b.tags !== undefined ? { tags: b.tags } : {}),
  ...(b.followUpOn !== undefined ? { follow_up_on: b.followUpOn } : {}),
  ...(b.followUpNote !== undefined ? { follow_up_note: b.followUpNote } : {}),
});

/** Database work for POST /contacts/mine. */
export const create = (ctx: Ctx, user: AuthUser, b: PersonalInput) =>
  withCtx(ctx, async (trx) => {
    const [r] = await trx('contacts')
      .insert({ bank_id: user.bankId, kind: 'personal', owner_id: user.id, created_by: user.id, ...cols(b) })
      .returning(COLS);
    return r;
  });

/** Database work for PATCH /contacts/mine/:id. */
export const update = (ctx: Ctx, user: AuthUser, id: string, b: Partial<PersonalInput>) =>
  withCtx(ctx, async (trx) => {
    const [r] = await mine(trx, user)
      .where('id', id)
      .update({ ...cols(b), updated_at: trx.fn.now() })
      .returning(COLS);
    if (!r) throw notFound('Contact');
    return r;
  });

/** Database work for DELETE /contacts/mine/:id. */
export const remove = (ctx: Ctx, user: AuthUser, id: string) =>
  withCtx(ctx, async (trx) => {
    const n = await mine(trx, user).where('id', id).update({ deleted_at: trx.fn.now() });
    if (!n) throw notFound('Contact');
    return { ok: true };
  });

/** Database work for POST /contacts/mine/:id/send: a copy goes into each colleague's own contacts (without my private note or follow-up). */
export const send = (ctx: Ctx, user: AuthUser, id: string, userIds: string[]) =>
  withCtx(ctx, async (trx) => {
    const c = await mine(trx, user).where('id', id).first();
    if (!c) throw notFound('Contact');
    const ids = [...new Set(userIds)].filter((u) => u !== user.id);
    const people = (await trx('users').where({ bank_id: user.bankId, status: 'active' }).whereIn('id', ids).select('id', 'role_key')).filter((u: any) =>
      hasPermission(u.roleKey as RoleKey, 'notes.use'),
    );
    if (people.length !== ids.length) throw new AppError('VALIDATION_ERROR', 'Some of these people cannot receive contacts');
    for (const p of people) {
      await trx('contacts').insert({
        bank_id: user.bankId,
        kind: 'personal',
        owner_id: p.id,
        created_by: user.id,
        name: c.name,
        phone: c.phone,
        title: c.title,
        organisation: c.organisation,
        department: c.department,
        email: c.email,
        tags: c.tags,
      });
      await notify(trx, user.bankId!, p.id, {
        event: 'contact.shared',
        title: `${user.fullName} sent you a contact: ${c.name}`,
        body: c.organisation ?? c.title ?? undefined,
        link: '/contacts/mine',
      });
    }
    return { sent: people.length };
  });

/** For the Today screen: follow-ups that are due. */
export async function dueFollowUps(trx: Trx, user: AuthUser, today: string) {
  const rows = await mine(trx, user)
    .whereNotNull('follow_up_on')
    .where('follow_up_on', '<=', today)
    .orderBy('follow_up_on')
    .limit(5)
    .select('id', 'name', 'organisation', 'follow_up_on', 'follow_up_note');
  const [{ n }] = await mine(trx, user).whereNotNull('follow_up_on').where('follow_up_on', '<=', today).count('* as n');
  return { count: Number(n), items: rows };
}
