// Model: data access for reports: queries, columns, types and data rules. Controllers call these; the request is passed only for the audit trail.
import { reportDueDates } from '@blp/shared';
import { withCtx, type Ctx, type Trx } from '../../db/knex';
import { bankTimezone } from '../../lib/bank';
import { addDays, todayIn } from '../../lib/dates';
import { AppError, notFound } from '../../lib/errors';
import type { AuthUser } from '../../middleware/auth';

/** Due reports between two dates, plus any late ones in the 60 days before. */
export async function dueReports(trx: Trx, userId: string, from: string, to: string, today: string) {
  const schedules = await trx('report_schedules').where({ owner_id: userId, is_active: true });
  if (!schedules.length) return [];
  const lookback = addDays(from, -60);
  const subs = await trx('report_occurrences')
    .whereIn(
      'schedule_id',
      schedules.map((s: any) => s.id),
    )
    .where('due_date', '>=', lookback)
    .where('due_date', '<=', to);
  const done = new Map(subs.map((s: any) => [`${s.scheduleId}|${s.dueDate}`, s]));
  const out: any[] = [];
  for (const s of schedules) {
    for (const d of reportDueDates({ repeat: s.repeat, day: s.day, startDate: s.startDate }, lookback, to)) {
      const sub: any = done.get(`${s.id}|${d}`);
      const status = sub ? 'submitted' : d < today ? 'late' : 'due';
      if (d < from && status !== 'late') continue; // before the window, only unfinished ones matter
      out.push({ scheduleId: s.id, name: s.name, recipient: s.recipient, repeat: s.repeat, dueDate: d, status, submittedAt: sub?.submittedAt ?? null });
    }
  }
  return out.sort((a, b) => a.dueDate.localeCompare(b.dueDate));
}

/** Database work for GET /reports/schedules. */
export const getSchedules = (ctx: Ctx, user: AuthUser) =>
  withCtx(ctx, (trx) => trx('report_schedules').where({ owner_id: user.id, is_active: true }).orderBy('name'));

/** Database work for POST /reports/schedules. */
export const schedules = (
  ctx: Ctx,
  user: AuthUser,
  body: {
    name: string;
    repeat: 'once' | 'weekly' | 'monthly' | 'quarterly';
    day?: number | null | undefined;
    startDate?: string | undefined;
    recipient?: string | null | undefined;
  },
) =>
  withCtx(ctx, async (trx) => {
    const today = todayIn(await bankTimezone(trx, user.bankId));
    const [r] = await trx('report_schedules')
      .insert({
        bank_id: user.bankId,
        owner_id: user.id,
        name: body.name,
        repeat: body.repeat,
        day: body.repeat === 'once' ? null : body.day,
        start_date: body.startDate ?? today,
        recipient: body.recipient ?? null,
      })
      .returning('*');
    return r;
  });

/** Database work for PATCH /reports/schedules/:id. */
export const updateSchedules = (
  ctx: Ctx,
  user: AuthUser,
  id: string,
  body: { name?: string | undefined; recipient?: string | null | undefined; isActive?: boolean | undefined },
) =>
  withCtx(ctx, async (trx) => {
    const [r] = await trx('report_schedules')
      .where({ id, owner_id: user.id })
      .update({
        ...(body.name ? { name: body.name } : {}),
        ...(body.recipient !== undefined ? { recipient: body.recipient } : {}),
        ...(body.isActive !== undefined ? { is_active: body.isActive } : {}),
        updated_at: trx.fn.now(),
      })
      .returning('*');
    if (!r) throw notFound('Report');
    return r;
  });

/** Database work for GET /reports/due. */
export const getDue = (ctx: Ctx, user: AuthUser, q: { from?: string | undefined; to?: string | undefined }) =>
  withCtx(ctx, async (trx) => {
    const today = todayIn(await bankTimezone(trx, user.bankId));
    return dueReports(trx, user.id, q.from ?? today, q.to ?? addDays(today, 60), today);
  });

/** Database work for POST /reports/submit. */
export const submit = (ctx: Ctx, user: AuthUser, body: { scheduleId: string; dueDate: string; fileId?: string | undefined }) =>
  withCtx(ctx, async (trx) => {
    const s = await trx('report_schedules').where({ id: body.scheduleId, owner_id: user.id }).first();
    if (!s) throw notFound('Report');
    const valid = reportDueDates({ repeat: s.repeat, day: s.day, startDate: s.startDate }, body.dueDate, body.dueDate);
    if (!valid.length) throw new AppError('VALIDATION_ERROR', 'This report is not due on that date', { dueDate: 'Not a due date' });
    await trx('report_occurrences')
      .insert({ bank_id: user.bankId, schedule_id: s.id, due_date: body.dueDate, submitted_by: user.id, file_id: body.fileId ?? null })
      .onConflict(['schedule_id', 'due_date'])
      .merge({ submitted_at: trx.fn.now(), file_id: body.fileId ?? null });
  });

/** Database work for POST /reports/unsubmit. */
export const unsubmit = (ctx: Ctx, user: AuthUser, body: { scheduleId: string; dueDate: string }) =>
  withCtx(ctx, async (trx) => {
    const s = await trx('report_schedules').where({ id: body.scheduleId, owner_id: user.id }).first('id');
    if (!s) throw notFound('Report');
    await trx('report_occurrences').where({ schedule_id: s.id, due_date: body.dueDate }).del();
  });
