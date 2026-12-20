// Model: data access for visitors and reception: queries, columns, types and data rules. Controllers call these.
import {
  DEFAULT_CASE_TYPES,
  DEFAULT_VISITOR_SMS,
  VISIT_OPEN,
  englishDateText,
  ethiopianDateText,
  fillTemplate,
  hasPermission,
  type OrgType,
  type RoleKey,
  type VisitStatus,
} from '@blp/shared';
import type { Request } from 'express';
import { systemCtx, withCtx, type Ctx, type Trx } from '../../db/knex';
import { removeItem } from '../../lib/listItems';
import { audit } from '../../lib/audit';
import { bankTimezone, titleOf } from '../../lib/bank';
import { addDays, dayBounds, todayIn } from '../../lib/dates';
import { AppError, forbidden, notFound } from '../../lib/errors';
import { enqueue } from '../../lib/jobs';
import { visibleUnitIds } from '../../lib/scope';
import type { AuthUser } from '../../middleware/auth';
import { notify } from '../notifications/notifications.model';
import type { SettingsInput } from './visitors.schema';

type Me = Pick<AuthUser, 'id' | 'bankId' | 'role' | 'unitId'>;

// ------------------------------------------------------------------ settings

export interface VisitorSettings {
  gateDevice: 'phone' | 'tablet' | 'both';
  receptionCanBook: boolean;
  smsAppointment: boolean;
  smsQueue: boolean;
  smsCallIn: boolean;
  smsLanguage: 'en' | 'am' | 'both';
  smsTemplateEn: string;
  smsTemplateAm: string;
  retentionDays: number;
}

export async function settingsOf(trx: Trx, bankId: string): Promise<VisitorSettings> {
  const r = await trx('visitor_settings').where('bank_id', bankId).first();
  return {
    gateDevice: r?.gateDevice ?? 'both',
    receptionCanBook: r?.receptionCanBook ?? false,
    smsAppointment: r?.smsAppointment ?? true,
    smsQueue: r?.smsQueue ?? false,
    smsCallIn: r?.smsCallIn ?? false,
    smsLanguage: r?.smsLanguage ?? 'am',
    smsTemplateEn: r?.smsTemplateEn || DEFAULT_VISITOR_SMS.en,
    smsTemplateAm: r?.smsTemplateAm || DEFAULT_VISITOR_SMS.am,
    retentionDays: r?.retentionDays ?? 90,
  };
}

/** The organisation's case types; the first time, the defaults for its kind of organisation are added. */
export async function caseTypesOf(trx: Trx, bankId: string, all = false) {
  let rows = await trx('visitor_case_types')
    .where('bank_id', bankId)
    .orderBy([{ column: 'sort_order' }, { column: 'name' }]);
  if (!rows.length) {
    const b = await trx('banks').where('id', bankId).first('org_type');
    const names = DEFAULT_CASE_TYPES[(b?.orgType ?? 'bank') as OrgType];
    await trx('visitor_case_types')
      .insert(names.map((name, i) => ({ bank_id: bankId, name, sort_order: i })))
      .onConflict()
      .ignore();
    rows = await trx('visitor_case_types').where('bank_id', bankId).orderBy('sort_order');
  }
  return rows
    .filter((r: any) => !r.archivedAt && (all || r.active))
    .map((r: any) => ({ id: r.id, name: r.name, description: r.description ?? null, active: r.active }));
}

/** Database work for GET /visitors/settings (also used by the Super Admin for one organisation). */
export const getSettings = (ctx: Ctx, bankId: string) =>
  withCtx(ctx, async (trx) => ({ ...(await settingsOf(trx, bankId)), caseTypes: await caseTypesOf(trx, bankId, true) }));

/** Database work for PUT /visitors/settings. */
export const saveSettings = (ctx: Ctx, bankId: string, body: SettingsInput, req?: Request) =>
  withCtx(ctx, async (trx) => {
    const before = await settingsOf(trx, bankId);
    let { caseTypes, ...s } = body;
    const cols: Record<string, unknown> = {};
    const map: Record<string, string> = {
      gateDevice: 'gate_device',
      receptionCanBook: 'reception_can_book',
      smsAppointment: 'sms_appointment',
      smsQueue: 'sms_queue',
      smsCallIn: 'sms_call_in',
      smsLanguage: 'sms_language',
      smsTemplateEn: 'sms_template_en',
      smsTemplateAm: 'sms_template_am',
      retentionDays: 'retention_days',
    };
    for (const [k, v] of Object.entries(s)) if (v !== undefined) cols[map[k]!] = v === '' ? null : v;
    if (Object.keys(cols).length) {
      await trx('visitor_settings')
        .insert({ bank_id: bankId, ...cols })
        .onConflict('bank_id')
        .merge({ ...cols, updated_at: trx.fn.now() });
    }
    if (caseTypes) {
      await caseTypesOf(trx, bankId, true);
      // Removed ones: deleted, or archived when visits or appointments use them.
      for (const c of caseTypes.filter((c) => c.id && c.remove))
        await removeItem(trx, 'visitor_case_types', bankId, c.id!, [
          ['visitor_visits', 'case_type_id'],
          ['appointments', 'case_type_id'],
        ]);
      caseTypes = caseTypes.filter((c) => !c.remove);
      const existing = await trx('visitor_case_types').where('bank_id', bankId).whereNull('archived_at').select('id');
      const keep = new Set(caseTypes.filter((c) => c.id).map((c) => c.id));
      // Case types not in the list are switched off, not deleted: old visits keep their case.
      const off = existing.map((r: any) => r.id).filter((id: string) => !keep.has(id));
      if (off.length) await trx('visitor_case_types').whereIn('id', off).update({ active: false });
      for (const [i, c] of caseTypes.entries()) {
        if (c.id) {
          await trx('visitor_case_types')
            .where({ id: c.id, bank_id: bankId })
            .update({ name: c.name, description: c.description ?? null, active: c.active ?? true, sort_order: i });
        } else {
          const same = await trx('visitor_case_types')
            .where('bank_id', bankId)
            .whereNull('archived_at')
            .whereRaw('lower(name) = lower(?)', [c.name])
            .first('id');
          if (same)
            await trx('visitor_case_types')
              .where('id', same.id)
              .update({ description: c.description ?? null, active: c.active ?? true, sort_order: i });
          else
            await trx('visitor_case_types').insert({
              bank_id: bankId,
              name: c.name,
              description: c.description ?? null,
              sort_order: i,
              active: c.active ?? true,
            });
        }
      }
    }
    const after = await settingsOf(trx, bankId);
    await audit(trx, ctx, 'update', 'visitor_settings', bankId, { before, after: { ...after, caseTypes }, req, bankId });
    return { ...after, caseTypes: await caseTypesOf(trx, bankId, true) };
  });

// ------------------------------------------------------------------ who may do what

/** People who receive visitors, with their title and office. For the gate: in the gate officer's part of the structure. */
async function hostsQuery(trx: Trx, me: Me, ids?: string[]) {
  const title = await titleOf(trx, me.bankId);
  const q = trx('users as u')
    .leftJoin('org_units as o', 'o.id', 'u.org_unit_id')
    .where({ 'u.bank_id': me.bankId, 'u.status': 'active' })
    .orderBy('u.full_name')
    .select('u.id', 'u.full_name', 'u.role_key', 'u.position_id', 'u.org_unit_id', 'o.name as unit_name');
  if (ids) q.whereIn('u.id', ids);
  const rows = (await q).filter((u: any) => hasPermission(u.roleKey as RoleKey, 'visitors.receive'));
  return rows.map((u: any) => ({ id: u.id, name: u.fullName, title: title(u), unitId: u.orgUnitId, office: u.unitName ?? '' }));
}

/** Leaders this person handles visitors for: themselves (if they receive visitors) and the leaders they assist. */
async function handledHostIds(trx: Trx, me: Me): Promise<string[]> {
  const ids = (await trx('assistant_links').where('assistant_id', me.id).select('principal_id')).map((r: any) => r.principalId);
  if (hasPermission(me.role, 'visitors.receive')) ids.push(me.id);
  return [...new Set(ids)];
}

/** Hosts a gate officer may register visitors for: everyone who receives visitors in their unit and below. */
async function gateHosts(trx: Trx, me: Me) {
  const all = await hostsQuery(trx, me);
  if (!me.unitId) return all;
  const units = new Set(await visibleUnitIds(trx, me.unitId));
  return all.filter((h) => h.unitId && units.has(h.unitId));
}

const isGate = (me: Me) => hasPermission(me.role, 'visitors.gate');

/** Who to tell about a visitor for this leader: their assistants, or the leader when nobody assists them. */
async function handlersOf(trx: Trx, hostId: string): Promise<string[]> {
  const a = (await trx('assistant_links').where('principal_id', hostId).select('assistant_id')).map((r: any) => r.assistantId);
  return a.length ? a : [hostId];
}

async function canHandle(trx: Trx, me: Me, hostId: string) {
  return (await handledHostIds(trx, me)).includes(hostId);
}

/** Database work for GET /visitors/hosts: the leaders this person can register or book visitors for. */
export const hosts = (ctx: Ctx, me: Me, all = false) =>
  withCtx(ctx, async (trx) => {
    const handled = await handledHostIds(trx, me);
    // "all": everyone who receives visitors in the organisation, to send a visitor on to the right person.
    const list = all && handled.length ? await hostsQuery(trx, me) : isGate(me) ? await gateHosts(trx, me) : await hostsQuery(trx, me, handled);
    return list.map(({ unitId: _u, ...h }) => h);
  });

/** Database work for GET /visitors/meta: what the app needs for its forms. */
export const meta = (ctx: Ctx, me: Me) =>
  withCtx(ctx, async (trx) => {
    const s = await settingsOf(trx, me.bankId!);
    const handled = await handledHostIds(trx, me);
    return {
      caseTypes: await caseTypesOf(trx, me.bankId!),
      gateDevice: s.gateDevice,
      canBook: handled.length > 0 || (isGate(me) && s.receptionCanBook),
      smsAppointment: s.smsAppointment,
      handlesHosts: handled.length > 0,
      isHost: hasPermission(me.role, 'visitors.receive'),
    };
  });

// ------------------------------------------------------------------ SMS

async function smsFor(trx: Trx, bankId: string, a: { hostId: string; name: string; startsAt: Date; subject: string }) {
  const s = await settingsOf(trx, bankId);
  const tz = await bankTimezone(trx, bankId);
  const bank = await trx('banks').where('id', bankId).first('name', 'short_name');
  const [host] = await hostsQuery(trx, { id: '', bankId, role: 'bank_admin', unitId: null }, [a.hostId]);
  const iso = todayIn(tz, a.startsAt);
  const time = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit' }).format(a.startsAt);
  const base = {
    org: bank?.shortName || bank?.name || '',
    name: a.name,
    host: host?.name ?? '',
    position: host?.title ?? '',
    office: host?.office ?? '',
    time,
    subject: a.subject,
  };
  const en = fillTemplate(s.smsTemplateEn, { ...base, date: englishDateText(iso) });
  const am = fillTemplate(s.smsTemplateAm, { ...base, date: ethiopianDateText(iso) });
  return s.smsLanguage === 'en' ? en : s.smsLanguage === 'am' ? am : `${en}\n${am}`;
}

/** Queue an SMS to a visitor (sent by the worker through the organisation's SMS provider). */
async function queueSms(trx: Trx, bankId: string, phone: string, text: string, visitId: string | null) {
  await enqueue(trx, 'visitor.sms', { bankId, to: phone, text, visitId }, { bankId, maxAttempts: 3 });
}

// ------------------------------------------------------------------ lists

const VISIT_COLS = [
  'v.id',
  'v.host_id',
  'v.appointment_id',
  'v.visit_date',
  'v.name',
  'v.phone',
  'v.case_type_id',
  'c.name as case_type',
  'v.purpose',
  'v.party_size',
  'v.status',
  'v.queue_no',
  'v.arrived_at',
  'v.accepted_at',
  'v.called_at',
  'v.started_at',
  'v.ended_at',
  'v.left_at',
  'v.reason',
  'v.private_note',
  'v.registered_by',
  'r.full_name as registered_by_name',
];

/** One visit as each person may see it: the private note only for the leader. */
function visitDto(v: any, me: Me, hostsById: Map<string, any>) {
  const host = hostsById.get(v.hostId);
  return {
    id: v.id,
    hostId: v.hostId,
    hostName: host?.name ?? '',
    hostTitle: host?.title ?? '',
    appointmentId: v.appointmentId,
    withAppointment: !!v.appointmentId,
    date: v.visitDate,
    name: v.name,
    phone: v.phone,
    caseTypeId: v.caseTypeId,
    caseType: v.caseType,
    purpose: v.purpose,
    partySize: v.partySize,
    status: v.status as VisitStatus,
    queueNo: v.queueNo,
    arrivedAt: v.arrivedAt,
    acceptedAt: v.acceptedAt,
    calledAt: v.calledAt,
    startedAt: v.startedAt,
    endedAt: v.endedAt,
    leftAt: v.leftAt,
    reason: v.reason,
    registeredByName: v.registeredByName,
    note: v.hostId === me.id ? v.privateNote : undefined,
  };
}

function visitsOn(trx: Trx, bankId: string, date: string) {
  return trx('visitor_visits as v')
    .leftJoin('visitor_case_types as c', 'c.id', 'v.case_type_id')
    .leftJoin('users as r', 'r.id', 'v.registered_by')
    .where({ 'v.bank_id': bankId, 'v.visit_date': date })
    .orderBy('v.arrived_at')
    .select(VISIT_COLS);
}

/** Today's appointments that have a visitor, for some leaders. Personal appointments never appear. */
async function visitorAppointments(trx: Trx, bankId: string, hostIds: string[], date: string, tz: string, withTitle: boolean) {
  if (!hostIds.length) return [];
  const { start, end } = dayBounds(date, tz);
  const rows = await trx('appointments as a')
    .leftJoin('visitor_case_types as c', 'c.id', 'a.case_type_id')
    .where('a.bank_id', bankId)
    .whereIn('a.owner_id', hostIds)
    .whereNotNull('a.visitor_phone')
    .whereNull('a.deleted_at')
    .where('a.starts_at', '>=', start)
    .where('a.starts_at', '<', end)
    .orderBy('a.starts_at')
    .select('a.id', 'a.owner_id', 'a.title', 'a.starts_at', 'a.ends_at', 'a.visitor_name', 'a.visitor_phone', 'c.name as case_type');
  const arrived = new Set(
    (
      await trx('visitor_visits')
        .whereIn(
          'appointment_id',
          rows.map((r: any) => r.id),
        )
        .select('appointment_id')
    ).map((r: any) => r.appointmentId),
  );
  return rows.map((r: any) => ({
    id: r.id,
    hostId: r.ownerId,
    startsAt: r.startsAt,
    endsAt: r.endsAt,
    visitorName: r.visitorName,
    visitorPhone: r.visitorPhone,
    caseType: r.caseType,
    subject: withTitle ? r.title : undefined,
    arrived: arrived.has(r.id),
  }));
}

/** Database work for GET /visitors/gate: today's visitor appointments and visitors at this gate. */
export const gateToday = (ctx: Ctx, me: Me) =>
  withCtx(ctx, async (trx) => {
    const tz = await bankTimezone(trx, me.bankId);
    const date = todayIn(tz);
    const hs = await gateHosts(trx, me);
    const byId = new Map(hs.map((h) => [h.id, h]));
    const ids = hs.map((h) => h.id);
    const appointments = (await visitorAppointments(trx, me.bankId!, ids, date, tz, false)).map((a) => ({
      ...a,
      hostName: byId.get(a.hostId)?.name ?? '',
      hostTitle: byId.get(a.hostId)?.title ?? '',
    }));
    const visits = ids.length ? (await visitsOn(trx, me.bankId!, date).whereIn('v.host_id', ids)).map((v: any) => visitDto(v, me, byId)) : [];
    // The gate never sees what was said in the meeting or why the visit was declined.
    return { date, appointments, visits: visits.map(({ note: _n, ...v }) => v) };
  });

/** Database work for GET /visitors/queue: the assistant's (or leader's) queue for a day. */
export const queue = (ctx: Ctx, me: Me, date?: string) =>
  withCtx(ctx, async (trx) => {
    const tz = await bankTimezone(trx, me.bankId);
    const day = date ?? todayIn(tz);
    const ids = await handledHostIds(trx, me);
    const hs = await hostsQuery(trx, me, ids);
    const byId = new Map(hs.map((h) => [h.id, h]));
    const visits = ids.length ? (await visitsOn(trx, me.bankId!, day).whereIn('v.host_id', ids)).map((v: any) => visitDto(v, me, byId)) : [];
    const appointments = (await visitorAppointments(trx, me.bankId!, ids, day, tz, true)).map((a) => ({
      ...a,
      hostName: byId.get(a.hostId)?.name ?? '',
      hostTitle: byId.get(a.hostId)?.title ?? '',
    }));
    return { date: day, hosts: hs.map(({ unitId: _u, ...h }) => h), visits, appointments };
  });

/** For the Today screen: the leader's visitors today in a few numbers. */
export async function todaySummary(trx: Trx, me: Me, tz: string) {
  const date = todayIn(tz);
  const rows = await visitsOn(trx, me.bankId!, date).where('v.host_id', me.id);
  const open = rows.filter((v: any) => VISIT_OPEN.includes(v.status));
  const waiting = open.filter((v: any) => v.status !== 'in_meeting').sort((a: any, b: any) => (a.queueNo ?? 999) - (b.queueNo ?? 999));
  const next = waiting.find((v: any) => v.status !== 'waiting') ?? waiting[0];
  return {
    waiting: waiting.length,
    served: rows.filter((v: any) => v.status === 'done').length,
    total: rows.length,
    next: next ? { id: next.id, name: next.name, caseType: next.caseType, queueNo: next.queueNo, arrivedAt: next.arrivedAt, status: next.status } : null,
  };
}

/** Database work for GET /visitors/history: earlier visits by the same phone number, for leaders this person handles. */
export const history = (ctx: Ctx, me: Me, phone: string) =>
  withCtx(ctx, async (trx) => {
    const ids = await handledHostIds(trx, me);
    if (!ids.length) throw forbidden();
    const hs = await hostsQuery(trx, me, ids);
    const byId = new Map(hs.map((h) => [h.id, h]));
    const rows = await trx('visitor_visits as v')
      .leftJoin('visitor_case_types as c', 'c.id', 'v.case_type_id')
      .leftJoin('users as r', 'r.id', 'v.registered_by')
      .where({ 'v.bank_id': me.bankId, 'v.phone': phone })
      .whereIn('v.host_id', ids)
      .orderBy('v.arrived_at', 'desc')
      .limit(20)
      .select(VISIT_COLS);
    return rows.map((v: any) => visitDto(v, me, byId));
  });

// ------------------------------------------------------------------ the gate

async function nextQueueNo(trx: Trx, hostId: string, date: string): Promise<number> {
  await trx.raw('SELECT pg_advisory_xact_lock(hashtext(?))', [`visit-queue:${hostId}:${date}`]);
  const r = await trx('visitor_visits').where({ host_id: hostId, visit_date: date }).max('queue_no as n').first();
  return Number(r?.n ?? 0) + 1;
}

/** Database work for POST /visitors: the gate (or an assistant) registers a visitor who has arrived. */
export const register = (
  ctx: Ctx,
  me: Me,
  body: {
    name: string;
    phone: string;
    hostId: string;
    caseTypeId?: string | null | undefined;
    purpose?: string | null | undefined;
    partySize?: number | undefined;
  },
  req?: Request,
) =>
  withCtx(ctx, async (trx) => {
    const allowed = isGate(me) ? (await gateHosts(trx, me)).map((h) => h.id) : await handledHostIds(trx, me);
    if (!allowed.includes(body.hostId)) throw new AppError('VALIDATION_ERROR', 'Choose a person who receives visitors here', { hostId: 'Choose who to see' });
    const tz = await bankTimezone(trx, me.bankId);
    const date = todayIn(tz);
    const { start, end } = dayBounds(date, tz);

    // Expected? Today's appointment with this leader for this phone number that nobody has checked in yet.
    const appt = await trx('appointments as a')
      .where({ 'a.owner_id': body.hostId, 'a.visitor_phone': body.phone })
      .whereNull('a.deleted_at')
      .where('a.starts_at', '>=', start)
      .where('a.starts_at', '<', end)
      .whereNotExists(trx('visitor_visits as x').whereRaw('x.appointment_id = a.id'))
      .orderBy('a.starts_at')
      .first('a.id', 'a.starts_at', 'a.case_type_id');

    const queueNo = appt ? await nextQueueNo(trx, body.hostId, date) : null;
    const [v] = await trx('visitor_visits')
      .insert({
        bank_id: me.bankId,
        unit_id: me.unitId,
        host_id: body.hostId,
        registered_by: me.id,
        appointment_id: appt?.id ?? null,
        visit_date: date,
        name: body.name,
        phone: body.phone,
        case_type_id: body.caseTypeId ?? appt?.caseTypeId ?? null,
        purpose: body.purpose ?? null,
        party_size: body.partySize ?? 1,
        status: appt ? 'queued' : 'waiting',
        queue_no: queueNo,
        accepted_at: appt ? trx.fn.now() : null,
      })
      .returning('*');

    const time = appt ? new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit' }).format(appt.startsAt) : '';
    const tell = new Set(await handlersOf(trx, body.hostId));
    if (appt) tell.add(body.hostId);
    for (const uid of tell) {
      if (uid === me.id) continue;
      await notify(trx, me.bankId!, uid, {
        event: appt ? 'visitor.expected_arrived' : 'visitor.new',
        title: appt ? `Your ${time} visitor is here: ${body.name}` : `New visitor: ${body.name}`,
        body: appt ? `Number ${queueNo} in the queue` : 'Waiting at the gate. Accept, give a date or send to someone else.',
        link: '/visitors',
      });
    }
    const s = await settingsOf(trx, me.bankId!);
    if (appt && s.smsQueue) await queueSms(trx, me.bankId!, body.phone, `Welcome ${body.name}. Your number is ${queueNo}. We will call you in.`, v.id);
    await audit(trx, ctx, 'create', 'visitor_visits', v.id, { after: { hostId: body.hostId, status: v.status, withAppointment: !!appt }, req });
    return { id: v.id, status: v.status as VisitStatus, queueNo, appointmentTime: time || null };
  });

// ------------------------------------------------------------------ the queue

async function loadVisit(trx: Trx, me: Me, id: string, who: 'handler' | 'handler_or_gate' | 'host') {
  const v = await trx('visitor_visits').where({ id, bank_id: me.bankId }).first();
  if (!v) throw notFound('Visit');
  const handler = await canHandle(trx, me, v.hostId);
  const gate = isGate(me) && (await gateHosts(trx, me)).some((h) => h.id === v.hostId);
  const ok = who === 'host' ? v.hostId === me.id : who === 'handler' ? handler : handler || gate;
  if (!ok) throw notFound('Visit');
  return v;
}

const conflict = (msg: string) => new AppError('CONFLICT', msg);

/** Change a visit's status (checks the step is allowed from where it is). */
async function step(
  trx: Trx,
  ctx: Ctx,
  me: Me,
  id: string,
  who: 'handler' | 'handler_or_gate' | 'host',
  from: VisitStatus[],
  to: VisitStatus,
  extra: (v: any) => Promise<Record<string, unknown>> | Record<string, unknown> = () => ({}),
  req?: Request,
) {
  const v = await loadVisit(trx, me, id, who);
  if (!from.includes(v.status)) throw conflict(`This visitor is already "${v.status.replace('_', ' ')}"`);
  const patch = { ...(await extra(v)), status: to, handled_by: me.id, updated_at: trx.fn.now() };
  const [row] = await trx('visitor_visits').where('id', id).update(patch).returning('*');
  await audit(trx, ctx, to, 'visitor_visits', id, { before: { status: v.status }, after: { status: to }, req });
  return row;
}

/** Database work for POST /visitors/:id/accept: into the queue with a number. */
export const accept = (ctx: Ctx, me: Me, id: string, req?: Request) =>
  withCtx(ctx, async (trx) => {
    const row = await step(
      trx,
      ctx,
      me,
      id,
      'handler',
      ['waiting'],
      'queued',
      async (v) => ({ queue_no: await nextQueueNo(trx, v.hostId, v.visitDate), accepted_at: trx.fn.now() }),
      req,
    );
    const s = await settingsOf(trx, me.bankId!);
    if (s.smsQueue && row.phone)
      await queueSms(trx, me.bankId!, row.phone, `Dear ${row.name}, your number is ${row.queueNo}. Please wait, we will call you in.`, id);
    return { id, status: row.status, queueNo: row.queueNo };
  });

/** Database work for POST /visitors/:id/call: ask the visitor to come in. The gate sees it at once. */
export const call = (ctx: Ctx, me: Me, id: string, req?: Request) =>
  withCtx(ctx, async (trx) => {
    const row = await step(
      trx,
      ctx,
      me,
      id,
      'handler',
      ['queued'],
      'called',
      async (v) => ({ called_at: trx.fn.now(), queue_no: v.queueNo ?? (await nextQueueNo(trx, v.hostId, v.visitDate)) }),
      req,
    );
    if (row.registeredBy && row.registeredBy !== me.id) {
      const [host] = await hostsQuery(trx, me, [row.hostId]);
      await notify(trx, me.bankId!, row.registeredBy, {
        event: 'visitor.called',
        title: `Send ${row.name} in`,
        body: `To ${host?.title ?? ''} ${host?.name ?? ''}`.trim(),
        link: '/visitors/gate',
      });
    }
    const s = await settingsOf(trx, me.bankId!);
    if (s.smsCallIn && row.phone) await queueSms(trx, me.bankId!, row.phone, `Dear ${row.name}, please come in now.`, id);
    return { id, status: row.status };
  });

/** Database work for POST /visitors/:id/start: the meeting begins. */
export const start = (ctx: Ctx, me: Me, id: string, req?: Request) =>
  withCtx(ctx, async (trx) => {
    const row = await step(
      trx,
      ctx,
      me,
      id,
      'handler',
      ['queued', 'called'],
      'in_meeting',
      (v) => ({ started_at: trx.fn.now(), called_at: v.calledAt ?? trx.fn.now() }),
      req,
    );
    return { id, status: row.status };
  });

/** Database work for POST /visitors/:id/done: served. Only the leader can add the private note. */
export const done = (ctx: Ctx, me: Me, id: string, body: { note?: string | null | undefined }, req?: Request) =>
  withCtx(ctx, async (trx) => {
    const row = await step(
      trx,
      ctx,
      me,
      id,
      'handler',
      ['queued', 'called', 'in_meeting'],
      'done',
      (v) => ({
        ended_at: trx.fn.now(),
        started_at: v.startedAt ?? trx.fn.now(),
        called_at: v.calledAt ?? trx.fn.now(),
        ...(body.note !== undefined && v.hostId === me.id ? { private_note: body.note } : {}),
      }),
      req,
    );
    return { id, status: row.status };
  });

/** Database work for POST /visitors/:id/decline. */
export const decline = (ctx: Ctx, me: Me, id: string, body: { reason: string }, req?: Request) =>
  withCtx(ctx, async (trx) => {
    const row = await step(
      trx,
      ctx,
      me,
      id,
      'handler',
      ['waiting', 'queued', 'called'],
      'declined',
      () => ({ reason: body.reason, ended_at: trx.fn.now() }),
      req,
    );
    return { id, status: row.status };
  });

/** Database work for POST /visitors/:id/left: the visitor went away (the gate or the assistant marks it). */
export const left = (ctx: Ctx, me: Me, id: string, req?: Request) =>
  withCtx(ctx, async (trx) => {
    const v = await loadVisit(trx, me, id, 'handler_or_gate');
    if (VISIT_OPEN.includes(v.status)) {
      const row = await step(trx, ctx, me, id, 'handler_or_gate', VISIT_OPEN, 'left', () => ({ left_at: trx.fn.now() }), req);
      return { id, status: row.status };
    }
    // Served, declined or sent elsewhere: only the time they walked out is noted.
    if (!v.leftAt) await trx('visitor_visits').where('id', id).update({ left_at: trx.fn.now(), updated_at: trx.fn.now() });
    return { id, status: v.status };
  });

/** Database work for POST /visitors/:id/redirect: send the visitor to another leader (a deputy, the right department). */
export const redirect = (ctx: Ctx, me: Me, id: string, body: { hostId: string; reason?: string | null | undefined }, req?: Request) =>
  withCtx(ctx, async (trx) => {
    const v = await loadVisit(trx, me, id, 'handler');
    if (body.hostId === v.hostId) throw new AppError('VALIDATION_ERROR', 'Choose another person', { hostId: 'Choose another person' });
    const [target] = await hostsQuery(trx, me, [body.hostId]);
    if (!target) throw new AppError('VALIDATION_ERROR', 'This person does not receive visitors', { hostId: 'Choose who to send to' });
    await step(
      trx,
      ctx,
      me,
      id,
      'handler',
      ['waiting', 'queued', 'called'],
      'redirected',
      () => ({ redirected_to: body.hostId, reason: body.reason ?? null, ended_at: trx.fn.now() }),
      req,
    );
    const [n] = await trx('visitor_visits')
      .insert({
        bank_id: v.bankId,
        unit_id: v.unitId,
        host_id: body.hostId,
        registered_by: v.registeredBy,
        visit_date: v.visitDate,
        name: v.name,
        phone: v.phone,
        case_type_id: v.caseTypeId,
        purpose:
          [v.purpose, body.reason ? `Sent by ${me.id === v.hostId ? 'the leader' : 'the assistant'}: ${body.reason}` : null].filter(Boolean).join(' · ') ||
          null,
        party_size: v.partySize,
        status: 'waiting',
        arrived_at: v.arrivedAt,
      })
      .returning('*');
    for (const uid of await handlersOf(trx, body.hostId)) {
      await notify(trx, me.bankId!, uid, { event: 'visitor.new', title: `Visitor sent to you: ${v.name}`, body: body.reason ?? undefined, link: '/visitors' });
    }
    return { id, status: 'redirected' as const, newVisitId: n.id, to: target.name };
  });

// ------------------------------------------------------------------ appointments for visitors

async function createAppointment(
  trx: Trx,
  ctx: Ctx,
  me: Me,
  b: {
    hostId: string;
    visitorName: string;
    visitorPhone: string;
    subject: string;
    startsAt: Date;
    endsAt?: Date | null;
    caseTypeId?: string | null;
    place?: string | null;
    sendSms?: boolean;
  },
  req?: Request,
) {
  const [a] = await trx('appointments')
    .insert({
      bank_id: me.bankId,
      owner_id: b.hostId,
      title: b.subject,
      type: 'work',
      starts_at: b.startsAt,
      ends_at: b.endsAt ?? null,
      place: b.place ?? null,
      people: b.visitorName,
      agenda: JSON.stringify([]),
      reminder_minutes: 15,
      visitor_name: b.visitorName,
      visitor_phone: b.visitorPhone,
      case_type_id: b.caseTypeId ?? null,
      booked_by: me.id,
    })
    .returning('*');
  const s = await settingsOf(trx, me.bankId!);
  const sms = s.smsAppointment && b.sendSms !== false;
  if (sms)
    await queueSms(
      trx,
      me.bankId!,
      b.visitorPhone,
      await smsFor(trx, me.bankId!, { hostId: b.hostId, name: b.visitorName, startsAt: b.startsAt, subject: b.subject }),
      null,
    );
  if (b.hostId !== me.id) {
    const tz = await bankTimezone(trx, me.bankId);
    const when = new Intl.DateTimeFormat('en-GB', {
      timeZone: tz,
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    }).format(b.startsAt);
    await notify(trx, me.bankId!, b.hostId, {
      event: 'visitor.booked',
      title: `New appointment: ${b.visitorName}`,
      body: `${when} · ${b.subject}`,
      link: `/appointments/${a.id}`,
    });
  }
  await audit(trx, ctx, 'create', 'appointments', a.id, { after: { hostId: b.hostId, visitor: true, sms }, req });
  return { id: a.id, startsAt: a.startsAt, smsSent: sms };
}

/** Database work for POST /visitors/appointments: the assistant books a visitor in a leader's calendar and the visitor gets an SMS. */
export const book = (
  ctx: Ctx,
  me: Me,
  b: {
    hostId: string;
    visitorName: string;
    visitorPhone: string;
    subject: string;
    startsAt: Date;
    endsAt?: Date | null | undefined;
    caseTypeId?: string | null | undefined;
    place?: string | null | undefined;
    sendSms?: boolean | undefined;
  },
  req?: Request,
) =>
  withCtx(ctx, async (trx) => {
    let ok = await canHandle(trx, me, b.hostId);
    if (!ok && isGate(me) && (await settingsOf(trx, me.bankId!)).receptionCanBook) ok = (await gateHosts(trx, me)).some((h) => h.id === b.hostId);
    if (!ok) throw forbidden('You cannot make appointments for this person');
    if (b.startsAt.getTime() < Date.now() - 5 * 60_000)
      throw new AppError('VALIDATION_ERROR', 'Choose a time that has not passed', { startsAt: 'Choose a later time' });
    return createAppointment(
      trx,
      ctx,
      me,
      {
        ...b,
        endsAt: b.endsAt ?? null,
        caseTypeId: b.caseTypeId ?? null,
        place: b.place ?? null,
        ...(b.sendSms !== undefined ? { sendSms: b.sendSms } : {}),
      },
      req,
    );
  });

/** Database work for POST /visitors/:id/reschedule: give the visitor another date; it goes into the leader's calendar and the visitor gets an SMS. */
export const reschedule = (ctx: Ctx, me: Me, id: string, body: { startsAt: Date; subject?: string | undefined }, req?: Request) =>
  withCtx(ctx, async (trx) => {
    const v = await loadVisit(trx, me, id, 'handler');
    if (body.startsAt.getTime() < Date.now()) throw new AppError('VALIDATION_ERROR', 'Choose a time that has not passed', { startsAt: 'Choose a later time' });
    if (!v.phone) throw conflict('This visit has no phone number');
    const ct = v.caseTypeId ? await trx('visitor_case_types').where('id', v.caseTypeId).first('name') : null;
    const a = await createAppointment(
      trx,
      ctx,
      me,
      {
        hostId: v.hostId,
        visitorName: v.name,
        visitorPhone: v.phone,
        subject: body.subject || ct?.name || v.purpose || 'Visit',
        startsAt: body.startsAt,
        caseTypeId: v.caseTypeId,
      },
      req,
    );
    await step(trx, ctx, me, id, 'handler', ['waiting', 'queued', 'called'], 'rescheduled', () => ({ ended_at: trx.fn.now() }), req);
    return { id, status: 'rescheduled' as const, appointmentId: a.id, smsSent: a.smsSent };
  });

/** Database work for PATCH /visitors/:id/note: the leader's private note on a visit. */
export const setNote = (ctx: Ctx, me: Me, id: string, note: string | null | undefined) =>
  withCtx(ctx, async (trx) => {
    await loadVisit(trx, me, id, 'host');
    await trx('visitor_visits')
      .where('id', id)
      .update({ private_note: note ?? null, updated_at: trx.fn.now() });
    return { id };
  });

// ------------------------------------------------------------------ reports

/** Leaders whose figures this person may see: their own and those they assist; managers their part of the structure; the admin everyone. */
async function reportHostIds(trx: Trx, me: Me): Promise<string[]> {
  const all = await hostsQuery(trx, me);
  if (me.role === 'bank_admin') return all.map((h) => h.id);
  const ids = new Set(await handledHostIds(trx, me));
  if (hasPermission(me.role, 'dashboard.view') && me.unitId) {
    const units = new Set(await visibleUnitIds(trx, me.unitId));
    for (const h of all) if (h.unitId && units.has(h.unitId)) ids.add(h.id);
  }
  return [...ids];
}

const minutes = (a?: Date | null, b?: Date | null) => (a && b ? Math.max(0, (new Date(b).getTime() - new Date(a).getTime()) / 60_000) : null);

/** Database work for GET /visitors/report: how many people each leader served, for which cases, and how long they waited. Counts only, no names. */
export const report = (ctx: Ctx, me: Me, q: { from: string; to: string }) => withCtx(ctx, (trx) => reportIn(trx, me, q));

/** The same report inside an open transaction (used by the AI's read-only questions). */
export async function reportIn(trx: Trx, me: Me, q: { from: string; to: string }) {
  {
    if (q.to < q.from) throw new AppError('VALIDATION_ERROR', 'The end date is before the start date');
    if (addDays(q.from, 366) < q.to) throw new AppError('VALIDATION_ERROR', 'Choose at most one year');
    const ids = await reportHostIds(trx, me);
    const hs = await hostsQuery(trx, me, ids);
    const rows = ids.length
      ? await trx('visitor_visits as v')
          .leftJoin('visitor_case_types as c', 'c.id', 'v.case_type_id')
          .where('v.bank_id', me.bankId)
          .whereIn('v.host_id', ids)
          .whereBetween('v.visit_date', [q.from, q.to])
          .select('v.host_id', 'v.status', 'v.appointment_id', 'v.arrived_at', 'v.called_at', 'v.started_at', 'v.party_size', 'c.name as case_type')
      : [];
    const per = new Map<string, any>();
    const cases = new Map<string, number>();
    for (const h of hs)
      per.set(h.id, {
        hostId: h.id,
        name: h.name,
        title: h.title,
        office: h.office,
        registered: 0,
        served: 0,
        people: 0,
        redirected: 0,
        rescheduled: 0,
        declined: 0,
        left: 0,
        open: 0,
        withAppointment: 0,
        walkIn: 0,
        waits: [] as number[],
      });
    for (const r of rows as any[]) {
      const p = per.get(r.hostId);
      if (!p) continue;
      p.registered++;
      if (r.appointmentId) p.withAppointment++;
      else p.walkIn++;
      if (r.status === 'done') {
        p.served++;
        p.people += r.partySize ?? 1;
      } else if (r.status === 'redirected' || r.status === 'rescheduled' || r.status === 'declined' || r.status === 'left') p[r.status]++;
      else p.open++;
      const w = minutes(r.arrivedAt, r.calledAt ?? r.startedAt);
      if (w !== null) p.waits.push(w);
      const c = r.caseType ?? 'Not given';
      cases.set(c, (cases.get(c) ?? 0) + 1);
    }
    const leaders = [...per.values()]
      .map(({ waits, ...p }) => ({
        ...p,
        avgWaitMin: waits.length ? Math.round(waits.reduce((a: number, b: number) => a + b, 0) / waits.length) : null,
        maxWaitMin: waits.length ? Math.round(Math.max(...waits)) : null,
      }))
      .sort((a, b) => b.registered - a.registered || a.name.localeCompare(b.name));
    const sum = (k: string) => leaders.reduce((a, p: any) => a + p[k], 0);
    return {
      from: q.from,
      to: q.to,
      totals: {
        registered: sum('registered'),
        served: sum('served'),
        left: sum('left'),
        declined: sum('declined'),
        redirected: sum('redirected'),
        rescheduled: sum('rescheduled'),
      },
      leaders,
      caseTypes: [...cases.entries()].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count),
    };
  }
}

// ------------------------------------------------------------------ keeping data no longer than needed

/** Remove names, phones and notes from visits (and visitor appointments) older than each organisation's retention period. Counts stay. */
export async function purgeOldVisitors(now = new Date()) {
  await withCtx(systemCtx, async (trx) => {
    const banks = await trx('banks as b').leftJoin('visitor_settings as s', 's.bank_id', 'b.id').select('b.id', 'b.timezone', 's.retention_days');
    for (const b of banks as any[]) {
      const cutoff = addDays(todayIn(b.timezone ?? 'Africa/Addis_Ababa', now), -(b.retentionDays ?? 90));
      await trx('visitor_visits')
        .where('bank_id', b.id)
        .where('visit_date', '<', cutoff)
        .whereNull('anonymised_at')
        .update({ name: null, phone: null, purpose: null, private_note: null, reason: null, anonymised_at: trx.fn.now() });
      const { start } = dayBounds(cutoff, b.timezone ?? 'Africa/Addis_Ababa');
      await trx('appointments')
        .where('bank_id', b.id)
        .whereNotNull('visitor_phone')
        .where('starts_at', '<', start)
        .update({ visitor_name: null, visitor_phone: null, people: null });
    }
  });
}
