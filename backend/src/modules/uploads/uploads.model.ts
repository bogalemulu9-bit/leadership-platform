// Model: data access for uploads: queries, columns, types and data rules. Controllers call these; the request is passed only for the audit trail.
import { looksLikeAccountNumber } from '@blp/shared';
import ExcelJS from 'exceljs';
import type { Request } from 'express';
import { withCtx, type Ctx, type Trx } from '../../db/knex';
import { audit } from '../../lib/audit';
import { bankTimezone } from '../../lib/bank';
import { branchUnits, scopeUnits, type ScopeUser } from '../../lib/branches';
import { sha256 } from '../../lib/crypto';
import { todayIn } from '../../lib/dates';
import { AppError, notFound } from '../../lib/errors';
import type { AuthUser } from '../../middleware/auth';
import { normHeader, toIsoDate, toNumber, type Cell } from './parse.service';

export const KINDS = ['kpi', 'watchlist'] as const;

export type Kind = (typeof KINDS)[number];

export interface FieldDef {
  key: string;
  label: string; // default column header
  required?: boolean;
}

/** The columns a file of this kind may have. KPI columns follow the bank's KPI list. */
export async function fieldsFor(trx: Trx, bankId: string, kind: Kind): Promise<FieldDef[]> {
  if (kind === 'watchlist') {
    return [
      { key: 'branchCode', label: 'Branch code', required: true },
      { key: 'borrower', label: 'Borrower name', required: true },
      { key: 'amount', label: 'Amount', required: true },
      { key: 'daysOverdue', label: 'Days overdue' },
      { key: 'nextAction', label: 'Next action' },
      { key: 'nextActionDate', label: 'Next action date' },
    ];
  }
  const kpis = await trx('kpi_definitions').where({ bank_id: bankId, is_active: true, source: 'branch_data' }).orderBy('sort_order');
  return [
    { key: 'branchCode', label: 'Branch code', required: true },
    ...kpis.flatMap((k: any) => [
      { key: `${k.key}.plan`, label: `${k.label} plan` },
      { key: `${k.key}.actual`, label: `${k.label} actual` },
    ]),
  ];
}

export async function mappingFor(trx: Trx, bankId: string, kind: Kind): Promise<Record<string, string>> {
  const m = await trx('upload_mappings').where({ bank_id: bankId, kind }).first('mapping');
  return m?.mapping ?? {};
}

export async function moduleOn(trx: Trx, bankId: string, kind: Kind) {
  const row = await trx('bank_modules').where({ bank_id: bankId, module_key: moduleOf[kind] }).first('enabled');
  if (!row?.enabled) throw new AppError('MODULE_DISABLED', 'This module is switched off for your bank');
}

export async function buildTemplate(trx: Trx, u: ScopeUser, kind: Kind): Promise<Buffer> {
  const fields = await fieldsFor(trx, u.bankId!, kind);
  const mapping = await mappingFor(trx, u.bankId!, kind);
  const branches = await branchUnits(trx, u);
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Bank Leadership Platform';
  const ws = wb.addWorksheet(kind === 'kpi' ? 'Branch KPIs' : 'Overdue loans');
  const headers = fields.map((f) => mapping[f.key] || f.label);
  headers.splice(1, 0, 'Branch name');
  ws.addRow(headers);
  const head = ws.getRow(1);
  head.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  head.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0B2F5B' } };
  ws.columns.forEach((c, i) => (c.width = i === 1 ? 26 : 18));
  if (kind === 'kpi') for (const b of branches) ws.addRow([b.code ?? '', b.name]);
  else ws.addRow([branches[0]?.code ?? 'BR-001', branches[0]?.name ?? 'Example branch', 'Example Trading PLC', 1250000, 95, 'Call the borrower', null]);
  ws.views = [{ state: 'frozen', ySplit: 1 }];
  const note = wb.addWorksheet('How to fill');
  note.addRows([
    ['Fill one row per ' + (kind === 'kpi' ? 'branch.' : 'overdue loan.')],
    ['Use the branch code shown in the app (Bank Admin > Structure). The branch name column is only for reading.'],
    ['Numbers can have commas. Leave a cell empty if you do not have the figure.'],
    ...(kind === 'watchlist'
      ? [['Never enter account numbers. Borrower name, amount and days overdue are enough.'], ['Dates as YYYY-MM-DD or DD/MM/YYYY.']]
      : []),
  ]);
  note.getColumn(1).width = 100;
  return Buffer.from(await wb.xlsx.writeBuffer());
}

export type RowError = { row: number; field?: string; message: string };

/** Database work for GET /uploads. */
export const list = (ctx: Ctx, user: AuthUser, q: { kind: 'kpi' | 'watchlist' }) =>
  withCtx(ctx, async (trx) => {
    await moduleOn(trx, user.bankId!, q.kind);
    const fields = await fieldsFor(trx, user.bankId!, q.kind);
    const mapping = await mappingFor(trx, user.bankId!, q.kind);
    const recent = await trx('uploads as u')
      .join('users as p', 'p.id', 'u.uploaded_by')
      .where({ 'u.bank_id': user.bankId, 'u.kind': q.kind })
      .whereNot('u.status', 'discarded')
      .orderBy('u.created_at', 'desc')
      .limit(10)
      .select(
        'u.id',
        'u.file_name',
        'u.period_date',
        'u.status',
        'u.row_count',
        'u.error_count',
        'u.created_at',
        'u.imported_at',
        'p.full_name as uploaded_by_name',
      );
    return { fields: fields.map((f) => ({ ...f, header: mapping[f.key] || f.label })), recent };
  });

/** Database work for POST /uploads/preview. */
export const preview = (
  ctx: Ctx,
  u: ScopeUser,
  q: { kind: 'kpi' | 'watchlist'; periodDate?: string | undefined },
  table: { headers: string[]; rows: Cell[][] },
  fileId: `${string}-${string}-${string}-${string}-${string}`,
  key: string,
  file: Express.Multer.File,
) =>
  withCtx(ctx, async (trx) => {
    await moduleOn(trx, u.bankId!, q.kind);
    const period = q.periodDate ?? todayIn(await bankTimezone(trx, u.bankId));
    const fields = await fieldsFor(trx, u.bankId!, q.kind);
    const mapping = await mappingFor(trx, u.bankId!, q.kind);

    // Match columns: the bank's own header name first, then the default name.
    const col: Record<string, number> = {};
    const normed = table.headers.map(normHeader);
    for (const f of fields) {
      const names = [mapping[f.key], f.label].filter(Boolean).map((s) => normHeader(s!));
      const i = normed.findIndex((h) => h && names.includes(h));
      if (i >= 0) col[f.key] = i;
    }
    const missing = fields.filter((f) => f.required && col[f.key] === undefined);
    if (missing.length) {
      throw new AppError(
        'VALIDATION_ERROR',
        `Missing column: ${missing.map((m) => mapping[m.key] || m.label).join(', ')}. Download the template or ask your Bank Admin to set the column names.`,
        { file: 'Missing columns' },
      );
    }
    if (q.kind === 'kpi' && Object.keys(col).length < 2)
      throw new AppError('VALIDATION_ERROR', 'No KPI columns found. Use the template headers, for example "Deposits plan" and "Deposits actual".', {
        file: 'No KPI columns',
      });

    // Branch codes (or names) the user may load data for.
    const allUnits = await trx('org_units').where('bank_id', u.bankId).select('id', 'name', 'code');
    const inScope = new Set(await scopeUnits(trx, u));
    const byCode = new Map<string, any>();
    for (const o of allUnits) {
      if (o.code) byCode.set(o.code.trim().toUpperCase(), o);
      byCode.set(`NAME:${o.name.trim().toUpperCase()}`, o);
    }

    const errors: RowError[] = [];
    const rows: any[] = [];
    const seen = new Set<string>();
    table.rows.forEach((r, idx) => {
      const rowNo = idx + 2;
      const get = (k: string): Cell => (col[k] === undefined ? null : (r[col[k]] ?? null));
      const code = String(get('branchCode') ?? '')
        .trim()
        .toUpperCase();
      const unit = code ? (byCode.get(code) ?? byCode.get(`NAME:${code}`)) : null;
      const rowErrors: RowError[] = [];
      if (!code) rowErrors.push({ row: rowNo, field: 'branchCode', message: 'Branch code is empty' });
      else if (!unit) rowErrors.push({ row: rowNo, field: 'branchCode', message: `No branch with code ${code}` });
      else if (!inScope.has(unit.id)) rowErrors.push({ row: rowNo, field: 'branchCode', message: `${unit.name} is outside your area` });

      const out: any = { row: rowNo, unitId: unit?.id, unitName: unit?.name };
      if (q.kind === 'kpi') {
        if (unit && seen.has(unit.id)) rowErrors.push({ row: rowNo, field: 'branchCode', message: `${unit.name} appears twice` });
        if (unit) seen.add(unit.id);
        out.values = {};
        for (const f of fields.slice(1)) {
          if (col[f.key] === undefined) continue;
          const n = toNumber(get(f.key));
          if (Number.isNaN(n)) rowErrors.push({ row: rowNo, field: f.key, message: `${mapping[f.key] || f.label} is not a number` });
          else if (n !== null) out.values[f.key] = n;
        }
      } else {
        const borrower = String(get('borrower') ?? '').trim();
        const amount = toNumber(get('amount'));
        const days = toNumber(get('daysOverdue'));
        const date = toIsoDate(get('nextActionDate'));
        if (!borrower) rowErrors.push({ row: rowNo, field: 'borrower', message: 'Borrower name is empty' });
        else if (looksLikeAccountNumber(borrower))
          rowErrors.push({ row: rowNo, field: 'borrower', message: 'Looks like an account number. Enter the name only.' });
        if (amount === null || Number.isNaN(amount)) rowErrors.push({ row: rowNo, field: 'amount', message: 'Amount must be a number' });
        if (Number.isNaN(days)) rowErrors.push({ row: rowNo, field: 'daysOverdue', message: 'Days overdue must be a number' });
        if (date === 'invalid') rowErrors.push({ row: rowNo, field: 'nextActionDate', message: 'Date not understood; use YYYY-MM-DD' });
        const action = String(get('nextAction') ?? '').trim();
        if (looksLikeAccountNumber(action)) rowErrors.push({ row: rowNo, field: 'nextAction', message: 'Remove the account number' });
        Object.assign(out, {
          borrower: borrower.slice(0, 200),
          amount,
          daysOverdue: days === null || Number.isNaN(days) ? null : Math.round(days),
          nextAction: action.slice(0, 300) || null,
          nextActionDate: date === 'invalid' ? null : date,
        });
      }
      out.ok = rowErrors.length === 0;
      errors.push(...rowErrors);
      rows.push(out);
    });

    await trx('files').insert({
      id: fileId,
      bank_id: u.bankId,
      owner_id: u.id,
      is_private: true,
      storage_key: key,
      file_name: file.originalname.slice(0, 200),
      mime_type: file.mimetype || 'application/octet-stream',
      size_bytes: file.size,
      sha256: sha256(file.buffer),
    });
    const [up] = await trx('uploads')
      .insert({
        bank_id: u.bankId,
        kind: q.kind,
        file_id: fileId,
        file_name: file.originalname.slice(0, 200),
        period_date: period,
        uploaded_by: u.id,
        row_count: rows.length,
        error_count: rows.filter((r) => !r.ok).length,
        errors: JSON.stringify(errors.slice(0, 500)),
        parsed_rows: JSON.stringify(rows),
      })
      .returning(['id', 'kind', 'period_date', 'status', 'row_count', 'error_count', 'file_name']);
    return {
      ...up,
      okCount: rows.filter((r) => r.ok).length,
      columns: fields.filter((f) => col[f.key] !== undefined).map((f) => ({ key: f.key, header: table.headers[col[f.key]] })),
      ignoredColumns: table.headers.filter((h, i) => h && !Object.values(col).includes(i)),
      errors: errors.slice(0, 200),
      sample: rows.slice(0, 30),
    };
  });

/** Database work for POST /uploads/:id/discard. */
export const discard = (ctx: Ctx, user: AuthUser, id: string) =>
  withCtx(ctx, async (trx) => {
    const n = await trx('uploads').where({ id, uploaded_by: user.id, status: 'validated' }).update({ status: 'discarded', parsed_rows: '[]' });
    if (!n) throw notFound('Upload');
  });

export const moduleOf: Record<Kind, string> = { kpi: 'dashboard', watchlist: 'watchlist' };

/** Database work for POST /uploads/:id/import. */
export const runImport = (ctx: Ctx, req: Request, id: string, u: ScopeUser) =>
  withCtx(ctx, async (trx) => {
    const up = await trx('uploads').where({ id, uploaded_by: u.id }).forUpdate().first();
    if (!up) throw notFound('Upload');
    if (up.status !== 'validated') throw new AppError('CONFLICT', 'This file was already imported or discarded');
    const rows = (up.parsedRows as any[]).filter((r) => r.ok);
    if (!rows.length) throw new AppError('VALIDATION_ERROR', 'No correct rows to import. Fix the file and upload it again.');
    let imported = 0;
    let resolved = 0;
    if (up.kind === 'kpi') {
      const kpis = await trx('kpi_definitions').where({ bank_id: u.bankId, source: 'branch_data' });
      const byKey = new Map(kpis.map((k: any) => [k.key, k.id]));
      // Collect all KPI rows first, then bulk-upsert in a single statement instead of one per cell.
      const kpiInserts: { bank_id: string; upload_id: string; org_unit_id: string; kpi_id: string; period_date: string; plan: number | null; actual: number | null }[] = [];
      for (const r of rows) {
        const perKpi: Record<string, { plan?: number; actual?: number }> = {};
        for (const [k, v] of Object.entries(r.values as Record<string, number>)) {
          const [kpiKey, part] = k.split('.');
          (perKpi[kpiKey] ??= {})[part as 'plan' | 'actual'] = v;
        }
        for (const [kpiKey, v] of Object.entries(perKpi)) {
          const kpiId = byKey.get(kpiKey);
          if (!kpiId) continue;
          kpiInserts.push({ bank_id: u.bankId!, upload_id: id, org_unit_id: r.unitId, kpi_id: kpiId, period_date: up.periodDate, plan: v.plan ?? null, actual: v.actual ?? null });
          imported++;
        }
      }
      if (kpiInserts.length) {
        await trx('kpi_values')
          .insert(kpiInserts)
          .onConflict(['org_unit_id', 'kpi_id', 'period_date'])
          .merge({
            upload_id: trx.raw('excluded.upload_id'),
            // Preserve existing value when the new file omits that column (null = not provided).
            plan: trx.raw('CASE WHEN excluded.plan IS NOT NULL THEN excluded.plan ELSE kpi_values.plan END'),
            actual: trx.raw('CASE WHEN excluded.actual IS NOT NULL THEN excluded.actual ELSE kpi_values.actual END'),
          });
      }
    } else {
      const units = [...new Set(rows.map((r) => r.unitId))];
      const active = await trx('watchlist_loans').whereIn('org_unit_id', units).whereNull('resolved_at');
      const key = (unitId: string, name: string) => `${unitId}|${name.trim().toLowerCase()}`;
      const byKey = new Map(active.map((l: any) => [key(l.orgUnitId, l.borrowerName), l]));
      const touched = new Set<string>();
      const toUpdate: Array<{ id: string; fields: Record<string, unknown> }> = [];
      const toInsert: Record<string, unknown>[] = [];
      for (const r of rows) {
        const existing: any = byKey.get(key(r.unitId, r.borrower));
        const fields = {
          amount: r.amount,
          days_overdue: r.daysOverdue,
          upload_id: id,
          updated_at: trx.fn.now(),
          ...(r.nextAction ? { next_action: r.nextAction } : {}),
          ...(r.nextActionDate ? { next_action_date: r.nextActionDate } : {}),
        };
        if (existing) {
          toUpdate.push({ id: existing.id, fields });
          touched.add(existing.id);
        } else {
          toInsert.push({ ...fields, bank_id: u.bankId, org_unit_id: r.unitId, borrower_name: r.borrower, created_by: u.id });
        }
        imported++;
      }
      await Promise.all(toUpdate.map(({ id: rowId, fields }) => trx('watchlist_loans').where('id', rowId).update(fields)));
      if (toInsert.length) await trx('watchlist_loans').insert(toInsert);
      // Loans from earlier uploads that are no longer in the file for these branches were repaid or moved: mark them resolved.
      const gone = active.filter((l: any) => l.uploadId && !touched.has(l.id)).map((l: any) => l.id);
      if (gone.length) resolved = await trx('watchlist_loans').whereIn('id', gone).update({ resolved_at: trx.fn.now(), updated_at: trx.fn.now() });
    }
    await trx('uploads').where('id', id).update({ status: 'imported', imported_at: trx.fn.now(), parsed_rows: '[]' });
    await audit(trx, ctx, 'import', `upload_${up.kind}`, id, { after: { rows: rows.length, imported, resolved, period: up.periodDate }, req });
    return { imported, rows: rows.length, skipped: up.rowCount - rows.length, resolved, periodDate: up.periodDate };
  });
