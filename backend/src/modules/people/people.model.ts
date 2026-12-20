// Model: employees of an organisation: settings, who manages whom, who may see whom, and profiles.
// Leave and attendance build on this (leave.model.ts, attendance.model.ts).
import { DEFAULT_LEAVE_TYPES, type AttendanceMethod, type OrgType, type RoleKey } from '@blp/shared';
import type { Request } from 'express';
import { withCtx, type Ctx, type Trx } from '../../db/knex';
import { removeItem } from '../../lib/listItems';
import { audit } from '../../lib/audit';
import { titleOf } from '../../lib/bank';
import { AppError, forbidden, notFound } from '../../lib/errors';
import type { AuthUser } from '../../middleware/auth';

export type Me = Pick<AuthUser, 'id' | 'bankId' | 'role' | 'unitId'>;

// ------------------------------------------------------------------ settings

export interface PeopleSettings {
  attendanceMethods: AttendanceMethod[];
  workDays: number[];
  workStart: string;
  workEnd: string;
  lateAfterMinutes: number;
  officeRadiusM: number;
  leaveApproval: 'manager' | 'manager_then_hr';
  hrUserId: string | null;
  profileVisibility: 'managers' | 'everyone';
  holidays: string[];
}

const hhmm = (t: any) => String(t ?? '').slice(0, 5);
const day = (d: any) => (d instanceof Date ? d.toISOString().slice(0, 10) : String(d).slice(0, 10));

export async function settingsOf(trx: Trx, bankId: string): Promise<PeopleSettings> {
  const r = await trx('people_settings').where('bank_id', bankId).first();
  return {
    attendanceMethods: (r?.attendanceMethods ?? ['phone', 'supervisor']) as AttendanceMethod[],
    workDays: (r?.workDays ?? [1, 2, 3, 4, 5]).map(Number),
    workStart: hhmm(r?.workStart ?? '08:30'),
    workEnd: hhmm(r?.workEnd ?? '17:30'),
    lateAfterMinutes: r?.lateAfterMinutes ?? 15,
    officeRadiusM: r?.officeRadiusM ?? 300,
    leaveApproval: r?.leaveApproval ?? 'manager',
    hrUserId: r?.hrUserId ?? null,
    profileVisibility: r?.profileVisibility ?? 'managers',
    holidays: (r?.holidays ?? []).map(day),
  };
}

/** The organisation's leave types; the first time, the starting set for its kind of organisation is added. */
export async function leaveTypesOf(trx: Trx, bankId: string, all = false) {
  let rows = await trx('leave_types')
    .where('bank_id', bankId)
    .orderBy([{ column: 'sort_order' }, { column: 'name' }]);
  if (!rows.length) {
    const b = await trx('banks').where('id', bankId).first('org_type');
    const defs = DEFAULT_LEAVE_TYPES[(b?.orgType ?? 'bank') as OrgType];
    await trx('leave_types')
      .insert(
        defs.map((d, i) => ({
          bank_id: bankId,
          name: d.name,
          days_per_year: d.days,
          extra_every_2_years: d.extraEvery2Years ?? 0,
          paid: d.paid,
          needs_document: d.needsDocument ?? false,
          sort_order: i,
        })),
      )
      .onConflict()
      .ignore();
    rows = await trx('leave_types').where('bank_id', bankId).orderBy('sort_order');
  }
  return rows
    .filter((r: any) => !r.archivedAt && (all || r.active))
    .map((r: any) => ({
      id: r.id,
      name: r.name,
      description: r.description ?? null,
      daysPerYear: r.daysPerYear === null ? null : Number(r.daysPerYear),
      extraEvery2Years: Number(r.extraEvery2Years ?? 0),
      paid: r.paid,
      needsDocument: r.needsDocument,
      active: r.active,
    }));
}

export interface SettingsInput extends Partial<Omit<PeopleSettings, 'holidays'>> {
  holidays?: string[] | undefined;
  leaveTypes?:
    | {
        id?: string | undefined;
        name: string;
        description?: string | null | undefined;
        remove?: boolean | undefined;
        daysPerYear: number | null;
        extraEvery2Years?: number | undefined;
        paid?: boolean | undefined;
        needsDocument?: boolean | undefined;
        active?: boolean | undefined;
      }[]
    | undefined;
}

/** Database work for GET /people/settings (also for the Super Admin, for one organisation). */
export const getSettings = (ctx: Ctx, bankId: string) =>
  withCtx(ctx, async (trx) => {
    const title = await titleOf(trx, bankId);
    const admins = await trx('users').where({ bank_id: bankId, status: 'active' }).orderBy('full_name').select('id', 'full_name', 'role_key', 'position_id');
    return {
      ...(await settingsOf(trx, bankId)),
      leaveTypes: await leaveTypesOf(trx, bankId, true),
      // People who can be chosen as the HR approver.
      people: admins.map((u: any) => ({ id: u.id, name: u.fullName, title: title(u) })),
      units: (await trx('org_units').where({ bank_id: bankId, is_active: true }).orderBy('path').select('id', 'name', 'level', 'latitude', 'longitude')).map(
        (u: any) => ({
          id: u.id,
          name: u.name,
          level: u.level,
          latitude: u.latitude,
          longitude: u.longitude,
        }),
      ),
    };
  });

/** Database work for PUT /people/settings. */
export const saveSettings = (ctx: Ctx, bankId: string, b: SettingsInput, req?: Request) =>
  withCtx(ctx, async (trx) => {
    const before = await settingsOf(trx, bankId);
    let { leaveTypes, ...s } = b;
    if (s.hrUserId) {
      const u = await trx('users').where({ id: s.hrUserId, bank_id: bankId, status: 'active' }).first('id');
      if (!u) throw new AppError('VALIDATION_ERROR', 'Choose an active person of this organisation', { hrUserId: 'Not found' });
    }
    const map: Record<string, string> = {
      attendanceMethods: 'attendance_methods',
      workDays: 'work_days',
      workStart: 'work_start',
      workEnd: 'work_end',
      lateAfterMinutes: 'late_after_minutes',
      officeRadiusM: 'office_radius_m',
      leaveApproval: 'leave_approval',
      hrUserId: 'hr_user_id',
      profileVisibility: 'profile_visibility',
      holidays: 'holidays',
    };
    const cols: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(s)) if (v !== undefined && map[k]) cols[map[k]!] = v;
    if (Object.keys(cols).length) {
      await trx('people_settings')
        .insert({ bank_id: bankId, ...cols })
        .onConflict('bank_id')
        .merge({ ...cols, updated_at: trx.fn.now() });
    }
    if (leaveTypes) {
      await leaveTypesOf(trx, bankId, true);
      // Removed ones: deleted, or archived when requests or balances use them.
      for (const t of leaveTypes.filter((t) => t.id && t.remove))
        await removeItem(trx, 'leave_types', bankId, t.id!, [
          ['leave_requests', 'leave_type_id'],
          ['leave_adjustments', 'leave_type_id'],
        ]);
      leaveTypes = leaveTypes.filter((t) => !t.remove);
      for (const [i, t] of leaveTypes.entries()) {
        const row = {
          name: t.name,
          description: t.description ?? null,
          days_per_year: t.daysPerYear,
          extra_every_2_years: t.extraEvery2Years ?? 0,
          paid: t.paid ?? true,
          needs_document: t.needsDocument ?? false,
          active: t.active ?? true,
          sort_order: i,
        };
        if (t.id) await trx('leave_types').where({ id: t.id, bank_id: bankId }).update(row);
        else {
          const same = await trx('leave_types').where('bank_id', bankId).whereNull('archived_at').whereRaw('lower(name) = lower(?)', [t.name]).first('id');
          if (same) await trx('leave_types').where('id', same.id).update(row);
          else await trx('leave_types').insert({ bank_id: bankId, ...row });
        }
      }
      // Types left out of the list are switched off, not deleted: past requests keep their type.
      const keep = new Set(leaveTypes.filter((t) => t.id).map((t) => t.id));
      const named = new Set(leaveTypes.map((t) => t.name.toLowerCase()));
      const all = await trx('leave_types').where('bank_id', bankId).whereNull('archived_at').select('id', 'name');
      const off = all.filter((r: any) => !keep.has(r.id) && !named.has(String(r.name).toLowerCase())).map((r: any) => r.id);
      if (off.length) await trx('leave_types').whereIn('id', off).update({ active: false });
    }
    const after = await settingsOf(trx, bankId);
    await audit(trx, ctx, 'update', 'people_settings', bankId, { before, after: { ...after, leaveTypes: leaveTypes?.length }, req, bankId });
    return { ...after, leaveTypes: await leaveTypesOf(trx, bankId, true) };
  });

/** Database work for PUT /people/units/:id/location: where an office is (to check "at the office"). */
export const setUnitLocation = (ctx: Ctx, me: Me, unitId: string, loc: { latitude: number | null; longitude: number | null }, req?: Request) =>
  withCtx(ctx, async (trx) => {
    const u = await trx('org_units').where({ id: unitId, bank_id: me.bankId }).first('id', 'name');
    if (!u) throw notFound('Office');
    const isHead = HEADS.includes(me.role) && me.unitId === unitId;
    if (me.role !== 'bank_admin' && !isHead) throw forbidden('Only the admin or the head of this office can set its location');
    await trx('org_units').where('id', unitId).update({ latitude: loc.latitude, longitude: loc.longitude, updated_at: trx.fn.now() });
    await audit(trx, ctx, 'update', 'org_units', unitId, { after: { location: loc.latitude !== null }, req });
    return { id: unitId, ...loc };
  });

// ------------------------------------------------------------------ who manages whom

/** Positions that lead an office and its people. */
export const HEADS: RoleKey[] = ['regional_director', 'area_manager', 'branch_manager'];
const RANK: Partial<Record<RoleKey, number>> = { regional_director: 1, area_manager: 2, branch_manager: 3 };

export interface Person {
  id: string;
  name: string;
  role: RoleKey;
  positionId: string | null;
  unitId: string | null;
  unitName: string | null;
  email: string | null;
  phone: string | null;
  managerId: string | null;
}

export interface OrgIndex {
  people: Map<string, Person>;
  /** Each person's direct manager: the one set on the profile, otherwise the head of their office (or of the office above). */
  managerOf(id: string): string | null;
  /** People whose direct manager is this person, and for heads everyone in their part of the structure. */
  teamOf(id: string): string[];
  title(u: any): string;
}

export async function orgIndex(trx: Trx, bankId: string): Promise<OrgIndex> {
  const users = await trx('users as u')
    .leftJoin('org_units as o', 'o.id', 'u.org_unit_id')
    .leftJoin('employee_profiles as p', 'p.user_id', 'u.id')
    .where({ 'u.bank_id': bankId, 'u.status': 'active' })
    .select('u.id', 'u.full_name', 'u.role_key', 'u.position_id', 'u.org_unit_id', 'u.email', 'u.phone', 'o.name as unit_name', 'p.manager_id');
  const units = await trx('org_units').where('bank_id', bankId).select('id', 'parent_id', 'path');
  const parent = new Map(units.map((u: any) => [u.id, u.parentId as string | null]));
  const path = new Map(units.map((u: any) => [u.id, String(u.path)]));
  const people = new Map<string, Person>(
    users.map((u: any) => [
      u.id,
      {
        id: u.id,
        name: u.fullName,
        role: u.roleKey,
        positionId: u.positionId,
        unitId: u.orgUnitId,
        unitName: u.unitName,
        email: u.email,
        phone: u.phone,
        managerId: u.managerId,
      },
    ]),
  );
  const headsIn = new Map<string, Person[]>();
  for (const p of people.values())
    if (HEADS.includes(p.role) && p.unitId)
      headsIn.set(
        p.unitId,
        [...(headsIn.get(p.unitId) ?? []), p].sort((a, b) => (RANK[a.role] ?? 9) - (RANK[b.role] ?? 9)),
      );
  const cache = new Map<string, string | null>();
  const managerOf = (id: string): string | null => {
    if (cache.has(id)) return cache.get(id)!;
    const p = people.get(id);
    let m: string | null = null;
    if (p?.managerId && people.has(p.managerId) && p.managerId !== id) m = p.managerId;
    else if (p?.unitId && p.role !== 'bank_admin') {
      // A head is managed by the head of the office above; everyone else by the head of their own office.
      let unit: string | null = HEADS.includes(p.role) ? (parent.get(p.unitId) ?? null) : p.unitId;
      while (unit && !m) {
        const h = (headsIn.get(unit) ?? []).find((x) => x.id !== id && (RANK[x.role] ?? 9) <= (RANK[p.role] ?? 9));
        if (h) m = h.id;
        unit = parent.get(unit) ?? null;
      }
    }
    cache.set(id, m);
    return m;
  };
  const teamOf = (id: string) => {
    const me = people.get(id);
    const out = new Set<string>();
    for (const p of people.values()) if (p.id !== id && managerOf(p.id) === id) out.add(p.id);
    if (me && HEADS.includes(me.role) && me.unitId) {
      const mine = path.get(me.unitId)!;
      for (const p of people.values()) if (p.id !== id && p.unitId && p.role !== 'bank_admin' && (path.get(p.unitId) ?? '').startsWith(mine)) out.add(p.id);
    }
    return [...out];
  };
  return { people, managerOf, teamOf, title: await titleOf(trx, bankId) };
}

/** May this person see that person's profile? */
export async function canSee(trx: Trx, org: OrgIndex, s: PeopleSettings, me: Me, targetId: string) {
  if (me.id === targetId || me.role === 'bank_admin' || me.id === s.hrUserId) return true;
  if (s.profileVisibility === 'everyone') return org.people.has(targetId);
  return org.teamOf(me.id).includes(targetId) || org.managerOf(targetId) === me.id;
}

// ------------------------------------------------------------------ profiles

function personDto(org: OrgIndex, p: Person, profile: any, full: boolean) {
  const mgr = org.managerOf(p.id);
  const m = mgr ? org.people.get(mgr) : null;
  return {
    id: p.id,
    name: p.name,
    title: org.title({ roleKey: p.role, positionId: p.positionId }),
    role: p.role,
    office: p.unitName,
    unitId: p.unitId,
    email: p.email,
    phone: p.phone,
    managerId: mgr,
    managerName: m?.name ?? null,
    managerTitle: m ? org.title({ roleKey: m.role, positionId: m.positionId }) : null,
    managerSetByHand: !!profile?.managerId,
    ...(full
      ? {
          employeeNo: profile?.employeeNo ?? null,
          startDate: profile?.startDate ? day(profile.startDate) : null,
          workPhone: profile?.workPhone ?? null,
          emergencyName: profile?.emergencyName ?? null,
          emergencyPhone: profile?.emergencyPhone ?? null,
          note: profile?.note ?? null,
        }
      : {}),
  };
}

/** Database work for GET /people: the people this person may see. */
export const list = (ctx: Ctx, me: Me, q?: string) =>
  withCtx(ctx, async (trx) => {
    const org = await orgIndex(trx, me.bankId!);
    const s = await settingsOf(trx, me.bankId!);
    const profiles = new Map((await trx('employee_profiles').where('bank_id', me.bankId).select('*')).map((p: any) => [p.userId, p]));
    const out = [];
    const text = q?.trim().toLowerCase();
    for (const p of org.people.values()) {
      if (p.role === 'bank_admin' && me.role !== 'bank_admin') continue;
      if (!(await canSee(trx, org, s, me, p.id))) continue;
      const d = personDto(org, p, profiles.get(p.id), false);
      if (text && !`${d.name} ${d.title} ${d.office ?? ''} ${profiles.get(p.id)?.employeeNo ?? ''}`.toLowerCase().includes(text)) continue;
      out.push(d);
    }
    return out.sort((a, b) => a.name.localeCompare(b.name));
  });

/** Database work for GET /people/:id. */
export const get = (ctx: Ctx, me: Me, id: string) =>
  withCtx(ctx, async (trx) => {
    const org = await orgIndex(trx, me.bankId!);
    const s = await settingsOf(trx, me.bankId!);
    const p = org.people.get(id);
    if (!p || !(await canSee(trx, org, s, me, id))) throw notFound('Person');
    const profile = await trx('employee_profiles').where('user_id', id).first();
    const full = me.id === id || me.role === 'bank_admin' || me.id === s.hrUserId || org.managerOf(id) === me.id || org.teamOf(me.id).includes(id);
    return { ...personDto(org, p, profile, full), canEdit: me.role === 'bank_admin' || me.id === s.hrUserId, canEditOwn: me.id === id };
  });

export interface ProfileInput {
  employeeNo?: string | null | undefined;
  managerId?: string | null | undefined;
  startDate?: string | null | undefined;
  workPhone?: string | null | undefined;
  emergencyName?: string | null | undefined;
  emergencyPhone?: string | null | undefined;
  note?: string | null | undefined;
}

/** Database work for PATCH /people/:id. The admin (or HR) changes everything; each person their own phone and emergency contact. */
export const update = (ctx: Ctx, me: Me, id: string, b: ProfileInput, req?: Request) =>
  withCtx(ctx, async (trx) => {
    const s = await settingsOf(trx, me.bankId!);
    const admin = me.role === 'bank_admin' || me.id === s.hrUserId;
    if (!admin && me.id !== id) throw forbidden();
    const org = await orgIndex(trx, me.bankId!);
    if (!org.people.has(id)) throw notFound('Person');
    const own = { workPhone: b.workPhone, emergencyName: b.emergencyName, emergencyPhone: b.emergencyPhone };
    const fields = admin ? b : own;
    if (admin && b.managerId) {
      if (b.managerId === id) throw new AppError('VALIDATION_ERROR', 'A person cannot manage themselves', { managerId: 'Choose another person' });
      if (!org.people.has(b.managerId)) throw new AppError('VALIDATION_ERROR', 'Choose an active person', { managerId: 'Not found' });
      // No circles: the new manager may not be managed (directly or further up) by this person.
      let up: string | null = b.managerId;
      for (let i = 0; up && i < 30; i++) {
        if (up === id) throw new AppError('VALIDATION_ERROR', 'This would make a circle of managers', { managerId: 'Choose another person' });
        up = org.managerOf(up);
      }
    }
    const map: Record<string, string> = {
      employeeNo: 'employee_no',
      managerId: 'manager_id',
      startDate: 'start_date',
      workPhone: 'work_phone',
      emergencyName: 'emergency_name',
      emergencyPhone: 'emergency_phone',
      note: 'note',
    };
    const cols: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(fields)) if (v !== undefined && map[k]) cols[map[k]!] = v === '' ? null : v;
    try {
      await trx('employee_profiles')
        .insert({ user_id: id, bank_id: me.bankId, ...cols })
        .onConflict('user_id')
        .merge({ ...cols, updated_at: trx.fn.now() });
    } catch (e: any) {
      if (e?.code === '23505') throw new AppError('VALIDATION_ERROR', 'Another person has this employee number', { employeeNo: 'Already used' });
      throw e;
    }
    // Contact details and the emergency contact are personal: the audit records which fields changed, not the values.
    await audit(trx, ctx, 'update', 'employee_profiles', id, { after: { fields: Object.keys(cols) }, req });
    return { id };
  });
