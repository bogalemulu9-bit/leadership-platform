// Model: data access for feedback: queries, columns, types and data rules. Controllers call these; the request is passed only for the audit trail.
import type { Request } from 'express';
import { systemCtx, withCtx, type Ctx } from '../../db/knex';
import { audit } from '../../lib/audit';
import { notFound } from '../../lib/errors';
import type { AuthUser } from '../../middleware/auth';
import { notify } from '../notifications/notifications.model';

export const STATUS = ['new', 'planned', 'done', 'wont'] as const;

export const STATUS_TEXT: Record<(typeof STATUS)[number], string> = { new: 'received', planned: 'planned', done: 'done', wont: 'not planned' };

export const listQuery = (trx: any) =>
  trx('feedback as f')
    .join('users as u', 'u.id', 'f.user_id')
    .join('banks as b', 'b.id', 'f.bank_id')
    .orderByRaw(`case f.status when 'new' then 0 when 'planned' then 1 else 2 end, f.created_at desc`)
    .limit(300)
    .select('f.*', 'u.full_name as user_name', 'u.role_key', 'b.name as bank_name');

/** Database work for POST /feedback. */
export const create = (
  ctx: Ctx,
  user: AuthUser,
  body: { kind: 'problem' | 'idea' | 'praise'; message: string; moduleKey?: string | null | undefined; appInfo?: string | undefined },
) =>
  withCtx(ctx, async (trx) => {
    const [f] = await trx('feedback')
      .insert({
        bank_id: user.bankId,
        user_id: user.id,
        kind: body.kind,
        module_key: body.moduleKey ?? null,
        message: body.message,
        app_info: body.appInfo ?? null,
      })
      .returning('*');
    const admins = await trx('users').where({ bank_id: user.bankId, role_key: 'bank_admin', status: 'active' }).select('id');
    for (const a of admins)
      await notify(trx, user.bankId!, a.id, {
        event: 'feedback.new',
        title: `Feedback (${body.kind}) from ${user.fullName}`,
        body: body.message.slice(0, 140),
        link: '/feedback',
      });
    return f;
  });

/** Database work for GET /feedback/mine. */
export const getMine = (ctx: Ctx, user: AuthUser) => withCtx(ctx, (trx) => trx('feedback').where('user_id', user.id).orderBy('created_at', 'desc').limit(50));

/** Database work for GET /feedback. */
export const list = (ctx: Ctx, user: AuthUser, isSuper: boolean) =>
  withCtx(ctx, (trx) => (isSuper ? listQuery(trx) : listQuery(trx).where('f.bank_id', user.bankId)));

/** Database work for PATCH /feedback/:id. */
export const update = (
  ctx: Ctx,
  user: AuthUser,
  reqCtx: Ctx,
  req: Request,
  id: string,
  isSuper: boolean,
  body: { status: 'new' | 'planned' | 'done' | 'wont'; adminNote?: string | null | undefined },
) =>
  withCtx(ctx, async (trx) => {
    const q = trx('feedback').where('id', id);
    if (!isSuper) q.where('bank_id', user.bankId);
    const f = await q.first();
    if (!f) throw notFound('Feedback');
    const [after] = await trx('feedback')
      .where('id', id)
      .update({ status: body.status, admin_note: body.adminNote ?? f.adminNote, updated_at: trx.fn.now() })
      .returning('*');
    if (body.status !== f.status) {
      await notify(trx, f.bankId, f.userId, {
        event: 'feedback.status',
        title: `Your feedback is ${STATUS_TEXT[body.status]}`,
        body: (body.adminNote || f.message).slice(0, 140),
        link: '/feedback/mine',
      });
    }
    await audit(trx, isSuper ? { ...systemCtx, userId: user.id } : reqCtx, 'update', 'feedback', id, { after: body, req, bankId: f.bankId });
    return after;
  });
