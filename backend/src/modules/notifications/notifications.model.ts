// Model: data access for notifications: queries, columns, types and data rules. Controllers call these; the request is passed only for the audit trail.
import { withCtx, type Ctx, type Trx } from '../../db/knex';
import type { AuthUser } from '../../middleware/auth';
import { queuePush } from '../push/push.service';

/** Create an in-app notification. Push delivery is added in a later phase. */
export async function notify(trx: Trx, bankId: string, userId: string, n: { event: string; title: string; body?: string; link?: string }) {
  await trx('notifications').insert({ bank_id: bankId, user_id: userId, event: n.event, title: n.title, body: n.body ?? null, link: n.link ?? null });
  // Also to the person's phone (if they installed the app), sent in the background.
  await queuePush(trx, bankId, userId, { title: n.title, body: n.body ?? null, link: n.link ?? null });
}

/** Database work for GET /notifications. */
export const list = (ctx: Ctx, user: AuthUser, q: { limit: number; unread?: 'true' | 'false' | undefined }) =>
  withCtx(ctx, async (trx) => {
    const base = trx('notifications').where('user_id', user.id);
    const unreadCount = await base.clone().whereNull('read_at').count('* as n').first();
    const qb = base.clone().orderBy('created_at', 'desc').limit(q.limit);
    if (q.unread === 'true') qb.whereNull('read_at');
    return { items: await qb, unreadCount: Number(unreadCount?.n ?? 0) };
  });

/** Database work for POST /notifications/:id/read. */
export const read = (ctx: Ctx, user: AuthUser, id: string) =>
  withCtx(ctx, (trx) => trx('notifications').where({ id, user_id: user.id }).whereNull('read_at').update({ read_at: trx.fn.now() }));

/** Database work for POST /notifications/read-all. */
export const readAll = (ctx: Ctx, user: AuthUser) =>
  withCtx(ctx, (trx) => trx('notifications').where('user_id', user.id).whereNull('read_at').update({ read_at: trx.fn.now() }));
