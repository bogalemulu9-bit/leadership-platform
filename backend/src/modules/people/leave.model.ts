// Model: leave requests, approval (by the direct manager, or the manager and then HR, as the organisation chose) and balances.
import { workingDays, type LeaveStatus } from '@blp/shared';
import type { Request } from 'express';
import { withCtx, type Ctx, type Trx } from '../../db/knex';
import { audit } from '../../lib/audit';
import { bankTimezone } from '../../lib/bank';
import { todayIn } from '../../lib/dates';
import { AppError, forbidden, notFound } from '../../lib/errors';
import { notify } from '../notifications/notifications.model';
import { leaveTypesOf, orgIndex, settingsOf, type Me, type OrgIndex, type PeopleSettings } from './people.model';

const day = (d: any) => (d instanceof Date ? d.toISOString().slice(0, 10) : String(d).slice(0, 10));
const yearsBetween = (from: string, to: string) => {
  const a = new Date(`${from}T12:00:00Z`);
  const b = new Date(`${to}T12:00:00Z`);
  let y = b.getUTCFullYear() - a.getUTCFullYear();
  if (b.getUTCMonth() < a.getUTCMonth() || (b.getUTCMonth() === a.getUTCMonth() && b.getUTCDate() < a.getUTCDate())) y--;
  return Math.max(0, y);
};

/** Balances for one person and year: entitlement (with extra days for years of service), adjustments, taken, waiting. */
export async function balancesOf(trx: Trx, bankId: string, userId: string, year: number, today: string) {
  const types = await leaveTypesOf(trx, bankId);
  const profile = await trx('employee_profiles').where('user_id', userId).first('start_date');
  const service = profile?.startDate ? yearsBetween(day(profile.startDate), today) : 0;
  const taken = await trx('leave_requests')
    .where({ user_id: userId })
    .whereIn('status', ['approved', 'pending', 'pending_hr'])
    .whereRaw('extract(year from start_date) = ?', [year])
    .groupBy('leave_type_id', 'status')
    .select('leave_type_id', 'status')
    .sum('days as d');
  const adj = await trx('leave_adjustments').where({ user_id: userId, year }).groupBy('leave_type_id').select('leave_type_id').sum('days as d');
  return types.map((t) => {
    const used = taken.filter((r: any) => r.leaveTypeId === t.id && r.status === 'approved').reduce((a: number, r: any) => a + Number(r.d), 0);
    const waiting = taken.filter((r: any) => r.leaveTypeId === t.id && r.status !== 'approved').reduce((a: number, r: any) => a + Number(r.d), 0);
    const extra = t.daysPerYear !== null ? Math.floor(service / 2) * t.extraEvery2Years : 0;
    const adjust = Number(adj.find((r: any) => r.leaveTypeId === t.id)?.d ?? 0);
    const entitled = t.daysPerYear === null ? null : t.daysPerYear + extra + adjust;
    return {
      typeId: t.id,
      name: t.name,
      paid: t.paid,
      needsDocument: t.needsDocument,
      entitled,
      used,
      waiting,
      left: entitled === null ? null : entitled - used - waiting,
    };
  });
}

function requestDto(r: any, org: OrgIndex) {
  const p = org.people.get(r.userId);
  return {
    id: r.id,
    userId: r.userId,
    name: p?.name ?? '',
    title: p ? org.title({ roleKey: p.role, positionId: p.positionId }) : '',
    office: p?.unitName ?? null,
    typeId: r.leaveTypeId,
    type: r.typeName,
    startDate: day(r.startDate),
    endDate: day(r.endDate),
    days: Number(r.days),
    reason: r.reason,
    status: r.status as LeaveStatus,
    managerName: r.managerId ? (org.people.get(r.managerId)?.name ?? null) : null,
    decisionNote: r.decisionNote,
    createdAt: r.createdAt,
  };
}

const base = (trx: Trx) => trx('leave_requests as r').join('leave_types as t', 't.id', 'r.leave_type_id').select('r.*', 't.name as type_name');

/** HR for the second approval: the chosen HR person, otherwise the organisation admins. */
async function hrPeople(trx: Trx, bankId: string, s: PeopleSettings): Promise<string[]> {
  if (s.hrUserId) return [s.hrUserId];
  return (await trx('users').where({ bank_id: bankId, role_key: 'bank_admin', status: 'active' }).select('id')).map((r: any) => r.id);
}

/** Database work for GET /people/leave/mine. */
export const mine = (ctx: Ctx, me: Me) =>
  withCtx(ctx, async (trx) => {
    const org = await orgIndex(trx, me.bankId!);
    const tz = await bankTimezone(trx, me.bankId);
    const today = todayIn(tz);
    const rows = await base(trx).where('r.user_id', me.id).orderBy('r.start_date', 'desc').limit(50);
    const m = org.managerOf(me.id);
    return {
      requests: rows.map((r: any) => requestDto(r, org)),
      balances: await balancesOf(trx, me.bankId!, me.id, Number(today.slice(0, 4)), today),
      manager: m ? { id: m, name: org.people.get(m)!.name } : null,
    };
  });

/** Database work for POST /people/leave: ask for leave. Working days are counted; the manager is told. */
export const request = (ctx: Ctx, me: Me, b: { typeId: string; startDate: string; endDate: string; reason?: string | null | undefined }, req?: Request) =>
  withCtx(ctx, async (trx) => {
    const s = await settingsOf(trx, me.bankId!);
    const org = await orgIndex(trx, me.bankId!);
    const type = (await leaveTypesOf(trx, me.bankId!)).find((t) => t.id === b.typeId);
    if (!type) throw new AppError('VALIDATION_ERROR', 'Choose a type of leave', { typeId: 'Choose one' });
    if (b.endDate < b.startDate) throw new AppError('VALIDATION_ERROR', 'The last day is before the first day', { endDate: 'Check the dates' });
    const days = workingDays(b.startDate, b.endDate, s.workDays, s.holidays);
    if (!days) throw new AppError('VALIDATION_ERROR', 'These dates have no working days', { startDate: 'Check the dates' });
    const overlap = await trx('leave_requests')
      .where('user_id', me.id)
      .whereIn('status', ['pending', 'pending_hr', 'approved'])
      .where('start_date', '<=', b.endDate)
      .where('end_date', '>=', b.startDate)
      .first('id');
    if (overlap) throw new AppError('CONFLICT', 'You already asked for leave on some of these days');
    const year = Number(b.startDate.slice(0, 4));
    const bal = (await balancesOf(trx, me.bankId!, me.id, year, b.startDate)).find((x) => x.typeId === type.id)!;
    if (bal.left !== null && days > bal.left)
      throw new AppError('VALIDATION_ERROR', `Only ${bal.left} days of ${type.name.toLowerCase()} are left for ${year}`, { endDate: 'Fewer days' });
    const managerId = org.managerOf(me.id);
    // With nobody above (for example the head of the organisation), the request goes to HR.
    const status: LeaveStatus = managerId ? 'pending' : 'pending_hr';
    const [r] = await trx('leave_requests')
      .insert({
        bank_id: me.bankId,
        user_id: me.id,
        leave_type_id: type.id,
        start_date: b.startDate,
        end_date: b.endDate,
        days,
        reason: b.reason ?? null,
        status,
        manager_id: managerId,
      })
      .returning('id');
    const who = org.people.get(me.id)!.name;
    const to = managerId ? [managerId] : await hrPeople(trx, me.bankId!, s);
    for (const u of to)
      await notify(trx, me.bankId!, u, {
        event: 'leave.requested',
        title: `${who} asks for ${days} day${days === 1 ? '' : 's'} of ${type.name.toLowerCase()}`,
        body: `${b.startDate} to ${b.endDate}`,
        link: '/people/leave',
      });
    await audit(trx, ctx, 'create', 'leave_requests', r.id, { after: { typeId: type.id, days, status }, req });
    return { id: r.id, days, status, approver: to.length === 1 ? (org.people.get(to[0]!)?.name ?? null) : null };
  });

/** Database work for GET /people/leave/inbox: requests waiting for me (as manager, or as HR). */
export const inbox = (ctx: Ctx, me: Me) =>
  withCtx(ctx, async (trx) => {
    const s = await settingsOf(trx, me.bankId!);
    const org = await orgIndex(trx, me.bankId!);
    const isHr = (await hrPeople(trx, me.bankId!, s)).includes(me.id);
    const rows = await base(trx)
      .where((w) => {
        w.where({ 'r.manager_id': me.id, 'r.status': 'pending' });
        if (isHr) w.orWhere('r.status', 'pending_hr');
      })
      .where('r.bank_id', me.bankId)
      .orderBy('r.start_date');
    const today = todayIn(await bankTimezone(trx, me.bankId));
    const out = [];
    for (const r of rows as any[]) {
      const bal = (await balancesOf(trx, me.bankId!, r.userId, Number(day(r.startDate).slice(0, 4)), today)).find((x) => x.typeId === r.leaveTypeId);
      out.push({
        ...requestDto(r, org),
        leftBefore: bal?.left === null || bal?.left === undefined ? null : bal.left + Number(r.days),
        asHr: r.status === 'pending_hr',
      });
    }
    return { items: out, isHr };
  });

/** Database work for POST /people/leave/:id/decide: approve or decline. With "manager then HR", the manager's yes goes on to HR. */
export const decide = (ctx: Ctx, me: Me, id: string, b: { approve: boolean; note?: string | null | undefined }, req?: Request) =>
  withCtx(ctx, async (trx) => {
    const s = await settingsOf(trx, me.bankId!);
    const r = await base(trx).where('r.id', id).where('r.bank_id', me.bankId).first();
    if (!r) throw notFound('Leave request');
    const hr = await hrPeople(trx, me.bankId!, s);
    let next: LeaveStatus;
    if (r.status === 'pending' && r.managerId === me.id) {
      next = !b.approve ? 'declined' : s.leaveApproval === 'manager_then_hr' ? 'pending_hr' : 'approved';
      await trx('leave_requests')
        .where('id', id)
        .update({ status: next, manager_at: trx.fn.now(), decision_note: b.note ?? null, updated_at: trx.fn.now() });
    } else if (r.status === 'pending_hr' && hr.includes(me.id)) {
      next = b.approve ? 'approved' : 'declined';
      await trx('leave_requests')
        .where('id', id)
        .update({ status: next, hr_by: me.id, hr_at: trx.fn.now(), decision_note: b.note ?? r.decisionNote, updated_at: trx.fn.now() });
    } else if (r.status === 'pending' || r.status === 'pending_hr') throw forbidden('This request is waiting for someone else');
    else throw new AppError('CONFLICT', 'This request was already decided');
    const org = await orgIndex(trx, me.bankId!);
    const by = org.people.get(me.id)?.name ?? '';
    const what = `${r.typeName.toLowerCase()} from ${day(r.startDate)} to ${day(r.endDate)}`;
    if (next === 'pending_hr') {
      for (const u of hr)
        await notify(trx, me.bankId!, u, {
          event: 'leave.requested',
          title: `Leave to approve: ${org.people.get(r.userId)?.name}`,
          body: `${what}, approved by ${by}`,
          link: '/people/leave',
        });
      await notify(trx, me.bankId!, r.userId, {
        event: 'leave.decided',
        title: `${by} approved your leave; HR will confirm`,
        body: what,
        link: '/people/leave',
      });
    } else {
      await notify(trx, me.bankId!, r.userId, {
        event: 'leave.decided',
        title: next === 'approved' ? 'Your leave is approved' : 'Your leave was declined',
        body: `${what}${b.note ? ` · ${b.note}` : ''}`,
        link: '/people/leave',
      });
    }
    await audit(trx, ctx, next === 'declined' ? 'decline' : 'approve', 'leave_requests', id, { before: { status: r.status }, after: { status: next }, req });
    return { id, status: next };
  });

/** Database work for POST /people/leave/:id/cancel: the person withdraws a request (before it starts). */
export const cancel = (ctx: Ctx, me: Me, id: string, req?: Request) =>
  withCtx(ctx, async (trx) => {
    const r = await trx('leave_requests').where({ id, user_id: me.id }).first();
    if (!r) throw notFound('Leave request');
    const today = todayIn(await bankTimezone(trx, me.bankId));
    if (!['pending', 'pending_hr', 'approved'].includes(r.status)) throw new AppError('CONFLICT', 'This request is already closed');
    if (r.status === 'approved' && day(r.startDate) <= today) throw new AppError('CONFLICT', 'Leave that has started cannot be cancelled here. Ask HR.');
    await trx('leave_requests').where('id', id).update({ status: 'cancelled', updated_at: trx.fn.now() });
    if (r.managerId && r.status !== 'pending')
      await notify(trx, me.bankId!, r.managerId, {
        event: 'leave.cancelled',
        title: 'Approved leave was cancelled',
        body: `${day(r.startDate)} to ${day(r.endDate)}`,
        link: '/people/leave',
      });
    await audit(trx, ctx, 'cancel', 'leave_requests', id, { before: { status: r.status }, req });
    return { id, status: 'cancelled' as const };
  });

/** Who of my team is on approved leave on a day. */
export async function awayOn(trx: Trx, bankId: string, userIds: string[], date: string) {
  if (!userIds.length) return new Map<string, string>();
  const rows = await base(trx)
    .where('r.bank_id', bankId)
    .whereIn('r.user_id', userIds)
    .where('r.status', 'approved')
    .where('r.start_date', '<=', date)
    .where('r.end_date', '>=', date);
  return new Map<string, string>(rows.map((r: any) => [r.userId, r.typeName]));
}

/** Database work for POST /people/leave/adjust: HR adds days carried over (or removes days taken outside the app). */
export const adjust = (ctx: Ctx, me: Me, b: { userId: string; typeId: string; year: number; days: number; note?: string | null | undefined }, req?: Request) =>
  withCtx(ctx, async (trx) => {
    const s = await settingsOf(trx, me.bankId!);
    if (me.role !== 'bank_admin' && me.id !== s.hrUserId) throw forbidden();
    const u = await trx('users').where({ id: b.userId, bank_id: me.bankId }).first('id');
    const t = await trx('leave_types').where({ id: b.typeId, bank_id: me.bankId }).first('id');
    if (!u || !t) throw notFound('Person or leave type');
    const [r] = await trx('leave_adjustments')
      .insert({ bank_id: me.bankId, user_id: b.userId, leave_type_id: b.typeId, year: b.year, days: b.days, note: b.note ?? null, created_by: me.id })
      .returning('id');
    await audit(trx, ctx, 'create', 'leave_adjustments', r.id, { after: { userId: b.userId, days: b.days, year: b.year }, req });
    return { id: r.id };
  });

/** Database work for GET /people/:id/leave: a team member's balances and requests (for the manager, HR and the admin). */
export const ofPerson = (ctx: Ctx, me: Me, userId: string) =>
  withCtx(ctx, async (trx) => {
    const s = await settingsOf(trx, me.bankId!);
    const org = await orgIndex(trx, me.bankId!);
    const ok = me.id === userId || me.role === 'bank_admin' || me.id === s.hrUserId || org.managerOf(userId) === me.id || org.teamOf(me.id).includes(userId);
    if (!ok || !org.people.has(userId)) throw notFound('Person');
    const today = todayIn(await bankTimezone(trx, me.bankId));
    const rows = await base(trx).where('r.user_id', userId).orderBy('r.start_date', 'desc').limit(30);
    return { requests: rows.map((r: any) => requestDto(r, org)), balances: await balancesOf(trx, me.bankId!, userId, Number(today.slice(0, 4)), today) };
  });
