// Model: performance management. Each organisation's own KPIs, KPIs and weights per position, targets per person and
// period, monthly results (typed in, from the branch data, or counted by the app), scores, and evaluations.
// A scorecard and an evaluation are seen only by the person, their managers, HR and the admin.
import {
  achievement,
  APP_KPIS,
  DEFAULT_BEHAVIOURS,
  DEFAULT_PMS_KPIS,
  DEFAULT_PMS_BANDS,
  ROLE_KEYS,
  workingDays,
  type KpiAggregate,
  type KpiSource,
  type OrgType,
  type PmsBand,
  type PmsPeriod,
  type RoleKey,
} from '@blp/shared';
import ExcelJS from 'exceljs';
import type { Request } from 'express';
import { withCtx, type Ctx, type Trx } from '../../db/knex';
import { removeItem } from '../../lib/listItems';
import { audit } from '../../lib/audit';
import { bankTimezone } from '../../lib/bank';
import { todayIn } from '../../lib/dates';
import { AppError, forbidden, notFound } from '../../lib/errors';
import { notify } from '../notifications/notifications.model';
import { orgIndex, settingsOf as peopleSettings, type Me, type OrgIndex } from '../people/people.model';
import { aggregate as branchAggregate } from '../dashboard/dashboard.model';

// ------------------------------------------------------------------ settings and periods

export interface PmsSettings {
  period: PmsPeriod;
  fiscalStartMonth: number;
  resultsWeight: number;
  entry: 'self_then_manager' | 'manager_only';
  secondReview: boolean;
  bands: PmsBand[];
  behaviours: string[];
}

export async function settingsOf(trx: Trx, bankId: string): Promise<PmsSettings> {
  const r = await trx('pms_settings').where('bank_id', bankId).first();
  const bands = (r?.bands?.length ? r.bands : DEFAULT_PMS_BANDS) as PmsBand[];
  return {
    period: r?.period ?? 'half',
    fiscalStartMonth: r?.fiscalStartMonth ?? 7,
    resultsWeight: r?.resultsWeight ?? 70,
    entry: r?.entry ?? 'self_then_manager',
    secondReview: r?.secondReview ?? false,
    bands: [...bands].sort((a, b) => b.min - a.min),
    behaviours: r?.behaviours?.length ? r.behaviours : DEFAULT_BEHAVIOURS,
  };
}

export interface Period {
  key: string;
  label: string;
  from: string;
  to: string;
  months: string[];
}
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const ym = (y: number, m: number) => `${y}-${String(m).padStart(2, '0')}`; // m: 1..12
const addMonths = (y: number, m: number, n: number) => {
  const t = y * 12 + (m - 1) + n;
  return [Math.floor(t / 12), (t % 12) + 1] as const;
};

/** The evaluation period that contains a day, counted from the organisation's fiscal year start (July by default). */
export function periodOf(day: string, s: Pick<PmsSettings, 'period' | 'fiscalStartMonth'>, shift = 0): Period {
  const len = s.period === 'quarter' ? 3 : s.period === 'half' ? 6 : 12;
  const y = Number(day.slice(0, 4));
  const m = Number(day.slice(5, 7));
  const fyStartYear = m >= s.fiscalStartMonth ? y : y - 1;
  const idx = Math.floor(((m - s.fiscalStartMonth + 12) % 12) / len) + shift;
  const [sy, sm] = addMonths(fyStartYear, s.fiscalStartMonth, idx * len);
  const months = Array.from({ length: len }, (_v, i) => ym(...addMonths(sy, sm, i)));
  const [ey, em] = addMonths(sy, sm, len - 1);
  const fy = Math.floor((idx * len) / 12);
  const n = (((idx % (12 / len)) + 12 / len) % (12 / len)) + 1;
  const key = s.period === 'year' ? `FY${fyStartYear + fy}` : `FY${fyStartYear + fy}-${s.period === 'quarter' ? 'Q' : 'H'}${n}`;
  const last = new Date(Date.UTC(ey, em, 0)).toISOString().slice(0, 10);
  return { key, label: `${MONTHS[sm - 1]!} ${sy} – ${MONTHS[em - 1]!} ${ey}`, from: `${ym(sy, sm)}-01`, to: last, months };
}

/** A period from its key, or the current one. */
export function periodFromKey(key: string | undefined, s: PmsSettings, today: string): Period {
  if (!key) return periodOf(today, s);
  for (let i = 0; i > -12; i--) {
    const p = periodOf(today, s, i);
    if (p.key === key) return p;
  }
  throw new AppError('VALIDATION_ERROR', 'This period is not known', { period: 'Choose a period' });
}

// ------------------------------------------------------------------ the KPI list

/** The organisation's KPIs. The first time, the KPIs counted by the app and the starting set for its kind are added. */
export async function kpisOf(trx: Trx, bankId: string, all = false) {
  const have = await trx('kpi_definitions').where('bank_id', bankId).select('key');
  const keys = new Set(have.map((r: any) => r.key));
  const b = await trx('banks').where('id', bankId).first('org_type');
  const add = [
    ...APP_KPIS,
    ...(have.some((r: any) => !APP_KPIS.some((a) => a.key === r.key)) ? [] : DEFAULT_PMS_KPIS[(b?.orgType ?? 'bank') as OrgType]),
  ].filter((k) => !keys.has(k.key));
  if (add.length) {
    const max = await trx('kpi_definitions').where('bank_id', bankId).max('sort_order as m').first();
    await trx('kpi_definitions')
      .insert(
        add.map((k, i) => ({
          bank_id: bankId,
          key: k.key,
          label: k.label,
          unit: k.unit,
          higher_is_better: k.higherIsBetter,
          source: k.source,
          aggregate: k.aggregate,
          sort_order: Number(max?.m ?? 0) + 10 + i,
        })),
      )
      .onConflict(['bank_id', 'key'])
      .ignore();
  }
  const rows = await trx('kpi_definitions').where('bank_id', bankId).whereNull('archived_at').orderBy('sort_order');
  return rows
    .filter((r: any) => all || r.isActive)
    .map((r: any) => ({
      id: r.id as string,
      key: r.key as string,
      label: r.label as string,
      unit: r.unit as string,
      higherIsBetter: r.higherIsBetter as boolean,
      source: r.source as KpiSource,
      aggregate: (r.source === 'branch_data' ? (r.unit === '%' ? 'average' : 'last') : r.aggregate) as KpiAggregate,
      description: r.description as string | null,
      active: r.isActive as boolean,
    }));
}
export type KpiDef = Awaited<ReturnType<typeof kpisOf>>[number];

/** The KPIs and weights of a person's position: their organisation's own position if they have one, otherwise the standard one. */
async function positionKpis(trx: Trx, bankId: string, u: { role: RoleKey; positionId: string | null }) {
  let rows = u.positionId ? await trx('pms_position_kpis').where({ bank_id: bankId, position_id: u.positionId }).orderBy('sort_order') : [];
  if (!rows.length) rows = await trx('pms_position_kpis').where({ bank_id: bankId, role_key: u.role }).orderBy('sort_order');
  return rows.map((r: any) => ({ kpiId: r.kpiId as string, weight: Number(r.weight) }));
}

// ------------------------------------------------------------------ setup (Super Admin / organisation admin)

/** Database work for GET /performance/setup. */
export const getSetup = (ctx: Ctx, bankId: string) =>
  withCtx(ctx, async (trx) => {
    const kpis = await kpisOf(trx, bankId, true);
    const labels = new Map((await trx('role_labels').where('bank_id', bankId).select('role_key', 'label', 'hidden')).map((r: any) => [r.roleKey, r]));
    const own = await trx('positions').where('bank_id', bankId).orderBy('name').select('id', 'name', 'base_role');
    const sets = await trx('pms_position_kpis').where('bank_id', bankId).orderBy('sort_order');
    const itemsFor = (f: (r: any) => boolean) => sets.filter(f).map((r: any) => ({ kpiId: r.kpiId, weight: Number(r.weight) }));
    const positions = [
      ...ROLE_KEYS.filter((k) => k !== 'super_admin' && k !== 'bank_admin' && !labels.get(k)?.hidden).map((k) => ({
        roleKey: k,
        positionId: null,
        name: labels.get(k)?.label ?? k,
        items: itemsFor((r) => r.roleKey === k),
      })),
      ...own.map((p: any) => ({ roleKey: null, positionId: p.id, name: p.name, items: itemsFor((r) => r.positionId === p.id) })),
    ];
    return { settings: await settingsOf(trx, bankId), kpis, positions };
  });

export interface SettingsInput {
  period?: PmsPeriod | undefined;
  fiscalStartMonth?: number | undefined;
  resultsWeight?: number | undefined;
  entry?: 'self_then_manager' | 'manager_only' | undefined;
  secondReview?: boolean | undefined;
  bands?: PmsBand[] | undefined;
  behaviours?: string[] | undefined;
}

/** Database work for PUT /performance/settings. */
export const saveSettings = (ctx: Ctx, bankId: string, b: SettingsInput, req?: Request) =>
  withCtx(ctx, async (trx) => {
    const before = await settingsOf(trx, bankId);
    const map: Record<string, string> = {
      period: 'period',
      fiscalStartMonth: 'fiscal_start_month',
      resultsWeight: 'results_weight',
      entry: 'entry',
      secondReview: 'second_review',
      bands: 'bands',
      behaviours: 'behaviours',
    };
    const cols: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(b)) if (v !== undefined && map[k]) cols[map[k]!] = k === 'bands' || k === 'behaviours' ? JSON.stringify(v) : v;
    if (Object.keys(cols).length)
      await trx('pms_settings')
        .insert({ bank_id: bankId, ...cols })
        .onConflict('bank_id')
        .merge({ ...cols, updated_at: trx.fn.now() });
    const after = await settingsOf(trx, bankId);
    await audit(trx, ctx, 'update', 'pms_settings', bankId, { before, after, req, bankId });
    return after;
  });

export interface KpiInput {
  label?: string | undefined;
  unit?: string | undefined;
  higherIsBetter?: boolean | undefined;
  source?: KpiSource | undefined;
  aggregate?: KpiAggregate | undefined;
  description?: string | null | undefined;
  active?: boolean | undefined;
}
const kpiCols = (b: KpiInput) => ({
  ...(b.label ? { label: b.label } : {}),
  ...(b.unit ? { unit: b.unit } : {}),
  ...(b.higherIsBetter !== undefined ? { higher_is_better: b.higherIsBetter } : {}),
  ...(b.source ? { source: b.source } : {}),
  ...(b.aggregate ? { aggregate: b.aggregate } : {}),
  ...(b.description !== undefined ? { description: b.description } : {}),
  ...(b.active !== undefined ? { is_active: b.active } : {}),
});

/** Database work for POST /performance/kpis: a KPI of the organisation's own. */
export const addKpi = (ctx: Ctx, bankId: string, b: KpiInput & { label: string }, req?: Request) =>
  withCtx(ctx, async (trx) => {
    await kpisOf(trx, bankId, true);
    let key =
      b.label
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_|_$/g, '')
        .slice(0, 40) || 'kpi';
    for (let i = 2; await trx('kpi_definitions').where({ bank_id: bankId, key }).first('id'); i++) key = `${key.replace(/_\d+$/, '')}_${i}`;
    const max = await trx('kpi_definitions').where('bank_id', bankId).max('sort_order as m').first();
    const [r] = await trx('kpi_definitions')
      .insert({
        bank_id: bankId,
        key,
        unit: 'count',
        higher_is_better: true,
        source: 'manual',
        aggregate: 'sum',
        sort_order: Number(max?.m ?? 0) + 10,
        ...kpiCols(b),
      })
      .returning('id');
    await audit(trx, ctx, 'create', 'kpi_definitions', r.id, { after: { label: b.label, source: b.source ?? 'manual' }, req, bankId });
    return (await kpisOf(trx, bankId, true)).find((k) => k.id === r.id)!;
  });

/** Database work for PATCH /performance/kpis/:id. */
export const updateKpi = (ctx: Ctx, bankId: string, id: string, b: KpiInput, req?: Request) =>
  withCtx(ctx, async (trx) => {
    const n = await trx('kpi_definitions').where({ id, bank_id: bankId }).update(kpiCols(b));
    if (!n) throw notFound('KPI');
    await audit(trx, ctx, 'update', 'kpi_definitions', id, { after: b, req, bankId });
    return (await kpisOf(trx, bankId, true)).find((k) => k.id === id)!;
  });

/** Remove a KPI: it leaves every position; deleted when never used, otherwise archived with its past figures. */
export const removeKpi = (ctx: Ctx, bankId: string, id: string, req?: Request) =>
  withCtx(ctx, async (trx) => {
    await trx('pms_position_kpis').where({ bank_id: bankId, kpi_id: id }).del();
    const r = await removeItem(trx, 'kpi_definitions', bankId, id, [
      ['kpi_values', 'kpi_id'],
      ['pms_targets', 'kpi_id'],
      ['pms_results', 'kpi_id'],
    ]);
    await audit(trx, ctx, 'delete', 'kpi_definitions', id, { after: r, req, bankId });
    return r;
  });

/** Database work for PUT /performance/position-kpis: the KPIs of one position, with weights adding up to 100. */
export const setPositionKpis = (
  ctx: Ctx,
  bankId: string,
  b: { roleKey?: string | null | undefined; positionId?: string | null | undefined; items: { kpiId: string; weight: number }[] },
  req?: Request,
) =>
  withCtx(ctx, async (trx) => {
    if (!b.roleKey === !b.positionId) throw new AppError('VALIDATION_ERROR', 'Choose one position');
    if (b.positionId && !(await trx('positions').where({ id: b.positionId, bank_id: bankId }).first('id'))) throw notFound('Position');
    const ids = new Set((await kpisOf(trx, bankId)).map((k) => k.id));
    if (b.items.some((i) => !ids.has(i.kpiId))) throw new AppError('VALIDATION_ERROR', 'Some of these KPIs are not active');
    if (new Set(b.items.map((i) => i.kpiId)).size !== b.items.length) throw new AppError('VALIDATION_ERROR', 'A KPI is listed twice');
    const total = b.items.reduce((a, i) => a + i.weight, 0);
    if (b.items.length && Math.abs(total - 100) > 0.01)
      throw new AppError('VALIDATION_ERROR', `The weights add up to ${total}%. They must add up to 100%.`, { weight: 'Must total 100' });
    const where = b.roleKey ? { bank_id: bankId, role_key: b.roleKey } : { bank_id: bankId, position_id: b.positionId };
    await trx('pms_position_kpis').where(where).del();
    if (b.items.length)
      await trx('pms_position_kpis').insert(
        b.items.map((i, n) => ({
          bank_id: bankId,
          role_key: b.roleKey ?? null,
          position_id: b.positionId ?? null,
          kpi_id: i.kpiId,
          weight: i.weight,
          sort_order: n,
        })),
      );
    await audit(trx, ctx, 'update', 'pms_position_kpis', b.positionId ?? null, { after: { roleKey: b.roleKey, items: b.items }, req, bankId });
    return { ok: true, total };
  });

// ------------------------------------------------------------------ who may see and do what

interface Access {
  org: OrgIndex;
  self: boolean;
  /** The direct manager (or HR, or the admin): sets targets, confirms results, rates. */
  manager: boolean;
  /** The manager's manager or HR: the second-level review. */
  reviewer: boolean;
  see: boolean;
}

async function accessTo(trx: Trx, me: Me, userId: string): Promise<Access> {
  const org = await orgIndex(trx, me.bankId!);
  const hr = (await peopleSettings(trx, me.bankId!)).hrUserId;
  const admin = me.role === 'bank_admin' || me.id === hr;
  const self = me.id === userId;
  const mgr = org.managerOf(userId);
  const manager = !self && (admin || mgr === me.id);
  const reviewer = !self && (admin || (!!mgr && org.managerOf(mgr) === me.id));
  const see = self || manager || reviewer || org.teamOf(me.id).includes(userId);
  return { org, self, manager, reviewer, see };
}

// ------------------------------------------------------------------ results counted by the app

async function autoMonth(
  trx: Trx,
  bankId: string,
  u: { id: string; unitId: string | null },
  k: KpiDef,
  month: string,
  today: string,
  workDays: number[],
  holidays: string[],
) {
  const from = `${month}-01`;
  const [y, m] = month.split('-').map(Number);
  const end = new Date(Date.UTC(y!, m!, 0)).toISOString().slice(0, 10);
  const to = end < today ? end : today;
  if (from > today) return null;
  switch (k.source) {
    case 'visitors_served': {
      const r = await trx('visitor_visits').where({ host_id: u.id, status: 'done' }).whereBetween('visit_date', [from, to]).count('* as n').first();
      return Number(r?.n ?? 0);
    }
    case 'tasks_on_time': {
      const rows = await trx('tasks')
        .where('assignee_id', u.id)
        .whereNull('deleted_at')
        .whereBetween('due_date', [from, to])
        .select('status', 'completed_at', 'due_date');
      if (!rows.length) return null;
      const onTime = rows.filter(
        (t: any) =>
          t.status === 'done' &&
          t.completedAt &&
          new Date(t.completedAt).toISOString().slice(0, 10) <= String(t.dueDate instanceof Date ? t.dueDate.toISOString() : t.dueDate).slice(0, 10),
      ).length;
      return Math.round((onTime / rows.length) * 1000) / 10;
    }
    case 'attendance_rate': {
      const rows = await trx('attendance').where('user_id', u.id).whereBetween('work_date', [from, to]).select('status');
      if (!rows.length) return null;
      const due = workingDays(from, to, workDays, holidays);
      const leave = rows.filter((r: any) => r.status === 'leave' || r.status === 'holiday').length;
      const there = rows.filter((r: any) => ['present', 'late', 'field'].includes(r.status)).length;
      return due - leave > 0 ? Math.round((there / (due - leave)) * 1000) / 10 : null;
    }
    case 'branch_data': {
      if (!u.unitId) return null;
      const unit = await trx('org_units').where('id', u.unitId).first('path');
      const rows = await trx('kpi_values as v')
        .join('org_units as o', 'o.id', 'v.org_unit_id')
        .where({ 'v.kpi_id': k.id })
        .whereRaw('o.path <@ ?', [unit.path])
        .whereBetween('v.period_date', [from, end])
        .orderBy('v.period_date', 'desc')
        .select('v.org_unit_id', 'v.plan', 'v.actual', 'v.period_date');
      // The latest figure of each branch in this month, added up (or averaged for %).
      const latest = new Map<string, any>();
      for (const r of rows as any[]) if (!latest.has(r.orgUnitId)) latest.set(r.orgUnitId, r);
      if (!latest.size) return null;
      const agg = branchAggregate(
        { id: k.id, key: k.key, label: k.label, unit: k.unit, higherIsBetter: k.higherIsBetter },
        [...latest.values()].map((r) => ({ plan: r.plan === null ? null : Number(r.plan), actual: r.actual === null ? null : Number(r.actual) })),
      );
      return { actual: agg.actual, plan: agg.plan };
    }
  }
  return null;
}

const combine = (agg: KpiAggregate, vals: number[]) =>
  !vals.length
    ? null
    : agg === 'sum'
      ? vals.reduce((a, b) => a + b, 0)
      : agg === 'average'
        ? Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * 100) / 100
        : vals[vals.length - 1]!;

// ------------------------------------------------------------------ the scorecard

async function scorecardIn(trx: Trx, me: Me, userId: string, periodKey?: string) {
  const acc = await accessTo(trx, me, userId);
  const p = acc.org.people.get(userId);
  if (!p || !acc.see) throw notFound('Person');
  const s = await settingsOf(trx, me.bankId!);
  const ps = await peopleSettings(trx, me.bankId!);
  const today = todayIn(await bankTimezone(trx, me.bankId));
  const period = periodFromKey(periodKey, s, today);
  const kpis = new Map((await kpisOf(trx, me.bankId!, true)).map((k) => [k.id, k]));
  const set = await positionKpis(trx, me.bankId!, { role: p.role, positionId: p.positionId });
  const targets = new Map((await trx('pms_targets').where({ user_id: userId, period_key: period.key })).map((t: any) => [t.kpiId, Number(t.target)]));
  const results = await trx('pms_results').where('user_id', userId).whereIn('month', period.months);
  const lines = [];
  for (const item of set) {
    const k = kpis.get(item.kpiId);
    if (!k) continue;
    const months: { month: string; value: number | null; status: string | null; note: string | null }[] = [];
    let planFromData: number | null = null;
    for (const m of period.months) {
      if (m > today.slice(0, 7)) break;
      if (k.source === 'manual') {
        const r = results.find((x: any) => x.kpiId === k.id && x.month === m);
        months.push({ month: m, value: r ? Number(r.value) : null, status: r?.status ?? null, note: r?.note ?? null });
      } else {
        const v = await autoMonth(trx, me.bankId!, { id: userId, unitId: p.unitId }, k, m, today, ps.workDays, ps.holidays);
        if (v && typeof v === 'object') {
          months.push({ month: m, value: v.actual, status: 'auto', note: null });
          if (v.plan !== null) planFromData = v.plan;
        } else months.push({ month: m, value: v as number | null, status: 'auto', note: null });
      }
    }
    // Only confirmed results count (results counted by the app always count).
    const counted = months.filter((x) => x.value !== null && (x.status === 'confirmed' || x.status === 'auto')).map((x) => x.value as number);
    const actual = combine(k.aggregate, counted);
    const target = targets.get(k.id) ?? (k.source === 'branch_data' ? planFromData : null);
    const ach = achievement(actual, target, k.higherIsBetter);
    lines.push({
      kpiId: k.id,
      label: k.label,
      unit: k.unit,
      source: k.source,
      aggregate: k.aggregate,
      higherIsBetter: k.higherIsBetter,
      weight: item.weight,
      target,
      targetSet: targets.has(k.id),
      actual,
      achievement: ach === null ? null : Math.round(ach * 1000) / 10,
      months,
      pending: months.filter((x) => x.status === 'submitted').length,
    });
  }
  const scored = lines.filter((l) => l.achievement !== null);
  const weightScored = scored.reduce((a, l) => a + l.weight, 0);
  const kpiScore = weightScored ? Math.round((scored.reduce((a, l) => a + (l.achievement! / 100) * l.weight, 0) / weightScored) * 1000) / 10 : null;
  const ev = await trx('pms_evaluations').where({ user_id: userId, period_key: period.key }).first();
  const mgr = acc.org.managerOf(userId);
  return {
    person: {
      id: p.id,
      name: p.name,
      title: acc.org.title({ roleKey: p.role, positionId: p.positionId }),
      office: p.unitName,
      managerName: mgr ? acc.org.people.get(mgr)?.name : null,
    },
    period,
    periods: [0, -1, -2, -3].map((i) => periodOf(today, s, i)).map(({ key, label }) => ({ key, label })),
    settings: { resultsWeight: s.resultsWeight, behaviours: s.behaviours, bands: s.bands, entry: s.entry, secondReview: s.secondReview },
    lines,
    kpiScore,
    weightCovered: weightScored,
    evaluation: ev ? evalDto(ev) : null,
    can: {
      setTargets: acc.manager,
      enterOwn: acc.self && s.entry === 'self_then_manager',
      confirm: acc.manager,
      selfReview: acc.self && (!ev || ev.status === 'open' || ev.status === 'self_done'),
      rate: acc.manager && (!ev || ['open', 'self_done', 'rated'].includes(ev.status)),
      acknowledge: acc.self && ev?.status === 'rated',
      review: s.secondReview && acc.reviewer && ev?.status === 'acknowledged',
    },
  };
}

function evalDto(e: any) {
  const n = (v: any) => (v === null || v === undefined ? null : Number(v));
  return {
    status: e.status,
    selfComment: e.selfComment,
    selfBehaviours: e.selfBehaviours,
    behaviours: e.behaviours,
    managerComment: e.managerComment,
    kpiScore: n(e.kpiScore),
    behaviourScore: n(e.behaviourScore),
    total: n(e.total),
    band: e.band,
    employeeComment: e.employeeComment,
    reviewerComment: e.reviewerComment,
    ratedAt: e.ratedAt,
    acknowledgedAt: e.acknowledgedAt,
  };
}

/** Database work for GET /performance/scorecard/:userId. */
export const scorecard = (ctx: Ctx, me: Me, userId: string, periodKey?: string) => withCtx(ctx, (trx) => scorecardIn(trx, me, userId, periodKey));

/** Database work for PUT /performance/targets: the manager (or HR) sets a person's targets for a period. */
export const setTargets = (ctx: Ctx, me: Me, b: { userId: string; period: string; items: { kpiId: string; target: number | null }[] }, req?: Request) =>
  withCtx(ctx, async (trx) => {
    const acc = await accessTo(trx, me, b.userId);
    if (!acc.manager) throw forbidden('Only the direct manager or HR sets targets');
    const s = await settingsOf(trx, me.bankId!);
    const period = periodFromKey(b.period, s, todayIn(await bankTimezone(trx, me.bankId)));
    for (const i of b.items) {
      if (i.target === null) await trx('pms_targets').where({ user_id: b.userId, kpi_id: i.kpiId, period_key: period.key }).del();
      else
        await trx('pms_targets')
          .insert({ bank_id: me.bankId, user_id: b.userId, kpi_id: i.kpiId, period_key: period.key, target: i.target, set_by: me.id })
          .onConflict(['user_id', 'kpi_id', 'period_key'])
          .merge({ target: i.target, set_by: me.id, updated_at: trx.fn.now() });
    }
    await notify(trx, me.bankId!, b.userId, { event: 'performance.targets', title: `Your targets for ${period.label} are set`, link: '/performance' });
    await audit(trx, ctx, 'update', 'pms_targets', b.userId, { after: { period: period.key, items: b.items.length }, req });
    return { ok: true };
  });

/** Database work for PUT /performance/results: a monthly result. Typed by the person (waits for the manager) or by the manager (confirmed). */
export const setResult = (
  ctx: Ctx,
  me: Me,
  b: { userId: string; kpiId: string; month: string; value: number; note?: string | null | undefined },
  req?: Request,
) =>
  withCtx(ctx, async (trx) => {
    const acc = await accessTo(trx, me, b.userId);
    const s = await settingsOf(trx, me.bankId!);
    if (acc.self && s.entry !== 'self_then_manager') throw forbidden('In your organisation the manager enters the results');
    if (!acc.self && !acc.manager) throw forbidden();
    const k = (await kpisOf(trx, me.bankId!)).find((x) => x.id === b.kpiId);
    if (!k) throw notFound('KPI');
    if (k.source !== 'manual') throw new AppError('VALIDATION_ERROR', 'This KPI is counted by the app or comes from the branch data');
    const today = todayIn(await bankTimezone(trx, me.bankId));
    if (b.month > today.slice(0, 7)) throw new AppError('VALIDATION_ERROR', 'Results cannot be entered for a future month');
    const existing = await trx('pms_results').where({ user_id: b.userId, kpi_id: b.kpiId, month: b.month }).first();
    if (acc.self && existing?.status === 'confirmed') throw new AppError('CONFLICT', 'Your manager already confirmed this month');
    const status = acc.manager ? 'confirmed' : 'submitted';
    await trx('pms_results')
      .insert({
        bank_id: me.bankId,
        user_id: b.userId,
        kpi_id: b.kpiId,
        month: b.month,
        value: b.value,
        status,
        note: b.note ?? null,
        entered_by: me.id,
        confirmed_by: acc.manager ? me.id : null,
      })
      .onConflict(['user_id', 'kpi_id', 'month'])
      .merge({ value: b.value, status, note: b.note ?? null, entered_by: me.id, confirmed_by: acc.manager ? me.id : null, updated_at: trx.fn.now() });
    if (acc.self) {
      const mgr = acc.org.managerOf(me.id);
      if (mgr && !existing)
        await notify(trx, me.bankId!, mgr, {
          event: 'performance.results',
          title: `${acc.org.people.get(me.id)?.name} entered results to confirm`,
          body: `${k.label}, ${b.month}`,
          link: `/performance/${me.id}`,
        });
    }
    await audit(trx, ctx, 'update', 'pms_results', b.userId, { after: { kpiId: b.kpiId, month: b.month, status }, req });
    return { status };
  });

/** Database work for POST /performance/results/confirm: the manager confirms (or returns) results a person entered. */
export const confirmResults = (
  ctx: Ctx,
  me: Me,
  b: { userId: string; items: { kpiId: string; month: string }[]; accept: boolean; note?: string | null | undefined },
  req?: Request,
) =>
  withCtx(ctx, async (trx) => {
    const acc = await accessTo(trx, me, b.userId);
    if (!acc.manager) throw forbidden('Only the direct manager or HR confirms results');
    let n = 0;
    for (const i of b.items) {
      n += await trx('pms_results')
        .where({ user_id: b.userId, kpi_id: i.kpiId, month: i.month, status: 'submitted' })
        .update({ status: b.accept ? 'confirmed' : 'returned', confirmed_by: me.id, ...(b.note ? { note: b.note } : {}), updated_at: trx.fn.now() });
    }
    if (n)
      await notify(trx, me.bankId!, b.userId, {
        event: 'performance.results',
        title: b.accept ? `Your results were confirmed (${n})` : `Your results were returned (${n})`,
        body: b.note ?? undefined,
        link: '/performance',
      });
    await audit(trx, ctx, b.accept ? 'approve' : 'decline', 'pms_results', b.userId, { after: { count: n }, req });
    return { updated: n };
  });

// ------------------------------------------------------------------ evaluation

async function evalRow(trx: Trx, me: Me, userId: string, periodKey: string) {
  let e = await trx('pms_evaluations').where({ user_id: userId, period_key: periodKey }).first();
  if (!e) [e] = await trx('pms_evaluations').insert({ bank_id: me.bankId, user_id: userId, period_key: periodKey }).returning('*');
  return e;
}
const checkBehaviours = (names: string[], v?: Record<string, number> | null) => {
  if (!v) return null;
  for (const [k, n] of Object.entries(v)) if (!names.includes(k) || n < 1 || n > 5) throw new AppError('VALIDATION_ERROR', 'Rate each behaviour from 1 to 5');
  return v;
};

/** Database work for POST /performance/evaluations/self: the person's own review. */
export const selfReview = (
  ctx: Ctx,
  me: Me,
  b: { period: string; comment?: string | null | undefined; behaviours?: Record<string, number> | null | undefined },
  req?: Request,
) =>
  withCtx(ctx, async (trx) => {
    const card = await scorecardIn(trx, me, me.id, b.period);
    if (!card.can.selfReview) throw new AppError('CONFLICT', 'Your manager has already rated this period');
    const s = await settingsOf(trx, me.bankId!);
    await evalRow(trx, me, me.id, card.period.key);
    await trx('pms_evaluations')
      .where({ user_id: me.id, period_key: card.period.key })
      .update({
        status: 'self_done',
        self_comment: b.comment ?? null,
        self_behaviours: checkBehaviours(s.behaviours, b.behaviours) ? JSON.stringify(b.behaviours) : null,
        self_at: trx.fn.now(),
        updated_at: trx.fn.now(),
      });
    const mgr = (await orgIndex(trx, me.bankId!)).managerOf(me.id);
    if (mgr)
      await notify(trx, me.bankId!, mgr, {
        event: 'performance.self',
        title: `${card.person.name} finished the self-review`,
        body: card.period.label,
        link: `/performance/${me.id}`,
      });
    await audit(trx, ctx, 'self_review', 'pms_evaluations', me.id, { after: { period: card.period.key }, req });
    return { status: 'self_done' };
  });

/** Database work for POST /performance/evaluations/rate: the manager rates the behaviours and the period is scored. */
export const rate = (
  ctx: Ctx,
  me: Me,
  b: { userId: string; period: string; behaviours?: Record<string, number> | null | undefined; comment?: string | null | undefined },
  req?: Request,
) =>
  withCtx(ctx, async (trx) => {
    const card = await scorecardIn(trx, me, b.userId, b.period);
    if (!card.can.rate) throw forbidden('Only the direct manager or HR rates, before the employee has seen it');
    const s = await settingsOf(trx, me.bankId!);
    const behaviourPart = 100 - s.resultsWeight;
    const beh = checkBehaviours(s.behaviours, b.behaviours);
    if (behaviourPart > 0 && (!beh || s.behaviours.some((n) => !beh[n]))) throw new AppError('VALIDATION_ERROR', 'Rate every behaviour from 1 to 5');
    const behaviourScore = behaviourPart > 0 ? Math.round((s.behaviours.reduce((a, n) => a + beh![n]!, 0) / s.behaviours.length / 5) * 1000) / 10 : null;
    if (s.resultsWeight > 0 && card.kpiScore === null)
      throw new AppError('VALIDATION_ERROR', 'There are no results with targets yet. Set the targets and confirm the results first.');
    const total = Math.round(((card.kpiScore ?? 0) * s.resultsWeight + (behaviourScore ?? 0) * behaviourPart) / 10) / 10;
    const band = s.bands.find((x) => total >= x.min)?.label ?? s.bands[s.bands.length - 1]?.label ?? '';
    await evalRow(trx, me, b.userId, card.period.key);
    await trx('pms_evaluations')
      .where({ user_id: b.userId, period_key: card.period.key })
      .update({
        status: 'rated',
        manager_id: me.id,
        behaviours: beh ? JSON.stringify(beh) : null,
        manager_comment: b.comment ?? null,
        kpi_score: card.kpiScore,
        behaviour_score: behaviourScore,
        total,
        band,
        rated_at: trx.fn.now(),
        updated_at: trx.fn.now(),
      });
    await notify(trx, me.bankId!, b.userId, {
      event: 'performance.rated',
      title: `Your evaluation for ${card.period.label} is ready`,
      body: `${total}% · ${band}`,
      link: '/performance',
    });
    // The audit records that a rating was given, not the score or the comments.
    await audit(trx, ctx, 'rate', 'pms_evaluations', b.userId, { after: { period: card.period.key }, req });
    return { total, band, kpiScore: card.kpiScore, behaviourScore };
  });

/** Database work for POST /performance/evaluations/acknowledge: the person has seen the evaluation (and may comment). */
export const acknowledge = (ctx: Ctx, me: Me, b: { period: string; comment?: string | null | undefined }, req?: Request) =>
  withCtx(ctx, async (trx) => {
    const card = await scorecardIn(trx, me, me.id, b.period);
    if (!card.can.acknowledge) throw new AppError('CONFLICT', 'There is no rating to acknowledge');
    await trx('pms_evaluations')
      .where({ user_id: me.id, period_key: card.period.key })
      .update({ status: 'acknowledged', employee_comment: b.comment ?? null, acknowledged_at: trx.fn.now(), updated_at: trx.fn.now() });
    const s = await settingsOf(trx, me.bankId!);
    const org = await orgIndex(trx, me.bankId!);
    const mgr = org.managerOf(me.id);
    const reviewer = mgr ? org.managerOf(mgr) : null;
    if (mgr)
      await notify(trx, me.bankId!, mgr, {
        event: 'performance.ack',
        title: `${card.person.name} has seen the evaluation`,
        body: b.comment ?? undefined,
        link: `/performance/${me.id}`,
      });
    if (s.secondReview && reviewer)
      await notify(trx, me.bankId!, reviewer, {
        event: 'performance.review',
        title: `Evaluation to review: ${card.person.name}`,
        body: card.period.label,
        link: `/performance/${me.id}`,
      });
    await audit(trx, ctx, 'acknowledge', 'pms_evaluations', me.id, { after: { period: card.period.key }, req });
    return { status: 'acknowledged' };
  });

/** Database work for POST /performance/evaluations/review: the second-level review (the manager's manager, or HR). */
export const review = (ctx: Ctx, me: Me, b: { userId: string; period: string; comment?: string | null | undefined }, req?: Request) =>
  withCtx(ctx, async (trx) => {
    const card = await scorecardIn(trx, me, b.userId, b.period);
    if (!card.can.review) throw forbidden();
    await trx('pms_evaluations')
      .where({ user_id: b.userId, period_key: card.period.key })
      .update({ status: 'reviewed', reviewer_id: me.id, reviewer_comment: b.comment ?? null, reviewed_at: trx.fn.now(), updated_at: trx.fn.now() });
    await notify(trx, me.bankId!, b.userId, {
      event: 'performance.reviewed',
      title: 'Your evaluation was reviewed',
      body: card.period.label,
      link: '/performance',
    });
    await audit(trx, ctx, 'review', 'pms_evaluations', b.userId, { after: { period: card.period.key }, req });
    return { status: 'reviewed' };
  });

// ------------------------------------------------------------------ team view

async function teamIn(trx: Trx, me: Me, periodKey?: string) {
  const org = await orgIndex(trx, me.bankId!);
  const hr = (await peopleSettings(trx, me.bankId!)).hrUserId;
  const ids = me.role === 'bank_admin' || me.id === hr ? [...org.people.values()].filter((p) => p.role !== 'bank_admin').map((p) => p.id) : org.teamOf(me.id);
  const rows = [];
  let period: Period | null = null;
  for (const id of ids) {
    const c = await scorecardIn(trx, me, id, periodKey);
    period = c.period;
    if (!c.lines.length) continue;
    rows.push({
      userId: id,
      name: c.person.name,
      title: c.person.title,
      office: c.person.office,
      kpiScore: c.kpiScore,
      targetsMissing: c.lines.filter((l) => l.target === null).length,
      pending: c.lines.reduce((a, l) => a + l.pending, 0),
      status: c.evaluation?.status ?? 'open',
      total: c.evaluation?.total ?? null,
      band: c.evaluation?.band ?? null,
    });
  }
  rows.sort((a, b) => (b.total ?? b.kpiScore ?? -1) - (a.total ?? a.kpiScore ?? -1));
  if (!period) {
    const s = await settingsOf(trx, me.bankId!);
    period = periodFromKey(periodKey, s, todayIn(await bankTimezone(trx, me.bankId)));
  }
  return { period, rows, withoutKpis: ids.length - rows.length };
}

/** Database work for GET /performance/team: my team's scores and evaluations, best first. */
export const team = (ctx: Ctx, me: Me, periodKey?: string) => withCtx(ctx, (trx) => teamIn(trx, me, periodKey));

/** The team's scores as an Excel file. */
export const teamXlsx = (ctx: Ctx, me: Me, periodKey?: string) =>
  withCtx(ctx, async (trx) => {
    const t = await teamIn(trx, me, periodKey);
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet(t.period.key);
    ws.columns = [
      { header: 'Rank', key: 'rank', width: 6 },
      { header: 'Name', key: 'name', width: 28 },
      { header: 'Position', key: 'title', width: 24 },
      { header: 'Office', key: 'office', width: 24 },
      { header: 'KPI score %', key: 'kpiScore', width: 12 },
      { header: 'Total %', key: 'total', width: 10 },
      { header: 'Rating', key: 'band', width: 18 },
      { header: 'Status', key: 'status', width: 16 },
    ];
    ws.getRow(1).font = { bold: true };
    t.rows.forEach((r, i) => ws.addRow({ rank: i + 1, ...r }));
    ws.addRow({});
    ws.addRow({ name: `Period: ${t.period.label}` });
    return Buffer.from(await wb.xlsx.writeBuffer());
  });
