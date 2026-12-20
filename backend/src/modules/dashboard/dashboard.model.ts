// Model: data access for dashboard: queries, columns, types and data rules. Controllers call these; the request is passed only for the audit trail.
import { hasPermission, kpiPercent } from '@blp/shared';
import type { Request } from 'express';
import { withCtx, type Ctx, type Trx } from '../../db/knex';
import { bankTimezone, enabledModules } from '../../lib/bank';
import { branchUnits, flagThreshold, scopeUnits, type BranchUnit, type ScopeUser } from '../../lib/branches';
import { todayIn } from '../../lib/dates';
import { AppError, notFound } from '../../lib/errors';
import { visibleUnitIds } from '../../lib/scope';

export type Kpi = { id: string; key: string; label: string; unit: string; higherIsBetter: boolean };

export type Val = { plan: number | null; actual: number | null; pct: number | null };

export const activeKpis = async (trx: Trx, bankId: string): Promise<Kpi[]> =>
  trx('kpi_definitions')
    .where({ bank_id: bankId, is_active: true, source: 'branch_data' })
    .whereNull('archived_at')
    .orderBy('sort_order')
    .select('id', 'key', 'label', 'unit', 'higher_is_better');

export interface BranchRow {
  id: string;
  name: string;
  code: string | null;
  areaId: string | null;
  areaName: string | null;
  values: Record<string, Val>;
  change: Record<string, number | null>;
  flags: string[];
  flagged: boolean;
  score: number | null;
}

/** The dashboard table for one period. Also used by Today (flagged branches). */
export async function dashboardData(trx: Trx, u: ScopeUser, opts: { period?: string; areaId?: string }) {
  let branches: BranchUnit[] = await branchUnits(trx, u);
  if (opts.areaId) {
    const scope = await scopeUnits(trx, u);
    if (!scope.includes(opts.areaId)) throw new AppError('VALIDATION_ERROR', 'Choose an area in your scope', { areaId: 'Not in your area' });
    const under = new Set(await visibleUnitIds(trx, opts.areaId));
    branches = branches.filter((b) => under.has(b.id));
  }
  const kpis = await activeKpis(trx, u.bankId!);
  const threshold = await flagThreshold(trx, u.bankId);
  const ids = branches.map((b) => b.id);
  const periods: string[] = ids.length
    ? (await trx('kpi_values').whereIn('org_unit_id', ids).distinct('period_date').orderBy('period_date', 'desc').limit(26)).map((r: any) => r.periodDate)
    : [];
  const period = opts.period ?? periods[0] ?? null;
  const prevPeriod = period ? (periods.find((p) => p < period) ?? null) : null;
  const load = async (p: string | null) =>
    p && ids.length ? trx('kpi_values').whereIn('org_unit_id', ids).where('period_date', p).select('org_unit_id', 'kpi_id', 'plan', 'actual') : [];
  const [cur, prev] = await Promise.all([load(period), load(prevPeriod)]);
  // Build Maps for O(1) lookup instead of O(n) Array.find inside nested branch×KPI loops.
  const toMap = (rows: any[]) => new Map<string, any>(rows.map((r) => [`${r.orgUnitId}:${r.kpiId}`, r]));
  const curMap = toMap(cur);
  const prevMap = toMap(prev);
  const at = (m: Map<string, any>, unitId: string, kpiId: string) => m.get(`${unitId}:${kpiId}`);

  const rows: BranchRow[] = branches.map((b) => {
    const values: Record<string, Val> = {};
    const change: Record<string, number | null> = {};
    const flags: string[] = [];
    for (const k of kpis) {
      const v = at(curMap, b.id, k.id);
      const p = at(prevMap, b.id, k.id);
      const val = { plan: num(v?.plan), actual: num(v?.actual), pct: kpiPercent(num(v?.plan), num(v?.actual), k.higherIsBetter) };
      values[k.key] = val;
      const prevPct = kpiPercent(num(p?.plan), num(p?.actual), k.higherIsBetter);
      change[k.key] = val.pct != null && prevPct != null ? Math.round((val.pct - prevPct) * 10) / 10 : null;
      if (val.pct != null && val.pct < threshold) flags.push(k.key);
    }
    const pcts = Object.values(values)
      .map((v) => v.pct)
      .filter((x): x is number => x != null);
    return {
      id: b.id,
      name: b.name,
      code: b.code,
      areaId: b.parentId,
      areaName: b.parentName,
      values,
      change,
      flags,
      flagged: flags.length > 0,
      score: pcts.length ? Math.round((pcts.reduce((a, x) => a + Math.min(x, 150), 0) / pcts.length) * 10) / 10 : null,
    };
  });

  const areaIds = [...new Set(rows.map((r) => r.areaId).filter(Boolean))] as string[];
  const areas = areaIds.map((aid) => {
    const mine = rows.filter((r) => r.areaId === aid);
    const values: Record<string, Val> = {};
    for (const k of kpis)
      values[k.key] = aggregate(
        k,
        mine.map((r) => r.values[k.key]),
      );
    return { id: aid, name: mine[0].areaName, branchCount: mine.length, flaggedCount: mine.filter((r) => r.flagged).length, values };
  });
  const totals: Record<string, Val> = {};
  for (const k of kpis)
    totals[k.key] = aggregate(
      k,
      rows.map((r) => r.values[k.key]),
    );

  return {
    period,
    previousPeriod: prevPeriod,
    periods,
    threshold,
    kpis: kpis.map((k) => ({ key: k.key, label: k.label, unit: k.unit, higherIsBetter: k.higherIsBetter })),
    branches: rows,
    areas,
    totals,
    flaggedCount: rows.filter((r) => r.flagged).length,
    hasData: cur.length > 0,
  };
}

export function aggregate(k: Kpi, vals: { plan: number | null; actual: number | null }[]): Val {
  const plans = vals.map((v) => v.plan).filter((x): x is number => x != null);
  const actuals = vals.map((v) => v.actual).filter((x): x is number => x != null);
  const f = (xs: number[]) =>
    xs.length ? (k.unit === '%' ? Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 100) / 100 : xs.reduce((a, b) => a + b, 0)) : null;
  const plan = f(plans);
  const actual = f(actuals);
  return { plan, actual, pct: kpiPercent(plan, actual, k.higherIsBetter) };
}

export const num = (v: any) => (v == null ? null : Number(v));

/** One branch: KPIs by week, visits, findings and loans. */
export const getBranch = (ctx: Ctx, u: ScopeUser, unitId: string) =>
  withCtx(ctx, async (trx) => {
    if (!(await scopeUnits(trx, u)).includes(unitId)) throw notFound('Branch');
    const unit = await trx('org_units as o')
      .leftJoin('org_units as p', 'p.id', 'o.parent_id')
      .where('o.id', unitId)
      .first('o.id', 'o.name', 'o.code', 'p.name as area_name');
    const kpis = await activeKpis(trx, u.bankId!);
    const threshold = await flagThreshold(trx, u.bankId);
    const periods: string[] = (await trx('kpi_values').where('org_unit_id', unitId).distinct('period_date').orderBy('period_date', 'desc').limit(12))
      .map((r: any) => r.periodDate)
      .reverse();
    const vals = periods.length
      ? await trx('kpi_values').where('org_unit_id', unitId).whereIn('period_date', periods).select('kpi_id', 'period_date', 'plan', 'actual')
      : [];
    const series = kpis.map((k) => {
      const points = periods.map((p) => {
        const v = vals.find((x: any) => x.kpiId === k.id && x.periodDate === p);
        return { period: p, plan: num(v?.plan), actual: num(v?.actual), pct: kpiPercent(num(v?.plan), num(v?.actual), k.higherIsBetter) };
      });
      const last = points[points.length - 1] ?? null;
      return {
        key: k.key,
        label: k.label,
        unit: k.unit,
        higherIsBetter: k.higherIsBetter,
        latest: last,
        flagged: last?.pct != null && last.pct < threshold,
        points,
      };
    });

    const today = todayIn(await bankTimezone(trx, u.bankId));
    const modules = new Set(await enabledModules(trx, u.bankId));
    const can = (m: string, p: any) => modules.has(m as any) && hasPermission(u.role as any, p);
    const extra: any = {};
    if (can('watchlist', 'watchlist.use')) {
      const w = await trx('watchlist_loans').where('org_unit_id', unitId).whereNull('resolved_at').count('* as n').sum('amount as total').first();
      extra.watchlist = { count: Number(w?.n ?? 0), amount: Number(w?.total ?? 0) };
    }
    if (can('findings', 'findings.use')) {
      const f = await trx('audit_findings')
        .where('org_unit_id', unitId)
        .whereNull('deleted_at')
        .whereNot('status', 'closed')
        .select(trx.raw('count(*) as n'), trx.raw('count(*) filter (where due_date < ?) as overdue', [today]))
        .first();
      extra.findings = { open: Number(f?.n ?? 0), overdue: Number(f?.overdue ?? 0) };
    }
    if (modules.has('visits')) {
      extra.lastVisit =
        (await trx('visits')
          .where({ org_unit_id: unitId, status: 'completed' })
          .orderBy('completed_at', 'desc')
          .first('id', 'planned_date', 'score', 'completed_at')) ?? null;
    }
    if (can('customers', 'customers.use')) {
      extra.customers = Number((await trx('key_customers').where('org_unit_id', unitId).whereNull('deleted_at').count('* as n').first())?.n ?? 0);
    }
    return { unit, threshold, periods, series, ...extra };
  });

export const su = (req: any): ScopeUser => ({ id: req.user.id, bankId: req.user.bankId, role: req.user.role, unitId: req.user.unitId });

/** Database work for GET /dashboard/branches. */
export const getBranches = (ctx: Ctx, req: Request, q: { period?: string | undefined; areaId?: string | undefined }) =>
  withCtx(ctx, (trx) => dashboardData(trx, su(req), q));
