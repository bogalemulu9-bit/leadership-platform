// Model: budget and expenses. Each office has a yearly budget per category; expenses are recorded against it.
// When the organisation wants it, an expense goes through Approvals (Expense claim) and counts as spent once approved.
// Budgets are seen by the admin and by heads for their part of the structure; everyone sees their own expenses.
import { DEFAULT_BUDGET_SETTINGS, DEFAULT_EXPENSE_CATEGORIES, type BudgetSettings, type ExpenseStatus } from '@blp/shared';
import ExcelJS from 'exceljs';
import type { Request } from 'express';
import { withCtx, type Ctx, type Trx } from '../../db/knex';
import { removeItem } from '../../lib/listItems';
import { audit } from '../../lib/audit';
import { bankTimezone } from '../../lib/bank';
import { signDownload } from '../../lib/downloads';
import { todayIn } from '../../lib/dates';
import { AppError, forbidden, notFound } from '../../lib/errors';
import type { AuthUser } from '../../middleware/auth';
import { registerApprovalSource, submitIn, typesOf } from '../approvals/approvals.model';
import { notify } from '../notifications/notifications.model';
import { HEADS } from '../people/people.model';
import { type Unit, under, unitsOf, visibleUnits } from '../../lib/orgUnits';
import { periodOf } from '../performance/performance.model';

type Me = AuthUser;
const num = (v: any) => (v === null || v === undefined ? 0 : Number(v));
const birr = (n: number) => `${n.toLocaleString('en-US', { maximumFractionDigits: 2 })} ETB`;
const day = (d: any) => (d instanceof Date ? d.toISOString().slice(0, 10) : String(d).slice(0, 10));

/* ---------------- settings and categories ---------------- */

export async function settingsOf(trx: Trx, bankId: string): Promise<BudgetSettings> {
  const r = await trx('budget_settings').where('bank_id', bankId).first();
  return r ? { approvalRequired: r.approvalRequired, setBy: r.setBy, fiscalStartMonth: r.fiscalStartMonth, warnAt: r.warnAt } : { ...DEFAULT_BUDGET_SETTINGS };
}

/** The organisation's expense categories; withArchived also returns removed ones (for past spending). */
export async function categoriesOf(trx: Trx, bankId: string, withArchived = false) {
  let rows = await trx('expense_categories').where('bank_id', bankId).orderBy(['sort_order', 'name']);
  if (!rows.length) {
    await trx('expense_categories').insert(DEFAULT_EXPENSE_CATEGORIES.map((name, i) => ({ bank_id: bankId, name, sort_order: i })));
    rows = await trx('expense_categories').where('bank_id', bankId).orderBy(['sort_order', 'name']);
  }
  return rows
    .filter((c: any) => withArchived || !c.archivedAt)
    .map((c: any) => ({ id: c.id as string, name: c.name as string, description: (c.description ?? null) as string | null, active: c.active as boolean }));
}

/** The fiscal year of a day, e.g. FY2026 for July 2026 to June 2027 when the year starts in July. */
export const fiscalYearOf = (d: string, s: BudgetSettings) => periodOf(d, { period: 'year', fiscalStartMonth: s.fiscalStartMonth });

/** Database work for the setup screen (Super Admin or organisation admin). */
export const getSetup = (ctx: Ctx, bankId: string) =>
  withCtx(ctx, async (trx) => ({ settings: await settingsOf(trx, bankId), categories: await categoriesOf(trx, bankId) }));

export const saveSettings = (ctx: Ctx, bankId: string, b: BudgetSettings, req?: Request) =>
  withCtx(ctx, async (trx) => {
    const before = await settingsOf(trx, bankId);
    const row = { approval_required: b.approvalRequired, set_by: b.setBy, fiscal_start_month: b.fiscalStartMonth, warn_at: b.warnAt, updated_at: trx.fn.now() };
    await trx('budget_settings')
      .insert({ bank_id: bankId, ...row })
      .onConflict('bank_id')
      .merge(row);
    await audit(trx, ctx, 'update', 'budget_settings', bankId, { before, after: b, req, bankId });
    return settingsOf(trx, bankId);
  });

/** Add, rename or switch off categories. A category in use is switched off, never deleted. */
export const saveCategories = (
  ctx: Ctx,
  bankId: string,
  all: { id?: string | undefined; name: string; description?: string | null | undefined; active: boolean; remove?: boolean | undefined }[],
  req?: Request,
) =>
  withCtx(ctx, async (trx) => {
    await categoriesOf(trx, bankId);
    // Removed ones: deleted, or archived when budgets or expenses use them.
    for (const c of all.filter((c) => c.id && c.remove))
      await removeItem(trx, 'expense_categories', bankId, c.id!, [
        ['expenses', 'category_id'],
        ['budget_lines', 'category_id'],
      ]);
    const items = all.filter((c) => !c.remove);
    const names = items.map((i) => i.name.trim().toLowerCase());
    if (new Set(names).size !== names.length) throw new AppError('VALIDATION_ERROR', 'Two categories have the same name', { items: 'Duplicate' });
    for (const [i, c] of items.entries()) {
      if (c.id) {
        const n = await trx('expense_categories')
          .where({ id: c.id, bank_id: bankId })
          .whereNull('archived_at')
          .update({ name: c.name.trim(), description: c.description ?? null, active: c.active, sort_order: i });
        if (!n) throw notFound('Category');
      } else
        await trx('expense_categories').insert({ bank_id: bankId, name: c.name.trim(), description: c.description ?? null, active: c.active, sort_order: i });
    }
    await audit(trx, ctx, 'update', 'expense_categories', bankId, { after: { count: items.length }, req, bankId });
    return categoriesOf(trx, bankId);
  });

/* ---------------- who sees which office ---------------- */

/** May this person set the budget of this office? The admin always; heads for offices below theirs when allowed. */
function canSet(me: Me, s: BudgetSettings, units: Unit[], unitId: string) {
  if (me.role === 'bank_admin') return true;
  if (s.setBy !== 'admin_and_heads' || !HEADS.includes(me.role as any) || !me.unitId || me.unitId === unitId) return false;
  const mine = units.find((u) => u.id === me.unitId);
  const unit = units.find((u) => u.id === unitId);
  return !!mine && !!unit && under(unit.path, mine.path);
}

/* ---------------- the budget of an office ---------------- */

/** Budget, approved spending and waiting spending per category for an office and everything under it. */
async function totals(trx: Trx, bankId: string, unitIds: string[], year: string) {
  const lines = await trx('budget_lines')
    .where({ bank_id: bankId, fiscal_year: year })
    .whereIn('org_unit_id', unitIds)
    .select('org_unit_id', 'category_id', 'amount');
  const spent = await trx('expenses')
    .where({ bank_id: bankId, fiscal_year: year })
    .whereIn('org_unit_id', unitIds)
    .whereIn('status', ['approved', 'pending'])
    .groupBy('org_unit_id', 'category_id', 'status')
    .select('org_unit_id', 'category_id', 'status')
    .sum('amount as total');
  return { lines, spent };
}

function sumBy(rows: any[], f: (r: any) => boolean, field = 'amount') {
  return rows.filter(f).reduce((a, r) => a + num(r[field]), 0);
}

const line = (budget: number, spent: number, pending: number) => ({
  budget,
  spent,
  pending,
  left: budget - spent,
  pct: budget > 0 ? Math.round((spent / budget) * 100) : null,
});

/** Database work for GET /budget: one office's budget against spending, by category and by the offices under it. */
export const overview = (ctx: Ctx, me: Me, q: { year?: string | undefined; unitId?: string | undefined }) =>
  withCtx(ctx, async (trx) => overviewIn(trx, me, q));

async function overviewIn(trx: Trx, me: Me, q: { year?: string | undefined; unitId?: string | undefined }) {
  const s = await settingsOf(trx, me.bankId!);
  const today = todayIn(await bankTimezone(trx, me.bankId));
  const current = fiscalYearOf(today, s);
  const years = [-1, 0, 1]
    .map((n) => periodOf(today, { period: 'year', fiscalStartMonth: s.fiscalStartMonth }, n))
    .map((p) => ({ key: p.key, label: p.label }));
  const year = q.year ?? current.key;
  if (!/^FY\d{4}$/.test(year)) throw new AppError('VALIDATION_ERROR', 'This year is not known', { year: 'Choose a year' });
  const all = await unitsOf(trx, me.bankId!);
  const visible = visibleUnits(me, all);
  if (!visible.length) return { canSee: false as const, years, year, settings: s };
  const unit = q.unitId ? visible.find((u) => u.id === q.unitId) : (visible.find((u) => u.id === me.unitId) ?? visible[0]);
  if (!unit) throw notFound('Office');
  const subtree = all.filter((u) => under(u.path, unit.path));
  const ids = subtree.map((u) => u.id);
  const cats = await categoriesOf(trx, me.bankId!, true);
  const { lines, spent } = await totals(trx, me.bankId!, ids, year);
  const byCat = cats
    .map((c) => {
      const b = sumBy(lines, (l) => l.categoryId === c.id);
      const sp = sumBy(spent, (x) => x.categoryId === c.id && x.status === 'approved', 'total');
      const pe = sumBy(spent, (x) => x.categoryId === c.id && x.status === 'pending', 'total');
      return {
        categoryId: c.id,
        name: c.name,
        active: c.active,
        ...line(b, sp, pe),
        own: num(lines.find((l) => l.categoryId === c.id && l.orgUnitId === unit.id)?.amount),
      };
    })
    .filter((c) => c.active || c.budget || c.spent || c.pending);
  const children = all
    .filter((u) => u.parentId === unit.id)
    .map((u) => {
      const sub = all.filter((x) => under(x.path, u.path)).map((x) => x.id);
      return {
        id: u.id,
        name: u.name,
        ...line(
          sumBy(lines, (l) => sub.includes(l.orgUnitId)),
          sumBy(spent, (x) => sub.includes(x.orgUnitId) && x.status === 'approved', 'total'),
          sumBy(spent, (x) => sub.includes(x.orgUnitId) && x.status === 'pending', 'total'),
        ),
      };
    })
    .sort((a, b) => (b.pct ?? -1) - (a.pct ?? -1));
  const total = line(
    byCat.reduce((a, c) => a + c.budget, 0),
    byCat.reduce((a, c) => a + c.spent, 0),
    byCat.reduce((a, c) => a + c.pending, 0),
  );
  const ownTotal = sumBy(lines, (l) => l.orgUnitId === unit.id);
  return {
    canSee: true as const,
    years,
    year,
    settings: s,
    unit: { id: unit.id, name: unit.name, parentId: visible.some((u) => u.id === unit.parentId) ? unit.parentId : null },
    units: visible.map((u) => ({ id: u.id, name: u.name, depth: u.path.split('.').length })),
    total,
    // The office's own budget lines; the rest is the offices under it.
    ownBudget: ownTotal,
    categories: byCat,
    children,
    canSet: canSet(me, s, all, unit.id),
  };
}

/** Database work for PUT /budget/lines: set one office's budget for a year, per category. */
export const setLines = (ctx: Ctx, me: Me, b: { unitId: string; year: string; items: { categoryId: string; amount: number }[] }, req?: Request) =>
  withCtx(ctx, async (trx) => {
    const s = await settingsOf(trx, me.bankId!);
    const all = await unitsOf(trx, me.bankId!);
    if (!all.some((u) => u.id === b.unitId)) throw notFound('Office');
    if (!canSet(me, s, all, b.unitId)) throw forbidden();
    const cats = new Set((await categoriesOf(trx, me.bankId!)).map((c) => c.id));
    for (const i of b.items) {
      if (!cats.has(i.categoryId)) throw new AppError('VALIDATION_ERROR', 'Choose a category of your organisation', { items: 'Not found' });
      await trx('budget_lines')
        .insert({ bank_id: me.bankId, org_unit_id: b.unitId, fiscal_year: b.year, category_id: i.categoryId, amount: i.amount, updated_by: me.id })
        .onConflict(['org_unit_id', 'fiscal_year', 'category_id'])
        .merge({ amount: i.amount, updated_by: me.id, updated_at: trx.fn.now() });
    }
    const total = b.items.reduce((a, i) => a + i.amount, 0);
    await audit(trx, ctx, 'update', 'budget_lines', b.unitId, { after: { year: b.year, lines: b.items.length, total }, req });
    return { ok: true };
  });

/** Spending against the budget line of one expense's office and category (with everything above it that has a line). */
async function budgetLine(trx: Trx, e: { bankId: string; orgUnitId: string; categoryId: string; fiscalYear: string }) {
  const b = await trx('budget_lines').where({ org_unit_id: e.orgUnitId, category_id: e.categoryId, fiscal_year: e.fiscalYear }).first('amount');
  const sp = await trx('expenses')
    .where({ org_unit_id: e.orgUnitId, category_id: e.categoryId, fiscal_year: e.fiscalYear })
    .whereIn('status', ['approved', 'pending'])
    .groupBy('status')
    .select('status')
    .sum('amount as total');
  return {
    budget: b ? num(b.amount) : null,
    spent: num(sp.find((x: any) => x.status === 'approved')?.total),
    pending: num(sp.find((x: any) => x.status === 'pending')?.total),
  };
}

/* ---------------- expenses ---------------- */

export interface ExpenseInput {
  amount: number;
  categoryId: string;
  description: string;
  spentOn?: string | undefined;
  vendor?: string | null | undefined;
  unitId?: string | undefined;
  fileIds?: string[] | undefined;
}

/** Database work for POST /budget/expenses. */
export const createExpense = (ctx: Ctx, me: Me, b: ExpenseInput, req?: Request) =>
  withCtx(ctx, async (trx) => {
    const s = await settingsOf(trx, me.bankId!);
    const today = todayIn(await bankTimezone(trx, me.bankId));
    const spentOn = b.spentOn ?? today;
    if (spentOn > today) throw new AppError('VALIDATION_ERROR', 'The date is in the future', { spentOn: 'Check the date' });
    const all = await unitsOf(trx, me.bankId!);
    const unitId = b.unitId ?? me.unitId;
    if (!unitId) throw new AppError('VALIDATION_ERROR', 'Choose the office', { unitId: 'Required' });
    if (unitId !== me.unitId && !visibleUnits(me, all).some((u) => u.id === unitId))
      throw new AppError('VALIDATION_ERROR', 'Choose your office or one under it', { unitId: 'Not allowed' });
    const cat = await trx('expense_categories').where({ id: b.categoryId, bank_id: me.bankId, active: true }).first('name');
    if (!cat) throw new AppError('VALIDATION_ERROR', 'Choose a category', { categoryId: 'Not found' });
    for (const f of b.fileIds ?? []) {
      const file = await trx('files').where({ id: f, bank_id: me.bankId, owner_id: me.id }).first('id');
      if (!file) throw new AppError('VALIDATION_ERROR', 'Upload the receipt again', { fileIds: 'Not found' });
    }
    const year = fiscalYearOf(spentOn, s).key;
    const [e] = await trx('expenses')
      .insert({
        bank_id: me.bankId,
        org_unit_id: unitId,
        category_id: b.categoryId,
        fiscal_year: year,
        amount: b.amount,
        spent_on: spentOn,
        description: b.description,
        vendor: b.vendor ?? null,
        receipt_ids: b.fileIds ?? [],
        status: s.approvalRequired ? 'pending' : 'approved',
        decided_at: s.approvalRequired ? null : trx.fn.now(),
        created_by: me.id,
      })
      .returning('*');
    let approvalId: string | null = null;
    if (s.approvalRequired) {
      const types = (await typesOf(trx, me.bankId!)).filter((t) => t.active);
      const type = types.find((t) => t.key === 'expense') ?? types.find((t) => t.hasAmount) ?? types[0];
      if (!type) throw new AppError('VALIDATION_ERROR', 'Ask the admin to switch on the Expense claim approval');
      const r = await submitIn(trx, ctx, me, {
        typeId: type.id,
        title: `${cat.name}: ${b.description}`.slice(0, 200),
        details: [b.vendor ? `Paid to ${b.vendor}` : null, `Spent on ${spentOn}`].filter(Boolean).join(' · '),
        amount: b.amount,
        fileIds: b.fileIds ?? [],
        sourceType: 'expense',
        sourceId: e.id,
      });
      approvalId = r.id;
      await trx('expenses').where('id', e.id).update({ approval_id: approvalId });
    }
    await audit(trx, ctx, 'create', 'expenses', e.id, { after: { amount: b.amount, category: cat.name, year, approval: !!approvalId }, req });
    return { id: e.id as string, status: e.status as ExpenseStatus, approvalId };
  });

const expenseBase = (trx: Trx) =>
  trx('expenses as e')
    .join('expense_categories as c', 'c.id', 'e.category_id')
    .join('org_units as o', 'o.id', 'e.org_unit_id')
    .join('users as u', 'u.id', 'e.created_by')
    .select('e.*', 'c.name as category_name', 'o.name as unit_name', 'u.full_name as by_name');

const expenseOut = (e: any) => ({
  id: e.id,
  amount: num(e.amount),
  category: e.categoryName,
  office: e.unitName,
  description: e.description,
  vendor: e.vendor,
  spentOn: day(e.spentOn),
  status: e.status as ExpenseStatus,
  approvalId: e.approvalId,
  by: e.byName,
  receipts: (e.receiptIds ?? []).length,
});

/** Database work for GET /budget/expenses: mine, or (admin and heads) the offices I see, optionally one office and category. */
export const listExpenses = (
  ctx: Ctx,
  me: Me,
  q: { box?: 'mine' | 'office' | undefined; unitId?: string | undefined; categoryId?: string | undefined; year?: string | undefined },
) =>
  withCtx(ctx, async (trx) => {
    const base = expenseBase(trx)
      .where('e.bank_id', me.bankId)
      .orderBy([
        { column: 'e.spent_on', order: 'desc' },
        { column: 'e.created_at', order: 'desc' },
      ])
      .limit(300);
    if ((q.box ?? 'mine') === 'mine') base.where('e.created_by', me.id);
    else {
      const all = await unitsOf(trx, me.bankId!);
      const visible = visibleUnits(me, all);
      if (!visible.length) throw forbidden();
      let ids = visible.map((u) => u.id);
      if (q.unitId) {
        const root = visible.find((u) => u.id === q.unitId);
        if (!root) throw notFound('Office');
        ids = all.filter((u) => under(u.path, root.path)).map((u) => u.id);
      }
      base.whereIn('e.org_unit_id', ids);
    }
    if (q.categoryId) base.where('e.category_id', q.categoryId);
    if (q.year) base.where('e.fiscal_year', q.year);
    return (await base).map(expenseOut);
  });

/** Receipts of an expense that did not go through Approvals: a five-minute link, for the one who recorded it and those who see the office. */
export const receiptLink = (ctx: Ctx, me: Me, id: string, fileId: string) =>
  withCtx(ctx, async (trx) => {
    const e = await trx('expenses').where({ id, bank_id: me.bankId }).first();
    if (!e) throw notFound('Expense');
    const sees = e.createdBy === me.id || visibleUnits(me, await unitsOf(trx, me.bankId!)).some((u) => u.id === e.orgUnitId);
    if (!sees || !(e.receiptIds ?? []).includes(fileId)) throw notFound('Receipt');
    return { path: `/api/v1/public/download/${signDownload({ sub: me.id, bid: me.bankId!, what: 'expense-receipt', arg: `${id}:${fileId}` })}` };
  });

export async function receiptFor(trx: Trx, me: Me, arg: string) {
  const [id, fileId] = arg.split(':');
  const e = id ? await trx('expenses').where({ id, bank_id: me.bankId }).first() : null;
  if (!e || !fileId || !(e.receiptIds ?? []).includes(fileId)) return null;
  const sees = e.createdBy === me.id || visibleUnits(me, await unitsOf(trx, me.bankId!)).some((u) => u.id === e.orgUnitId);
  return sees ? trx('files').where('id', fileId).first('storage_key', 'file_name', 'mime_type') : null;
}

/** The budget page as Excel: categories, then the offices under it. */
export const overviewXlsx = (ctx: Ctx, me: Me, arg: string) =>
  withCtx(ctx, async (trx) => {
    const [year, unitId] = arg.split(':');
    const o = await overviewIn(trx, me, { year, unitId: unitId || undefined });
    if (!o.canSee) throw forbidden();
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet(`${o.year}`);
    ws.columns = [
      { header: 'Category / office', key: 'name', width: 34 },
      { header: 'Budget (ETB)', key: 'budget', width: 16 },
      { header: 'Spent (ETB)', key: 'spent', width: 16 },
      { header: 'Waiting approval (ETB)', key: 'pending', width: 20 },
      { header: 'Left (ETB)', key: 'left', width: 16 },
      { header: 'Used %', key: 'pct', width: 9 },
    ];
    ws.getRow(1).font = { bold: true };
    ws.addRow({ name: `${o.unit.name} · ${o.year}` }).font = { bold: true };
    for (const c of o.categories) ws.addRow(c);
    ws.addRow({ name: 'Total', ...o.total }).font = { bold: true };
    if (o.children.length) {
      ws.addRow({});
      ws.addRow({ name: 'Offices under it' }).font = { bold: true };
      for (const c of o.children) ws.addRow(c);
    }
    for (const col of ['budget', 'spent', 'pending', 'left']) ws.getColumn(col).numFmt = '#,##0.00';
    return Buffer.from(await wb.xlsx.writeBuffer());
  });

export const exportLink = (me: Me, year: string, unitId?: string) => ({
  path: `/api/v1/public/download/${signDownload({ sub: me.id, bid: me.bankId!, what: 'budget', arg: `${year}:${unitId ?? ''}` })}`,
});

/** For Today: offices I look after whose spending has reached the warning level this year. */
export async function overBudget(trx: Trx, me: Me) {
  const all = await unitsOf(trx, me.bankId!);
  const visible = visibleUnits(me, all);
  if (!visible.length) return [];
  const s = await settingsOf(trx, me.bankId!);
  const year = fiscalYearOf(todayIn(await bankTimezone(trx, me.bankId)), s).key;
  const rows = await trx('budget_lines as b')
    .join('expense_categories as c', 'c.id', 'b.category_id')
    .join('org_units as o', 'o.id', 'b.org_unit_id')
    .leftJoin(
      trx('expenses')
        .where({ fiscal_year: year, status: 'approved' })
        .groupBy('org_unit_id', 'category_id')
        .select('org_unit_id', 'category_id')
        .sum('amount as spent')
        .as('x'),
      function () {
        this.on('x.org_unit_id', 'b.org_unit_id').andOn('x.category_id', 'b.category_id');
      },
    )
    .where({ 'b.fiscal_year': year })
    .where('b.amount', '>', 0)
    .whereIn(
      'b.org_unit_id',
      visible.map((u) => u.id),
    )
    .select('o.id as unit_id', 'o.name as unit', 'c.name as category', 'b.amount', 'x.spent');
  return rows
    .map((r: any) => ({
      unitId: r.unitId,
      office: r.unit,
      category: r.category,
      budget: num(r.amount),
      spent: num(r.spent),
      pct: Math.round((num(r.spent) / num(r.amount)) * 100),
    }))
    .filter((r) => r.pct >= s.warnAt)
    .sort((a, b) => b.pct - a.pct)
    .slice(0, 5);
}

/* ---------------- following the approval ---------------- */

registerApprovalSource('expense', {
  async sync(trx, r) {
    const status: ExpenseStatus =
      r.status === 'approved' ? 'approved' : r.status === 'rejected' ? 'rejected' : r.status === 'cancelled' ? 'cancelled' : 'pending';
    const e = await trx('expenses').where('id', r.sourceId).first();
    if (!e) return;
    const patch: Record<string, unknown> = { status, decided_at: status === 'pending' ? null : trx.fn.now() };
    if (r.amount !== null && r.amount > 0) patch.amount = r.amount;
    await trx('expenses').where('id', r.sourceId).update(patch);
    // Tell the office head when an approved expense takes a budget line over the warning level.
    if (status === 'approved') {
      const s = await settingsOf(trx, e.bankId);
      const l = await budgetLine(trx, e);
      if (l.budget && l.spent / l.budget >= s.warnAt / 100) {
        const head = await trx('users').where({ org_unit_id: e.orgUnitId, status: 'active' }).whereIn('role_key', HEADS).first('id');
        const cat = await trx('expense_categories').where('id', e.categoryId).first('name');
        if (head)
          await notify(trx, e.bankId, head.id, {
            event: 'budget.warning',
            title: `${cat?.name ?? 'Budget'}: ${Math.round((l.spent / l.budget) * 100)}% of the budget used`,
            body: `${birr(l.spent)} of ${birr(l.budget)} (${e.fiscalYear})`,
            link: '/budget',
          });
      }
    }
  },
  async notes(trx, sourceId) {
    const e = await trx('expenses as e')
      .join('expense_categories as c', 'c.id', 'e.category_id')
      .join('org_units as o', 'o.id', 'e.org_unit_id')
      .where('e.id', sourceId)
      .first('e.*', 'c.name as category_name', 'o.name as unit_name');
    if (!e) return [];
    const l = await budgetLine(trx, e);
    const head = `${e.categoryName} · ${e.unitName} · ${e.fiscalYear}`;
    if (l.budget === null) return [{ text: head, sub: 'No budget set for this', warn: true }];
    const after = l.spent + (e.status === 'pending' ? num(e.amount) : 0);
    const pct = l.budget > 0 ? Math.round((after / l.budget) * 100) : 100;
    const s = await settingsOf(trx, e.bankId);
    return [
      { text: head, sub: `Budget ${birr(l.budget)} · spent ${birr(l.spent)} · left ${birr(l.budget - l.spent)}` },
      ...(e.status === 'pending' ? [{ text: `With this expense: ${pct}% of the budget used`, warn: pct >= s.warnAt }] : []),
    ];
  },
});
