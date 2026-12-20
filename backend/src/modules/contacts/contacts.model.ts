// Model: data access for contacts: queries, columns, types and data rules. Controllers call these; the request is passed only for the audit trail.
import { withCtx, type Ctx } from '../../db/knex';
import { notFound } from '../../lib/errors';
import type { AuthUser } from '../../middleware/auth';

export const COLS = ['id', 'name', 'phone', 'title', 'department', 'email', 'note', 'updated_at'];

/** Database work for GET /contacts. */
export const list = (ctx: Ctx, q: { q?: string | undefined }) =>
  withCtx(ctx, (trx) => {
    const qb = trx('contacts').where({ kind: 'hq' }).whereNull('deleted_at');
    if (q.q) qb.where((w) => w.whereILike('name', `%${q.q}%`).orWhereILike('department', `%${q.q}%`).orWhereILike('title', `%${q.q}%`));
    return qb.orderBy('name').select(COLS);
  });

/** Database work for POST /contacts. */
export const create = (
  ctx: Ctx,
  user: AuthUser,
  body: {
    name: string;
    phone: string;
    title?: string | null | undefined;
    department?: string | null | undefined;
    email?: string | null | undefined;
    note?: string | null | undefined;
  },
) =>
  withCtx(ctx, async (trx) => {
    const [r] = await trx('contacts')
      .insert({
        bank_id: user.bankId,
        kind: 'hq',
        name: body.name,
        phone: body.phone,
        title: body.title ?? null,
        department: body.department ?? null,
        email: body.email ?? null,
        note: body.note ?? null,
        created_by: user.id,
      })
      .returning(COLS);
    return r;
  });

/** Database work for PATCH /contacts/:id. */
export const update = (
  ctx: Ctx,
  id: string,
  body: {
    name?: string | undefined;
    phone?: string | undefined;
    title?: string | null | undefined;
    department?: string | null | undefined;
    email?: string | null | undefined;
    note?: string | null | undefined;
  },
) =>
  withCtx(ctx, async (trx) => {
    const [r] = await trx('contacts')
      .where({ id, kind: 'hq' })
      .whereNull('deleted_at')
      .update({
        ...(body.name ? { name: body.name } : {}),
        ...(body.phone ? { phone: body.phone } : {}),
        ...(body.title !== undefined ? { title: body.title } : {}),
        ...(body.department !== undefined ? { department: body.department } : {}),
        ...(body.email !== undefined ? { email: body.email } : {}),
        ...(body.note !== undefined ? { note: body.note } : {}),
        updated_at: trx.fn.now(),
      })
      .returning(COLS);
    if (!r) throw notFound('Contact');
    return r;
  });

/** Database work for DELETE /contacts/:id. */
export const remove = (ctx: Ctx, id: string) =>
  withCtx(ctx, (trx) => trx('contacts').where({ id, kind: 'hq' }).whereNull('deleted_at').update({ deleted_at: trx.fn.now() }));
