// Model: attendance. Each organisation chooses how it is recorded: check in on the phone, on the phone at the office
// (the phone's location is compared with the office's), marked by the supervisor, or imported from a fingerprint machine.
import { workingDays, type AttendanceMethod, type AttendanceStatus } from '@blp/shared';
import ExcelJS from 'exceljs';
import type { Request } from 'express';
import { withCtx, type Ctx, type Trx } from '../../db/knex';
import { audit } from '../../lib/audit';
import { bankTimezone } from '../../lib/bank';
import { addDays, todayIn } from '../../lib/dates';
import { AppError, forbidden, notFound } from '../../lib/errors';
import { awayOn } from './leave.model';
import { orgIndex, settingsOf, type Me, type OrgIndex, type PeopleSettings } from './people.model';

const day = (d: any) => (d instanceof Date ? d.toISOString().slice(0, 10) : String(d).slice(0, 10));

/** Metres between two points on the earth. */
export function distanceM(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const R = 6371000;
  const rad = (x: number) => (x * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return Math.round(2 * R * Math.asin(Math.sqrt(h)));
}

/** Minutes since midnight of a moment, in the organisation's time zone. */
function minutesOf(d: Date, tz: string) {
  const [h, m] = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(d).split(':').map(Number);
  return h! * 60 + m!;
}
const toMin = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
const isLate = (s: PeopleSettings, at: Date, tz: string) => minutesOf(at, tz) > toMin(s.workStart) + s.lateAfterMinutes;

/** Database work for POST /people/attendance/check-in. */
export const checkIn = (
  ctx: Ctx,
  me: Me,
  b: { latitude?: number | undefined; longitude?: number | undefined; accuracy?: number | undefined; field?: boolean | undefined },
  req?: Request,
) =>
  withCtx(ctx, async (trx) => {
    const s = await settingsOf(trx, me.bankId!);
    const phone = s.attendanceMethods.includes('phone');
    const located = s.attendanceMethods.includes('phone_location');
    if (!phone && !located) throw new AppError('FORBIDDEN', 'Your organisation does not record attendance on the phone');
    const tz = await bankTimezone(trx, me.bankId);
    const today = todayIn(tz);
    const now = new Date();
    const existing = await trx('attendance').where({ user_id: me.id, work_date: today }).first();
    if (existing?.checkIn) throw new AppError('CONFLICT', 'You already checked in today');
    let distance: number | null = null;
    let atOffice: boolean | null = null;
    let method: AttendanceMethod = 'phone';
    if (located) {
      method = 'phone_location';
      if (b.latitude === undefined || b.longitude === undefined) {
        if (!phone) throw new AppError('VALIDATION_ERROR', 'Allow the app to use your location to check in at the office');
      } else {
        const unit = me.unitId ? await trx('org_units').where('id', me.unitId).first('latitude', 'longitude', 'name') : null;
        if (unit?.latitude != null && unit?.longitude != null) {
          distance = distanceM({ lat: b.latitude, lng: b.longitude }, { lat: unit.latitude, lng: unit.longitude });
          // Phone locations can be off by the accuracy the phone reports; allow for it.
          atOffice = distance <= s.officeRadiusM + Math.min(200, Math.max(0, b.accuracy ?? 0));
          if (!atOffice && !phone && !b.field)
            throw new AppError(
              'VALIDATION_ERROR',
              `You seem to be ${distance > 1000 ? `${(distance / 1000).toFixed(1)} km` : `${distance} m`} from ${unit.name}. Check in at the office, or choose "Field work".`,
            );
        }
      }
    }
    const status: AttendanceStatus = b.field ? 'field' : isLate(s, now, tz) ? 'late' : 'present';
    const row = {
      bank_id: me.bankId,
      user_id: me.id,
      work_date: today,
      check_in: now,
      status,
      method,
      distance_m: distance,
      at_office: atOffice,
      updated_at: trx.fn.now(),
    };
    if (existing) await trx('attendance').where('id', existing.id).update(row);
    else await trx('attendance').insert(row);
    // Only whether the person was at the office is kept, never the location itself.
    await audit(trx, ctx, 'check_in', 'attendance', me.id, { after: { status, method, atOffice }, req });
    return { status, checkIn: now, atOffice, distanceM: distance };
  });

/** Database work for POST /people/attendance/check-out. */
export const checkOut = (ctx: Ctx, me: Me) =>
  withCtx(ctx, async (trx) => {
    const today = todayIn(await bankTimezone(trx, me.bankId));
    const r = await trx('attendance').where({ user_id: me.id, work_date: today }).first();
    if (!r?.checkIn) throw new AppError('CONFLICT', 'Check in first');
    if (r.checkOut) throw new AppError('CONFLICT', 'You already checked out today');
    const now = new Date();
    await trx('attendance').where('id', r.id).update({ check_out: now, updated_at: trx.fn.now() });
    return { checkOut: now };
  });

/** People whose attendance this person may see and mark: their team; the admin and HR see everyone. */
function scopeOf(org: OrgIndex, s: PeopleSettings, me: Me) {
  if (me.role === 'bank_admin' || me.id === s.hrUserId) return [...org.people.values()].filter((p) => p.role !== 'bank_admin').map((p) => p.id);
  return org.teamOf(me.id);
}

type DayRow = {
  userId: string;
  name: string;
  title: string;
  office: string | null;
  status: AttendanceStatus | 'not_in';
  checkIn: Date | null;
  checkOut: Date | null;
  atOffice: boolean | null;
  leaveType?: string;
  note: string | null;
  method: string | null;
};

/** Database work for GET /people/attendance/day: who is in, late, away or not yet in (for a manager's team). */
export const dayView = (ctx: Ctx, me: Me, date?: string) =>
  withCtx(ctx, async (trx) => {
    const s = await settingsOf(trx, me.bankId!);
    const org = await orgIndex(trx, me.bankId!);
    const tz = await bankTimezone(trx, me.bankId);
    const d = date ?? todayIn(tz);
    const ids = scopeOf(org, s, me);
    const recs = new Map(ids.length ? (await trx('attendance').whereIn('user_id', ids).where('work_date', d)).map((r: any) => [r.userId, r]) : []);
    const away = await awayOn(trx, me.bankId!, ids, d);
    const rows: DayRow[] = ids.map((id) => {
      const p = org.people.get(id)!;
      const r: any = recs.get(id);
      const leaveType = away.get(id);
      return {
        userId: id,
        name: p.name,
        title: org.title({ roleKey: p.role, positionId: p.positionId }),
        office: p.unitName,
        status: (r?.status as AttendanceStatus) ?? (leaveType ? 'leave' : 'not_in'),
        checkIn: r?.checkIn ?? null,
        checkOut: r?.checkOut ?? null,
        atOffice: r?.atOffice ?? null,
        ...(leaveType ? { leaveType } : {}),
        note: r?.note ?? null,
        method: r?.method ?? null,
      };
    });
    const count = (st: string) => rows.filter((r) => r.status === st).length;
    const isWorkDay = workingDays(d, d, s.workDays, s.holidays) === 1;
    return {
      date: d,
      isWorkDay,
      methods: s.attendanceMethods,
      canMark: s.attendanceMethods.includes('supervisor') && ids.length > 0,
      summary: {
        total: rows.length,
        present: count('present') + count('field'),
        late: count('late'),
        leave: count('leave'),
        absent: count('absent'),
        notIn: count('not_in'),
      },
      rows: rows.sort((a, b) => a.name.localeCompare(b.name)),
    };
  });

/** Database work for GET /people/attendance/mine: my day and my month. */
export const mineView = (ctx: Ctx, me: Me) =>
  withCtx(ctx, async (trx) => {
    const s = await settingsOf(trx, me.bankId!);
    const tz = await bankTimezone(trx, me.bankId);
    const today = todayIn(tz);
    const r = await trx('attendance').where({ user_id: me.id, work_date: today }).first();
    const first = `${today.slice(0, 8)}01`;
    const month = await trx('attendance').where('user_id', me.id).whereBetween('work_date', [first, today]).select('status');
    const c = (st: string) => month.filter((m: any) => m.status === st).length;
    return {
      today,
      methods: s.attendanceMethods,
      workStart: s.workStart,
      workEnd: s.workEnd,
      record: r ? { status: r.status, checkIn: r.checkIn, checkOut: r.checkOut, atOffice: r.atOffice, method: r.method } : null,
      month: {
        workDays: workingDays(first, today, s.workDays, s.holidays),
        present: c('present') + c('field'),
        late: c('late'),
        absent: c('absent'),
        leave: c('leave'),
      },
    };
  });

/** Database work for PUT /people/attendance/mark: the supervisor (or HR, or the admin) marks a person for a day. */
export const mark = (ctx: Ctx, me: Me, b: { userId: string; date: string; status: AttendanceStatus; note?: string | null | undefined }, req?: Request) =>
  withCtx(ctx, async (trx) => {
    const s = await settingsOf(trx, me.bankId!);
    const admin = me.role === 'bank_admin' || me.id === s.hrUserId;
    if (!s.attendanceMethods.includes('supervisor') && !admin) throw new AppError('FORBIDDEN', 'Your organisation does not let supervisors mark attendance');
    const org = await orgIndex(trx, me.bankId!);
    if (!scopeOf(org, s, me).includes(b.userId)) throw notFound('Person');
    const today = todayIn(await bankTimezone(trx, me.bankId));
    if (b.date > today) throw new AppError('VALIDATION_ERROR', 'Attendance cannot be marked for a future day');
    if (b.date < addDays(today, -31) && !admin) throw new AppError('VALIDATION_ERROR', 'Only HR can change attendance older than a month');
    await trx('attendance')
      .insert({ bank_id: me.bankId, user_id: b.userId, work_date: b.date, status: b.status, method: 'supervisor', marked_by: me.id, note: b.note ?? null })
      .onConflict(['user_id', 'work_date'])
      .merge({ status: b.status, marked_by: me.id, note: b.note ?? null, updated_at: trx.fn.now() });
    await audit(trx, ctx, 'mark', 'attendance', b.userId, { after: { date: b.date, status: b.status }, req });
    return { userId: b.userId, date: b.date, status: b.status };
  });

/**
 * Database work for POST /people/attendance/import: rows from a fingerprint or card machine's export (CSV).
 * Columns: employee number, date, time in, time out (other columns are ignored). The first row may be a header.
 */
export const importCsv = (ctx: Ctx, me: Me, csv: string, req?: Request) =>
  withCtx(ctx, async (trx) => {
    const s = await settingsOf(trx, me.bankId!);
    if (me.role !== 'bank_admin' && me.id !== s.hrUserId) throw forbidden('Only HR or the admin can import attendance');
    if (!s.attendanceMethods.includes('device_import')) throw new AppError('FORBIDDEN', 'Switch on "Import from a machine" in the attendance settings first');
    const tz = await bankTimezone(trx, me.bankId);
    const byNo = new Map(
      (await trx('employee_profiles').where('bank_id', me.bankId).whereNotNull('employee_no').select('user_id', 'employee_no')).map((r: any) => [
        String(r.employeeNo).trim().toLowerCase(),
        r.userId,
      ]),
    );
    const lines = csv
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    let imported = 0;
    const problems: string[] = [];
    for (const [i, line] of lines.entries()) {
      const cells = line.split(/[,;\t]/).map((c) => c.trim().replace(/^"|"$/g, ''));
      if (i === 0 && !/\d/.test(cells[1] ?? '')) continue; // header
      const [no, date, tin, tout] = cells;
      const userId = byNo.get(String(no ?? '').toLowerCase());
      const iso = normaliseDate(date ?? '');
      if (!userId) {
        problems.push(`Line ${i + 1}: no person with employee number ${no}`);
        continue;
      }
      if (!iso) {
        problems.push(`Line ${i + 1}: date not understood (${date})`);
        continue;
      }
      const at = (t?: string) => (t && /^\d{1,2}:\d{2}/.test(t) ? zoned(iso, t.padStart(5, '0'), tz) : null);
      const cin = at(tin);
      const cout = at(tout);
      const status: AttendanceStatus = cin ? (isLate(s, cin, tz) ? 'late' : 'present') : 'absent';
      await trx('attendance')
        .insert({ bank_id: me.bankId, user_id: userId, work_date: iso, check_in: cin, check_out: cout, status, method: 'device_import', marked_by: me.id })
        .onConflict(['user_id', 'work_date'])
        .merge({ check_in: cin, check_out: cout, status, method: 'device_import', marked_by: me.id, updated_at: trx.fn.now() });
      imported++;
    }
    await audit(trx, ctx, 'import', 'attendance', null, { after: { imported, problems: problems.length }, req });
    return { imported, problems: problems.slice(0, 30) };
  });

function normaliseDate(d: string): string | null {
  let m = d.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return `${m[1]}-${m[2]!.padStart(2, '0')}-${m[3]!.padStart(2, '0')}`;
  m = d.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})/); // day/month/year, as most machines in Ethiopia export
  if (m) return `${m[3]}-${m[2]!.padStart(2, '0')}-${m[1]!.padStart(2, '0')}`;
  return null;
}

/** A date and a local clock time in the organisation's time zone, as a moment. */
function zoned(date: string, hhmm: string, tz: string): Date {
  const guess = new Date(`${date}T${hhmm}:00Z`);
  const local = minutesOf(guess, tz);
  const want = toMin(hhmm);
  let diff = local - want;
  if (diff > 720) diff -= 1440;
  if (diff < -720) diff += 1440;
  return new Date(guess.getTime() - diff * 60_000);
}

/** One month for a team: days present, late, absent, on leave, per person. */
async function monthData(trx: Trx, me: Me, month: string) {
  const s = await settingsOf(trx, me.bankId!);
  const org = await orgIndex(trx, me.bankId!);
  const tz = await bankTimezone(trx, me.bankId);
  const today = todayIn(tz);
  const first = `${month}-01`;
  const [y, mo] = month.split('-').map(Number);
  const lastDay = new Date(Date.UTC(y!, mo!, 0)).toISOString().slice(0, 10);
  const upTo = lastDay < today ? lastDay : today;
  const ids = [...new Set([...scopeOf(org, s, me), me.id])].filter((id) => org.people.has(id));
  const recs = ids.length
    ? await trx('attendance').whereIn('user_id', ids).whereBetween('work_date', [first, lastDay]).select('user_id', 'status', 'work_date')
    : [];
  const leaves = ids.length
    ? await trx('leave_requests')
        .whereIn('user_id', ids)
        .where('status', 'approved')
        .where('start_date', '<=', lastDay)
        .where('end_date', '>=', first)
        .select('user_id', 'start_date', 'end_date')
    : [];
  const due = upTo >= first ? workingDays(first, upTo, s.workDays, s.holidays) : 0;
  const rows = ids.map((id) => {
    const p = org.people.get(id)!;
    const mine = recs.filter((r: any) => r.userId === id);
    const c = (st: string) => mine.filter((r: any) => r.status === st).length;
    const leaveDays = leaves
      .filter((l: any) => l.userId === id)
      .reduce((a: number, l: any) => {
        const from = day(l.startDate) > first ? day(l.startDate) : first;
        const to = day(l.endDate) < upTo ? day(l.endDate) : upTo;
        return a + (to >= from ? workingDays(from, to, s.workDays, s.holidays) : 0);
      }, 0);
    const present = c('present') + c('field');
    const late = c('late');
    const leave = Math.max(leaveDays, c('leave'));
    const recorded = present + late + leave + c('absent') + c('holiday');
    return {
      userId: id,
      name: p.name,
      title: org.title({ roleKey: p.role, positionId: p.positionId }),
      office: p.unitName,
      present,
      late,
      leave,
      absent: c('absent'),
      // Working days with nothing recorded (not counted as absent: attendance may have started later, or not be kept for everyone).
      noRecord: Math.max(0, due - recorded),
    };
  });
  return { month, workDays: due, rows: rows.sort((a, b) => a.name.localeCompare(b.name)) };
}

/** Database work for GET /people/attendance/month?month=YYYY-MM. */
export const month = (ctx: Ctx, me: Me, m: string) => withCtx(ctx, (trx) => monthData(trx, me, m));

/** The month as an Excel timesheet. */
export const monthXlsx = (ctx: Ctx, me: Me, m: string) =>
  withCtx(ctx, async (trx) => {
    const d = await monthData(trx, me, m);
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet(`Attendance ${m}`);
    ws.columns = [
      { header: 'Name', key: 'name', width: 28 },
      { header: 'Position', key: 'title', width: 24 },
      { header: 'Office', key: 'office', width: 24 },
      { header: 'Present', key: 'present', width: 10 },
      { header: 'Late', key: 'late', width: 8 },
      { header: 'On leave', key: 'leave', width: 10 },
      { header: 'Absent', key: 'absent', width: 10 },
      { header: 'No record', key: 'noRecord', width: 11 },
    ];
    ws.getRow(1).font = { bold: true };
    d.rows.forEach((r) => ws.addRow(r));
    ws.addRow({});
    ws.addRow({ name: `Working days so far: ${d.workDays}` });
    return Buffer.from(await wb.xlsx.writeBuffer());
  });
