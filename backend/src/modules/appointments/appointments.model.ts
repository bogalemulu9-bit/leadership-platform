// Model: data access for appointments: queries, columns, types and data rules. Controllers call these; the request is passed only for the audit trail.
import { withCtx, type Ctx } from '../../db/knex';
import { notFound } from '../../lib/errors';
import type { AuthUser } from '../../middleware/auth';
import { checkEnd } from './appointments.schema';

/** Database work for GET /appointments. */
export const list = (ctx: Ctx, user: AuthUser, q: { from: Date; to: Date }) =>
  withCtx(ctx, (trx) =>
    trx('appointments')
      .where('owner_id', user.id)
      .whereNull('deleted_at')
      .where('starts_at', '<', q.to)
      .where((w) => w.where('starts_at', '>=', q.from).orWhere('ends_at', '>', q.from))
      .orderBy('starts_at'),
  );

/** Database work for POST /appointments. */
export const create = (
  ctx: Ctx,
  user: AuthUser,
  body: {
    title: string;
    startsAt: Date;
    type: 'work' | 'personal';
    endsAt?: Date | null | undefined;
    place?: string | null | undefined;
    people?: string | null | undefined;
    agenda?: string[] | undefined;
    reminderMinutes?: number | null | undefined;
  },
) =>
  withCtx(ctx, async (trx) => {
    const [r] = await trx('appointments')
      .insert({
        bank_id: user.bankId,
        owner_id: user.id,
        title: body.title,
        type: body.type,
        starts_at: body.startsAt,
        ends_at: body.endsAt ?? null,
        place: body.place ?? null,
        people: body.people ?? null,
        agenda: JSON.stringify(body.agenda ?? []),
        reminder_minutes: body.reminderMinutes === undefined ? 30 : body.reminderMinutes,
      })
      .returning('*');
    return r;
  });

/** Database work for GET /appointments/:id. */
export const get = (ctx: Ctx, user: AuthUser, id: string) =>
  withCtx(ctx, async (trx) => {
    const a = await trx('appointments').where({ id, owner_id: user.id }).whereNull('deleted_at').first();
    if (!a) throw notFound('Appointment');
    const notes = await trx('notes').where({ appointment_id: id, owner_id: user.id }).whereNull('deleted_at').select('id', 'title', 'updated_at');
    return { ...a, notes };
  });

/** Database work for DELETE /appointments/:id. */
export const remove = (ctx: Ctx, user: AuthUser, id: string) =>
  withCtx(ctx, (trx) => trx('appointments').where({ id, owner_id: user.id }).whereNull('deleted_at').update({ deleted_at: trx.fn.now() }));

/** Database work for PATCH /appointments/:id. */
export const update = (
  ctx: Ctx,
  user: AuthUser,
  id: string,
  body: {
    title?: string | undefined;
    startsAt?: Date | undefined;
    type?: 'work' | 'personal' | undefined;
    endsAt?: Date | null | undefined;
    place?: string | null | undefined;
    people?: string | null | undefined;
    agenda?: string[] | undefined;
    reminderMinutes?: number | null | undefined;
  },
) =>
  withCtx(ctx, async (trx) => {
    const before = await trx('appointments').where({ id, owner_id: user.id }).whereNull('deleted_at').first();
    if (!before) throw notFound('Appointment');
    checkEnd(body.startsAt ?? before.startsAt, body.endsAt !== undefined ? body.endsAt : before.endsAt);
    const [r] = await trx('appointments')
      .where('id', id)
      .update({
        ...(body.title ? { title: body.title } : {}),
        ...(body.type ? { type: body.type } : {}),
        ...(body.startsAt ? { starts_at: body.startsAt } : {}),
        ...(body.endsAt !== undefined ? { ends_at: body.endsAt } : {}),
        ...(body.place !== undefined ? { place: body.place } : {}),
        ...(body.people !== undefined ? { people: body.people } : {}),
        ...(body.agenda ? { agenda: JSON.stringify(body.agenda) } : {}),
        ...(body.reminderMinutes !== undefined ? { reminder_minutes: body.reminderMinutes } : {}),
        updated_at: trx.fn.now(),
      })
      .returning('*');
    return r;
  });
