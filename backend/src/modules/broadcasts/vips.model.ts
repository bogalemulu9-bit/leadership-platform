// Model: data access for vips: queries, columns, types and data rules. Controllers call these; the request is passed only for the audit trail.
import type { Request } from 'express';
import { withCtx, type Ctx } from '../../db/knex';
import { audit } from '../../lib/audit';
import { notFound } from '../../lib/errors';
import type { AuthUser } from '../../middleware/auth';
import { consentOf, phoneOf } from './vips.schema';

/** Database work for GET /vips. */
export const list = (ctx: Ctx, user: AuthUser) =>
  withCtx(ctx, (trx) => trx('contacts').where({ bank_id: user.bankId, kind: 'vip' }).whereNull('deleted_at').orderBy('name'));

/** Database work for DELETE /vips/:id. */
export const remove = (ctx: Ctx, req: Request, id: string) =>
  withCtx(ctx, async (trx) => {
    const n = await trx('contacts').where({ id, kind: 'vip' }).whereNull('deleted_at').update({ deleted_at: trx.fn.now() });
    if (!n) throw notFound('VIP');
    await audit(trx, ctx, 'delete', 'vip', id, { req });
  });

/** Database work for POST /vips. */
export const create = (
  ctx: Ctx,
  user: AuthUser,
  req: Request,
  body: {
    name: string;
    phone: string;
    title?: string | null | undefined;
    department?: string | null | undefined;
    note?: string | null | undefined;
    consentDate?: string | null | undefined;
    consentMethod?: 'written' | 'verbal' | 'sms_reply' | 'email' | null | undefined;
  },
) =>
  withCtx(ctx, async (trx) => {
    const [c] = await trx('contacts')
      .insert({
        bank_id: user.bankId,
        kind: 'vip',
        name: body.name,
        phone: phoneOf(body.phone),
        title: body.title ?? null,
        department: body.department ?? null,
        note: body.note ?? null,
        ...consentOf(body),
        created_by: user.id,
      })
      .returning('*');
    await audit(trx, ctx, 'create', 'vip', c.id, { after: { name: c.name, consent: !!c.consentAt }, req });
    return c;
  });

/** Database work for PATCH /vips/:id. */
export const update = (
  ctx: Ctx,
  req: Request,
  id: string,
  body: {
    name?: string | undefined;
    phone?: string | undefined;
    title?: string | null | undefined;
    department?: string | null | undefined;
    note?: string | null | undefined;
    consentDate?: string | null | undefined;
    consentMethod?: 'written' | 'verbal' | 'sms_reply' | 'email' | null | undefined;
    optedOut?: boolean | undefined;
  },
) =>
  withCtx(ctx, async (trx) => {
    const before = await trx('contacts').where({ id, kind: 'vip' }).whereNull('deleted_at').first();
    if (!before) throw notFound('VIP');
    const patch: Record<string, unknown> = { updated_at: trx.fn.now() };
    if (body.name !== undefined) patch.name = body.name;
    if (body.phone !== undefined) patch.phone = phoneOf(body.phone);
    for (const k of ['title', 'department', 'note'] as const) if (body[k] !== undefined) patch[k] = body[k];
    if (body.consentDate !== undefined || body.consentMethod !== undefined)
      Object.assign(patch, consentOf({ consentDate: body.consentDate ?? null, consentMethod: body.consentMethod ?? null }));
    if (body.optedOut !== undefined) patch.opted_out_at = body.optedOut ? trx.fn.now() : null;
    const [c] = await trx('contacts').where('id', id).update(patch).returning('*');
    await audit(trx, ctx, body.optedOut ? 'opt_out' : 'update', 'vip', id, {
      before: { consent: !!before.consentAt, optedOut: !!before.optedOutAt },
      after: { consent: !!c.consentAt, optedOut: !!c.optedOutAt },
      req,
    });
    return c;
  });
