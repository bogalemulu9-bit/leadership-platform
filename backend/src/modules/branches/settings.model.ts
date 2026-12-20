// Model: data access for settings: queries, columns, types and data rules. Controllers call these; the request is passed only for the audit trail.
import type { Request } from 'express';
import { withCtx, type Ctx } from '../../db/knex';
import { audit } from '../../lib/audit';
import { flagThreshold } from '../../lib/branches';
import { AppError, notFound } from '../../lib/errors';
import type { AuthUser } from '../../middleware/auth';
import { fieldsFor, KINDS, mappingFor } from '../uploads/uploads.model';

/** Database work for GET /branch-settings. */
export const list = (ctx: Ctx, b: string) =>
  withCtx(ctx, async (trx) => ({
    kpis: await trx('kpi_definitions')
      .where({ bank_id: b, source: 'branch_data' })
      .whereNull('archived_at')
      .orderBy('sort_order')
      .select('id', 'key', 'label', 'unit', 'higher_is_better', 'sort_order', 'is_active'),
    threshold: await flagThreshold(trx, b),
    mappings: Object.fromEntries(
      await Promise.all(
        KINDS.map(async (k) => {
          const m = await mappingFor(trx, b, k);
          return [k, (await fieldsFor(trx, b, k)).map((f) => ({ ...f, header: m[f.key] ?? '' }))];
        }),
      ),
    ),
    checklist: (await trx('checklist_templates').where({ bank_id: b, is_default: true }).first('items'))?.items ?? [],
  }));

/** Database work for POST /branch-settings/kpis. */
export const kpis = (ctx: Ctx, user: AuthUser, req: Request, body: { label: string; unit: 'ETB' | '%' | 'count'; higherIsBetter: boolean }) =>
  withCtx(ctx, async (trx) => {
    const key =
      body.label
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_|_$/g, '')
        .slice(0, 40) || 'kpi';
    if (await trx('kpi_definitions').where({ bank_id: user.bankId, key }).first('id'))
      throw new AppError('CONFLICT', 'A KPI with this name already exists', { label: 'Already exists' });
    const max = await trx('kpi_definitions').where('bank_id', user.bankId).max('sort_order as m').first();
    const [k] = await trx('kpi_definitions')
      .insert({ bank_id: user.bankId, key, label: body.label, unit: body.unit, higher_is_better: body.higherIsBetter, sort_order: Number(max?.m ?? 0) + 1 })
      .returning('*');
    await audit(trx, ctx, 'create', 'kpi', k.id, { after: k, req });
    return k;
  });

/** Database work for PATCH /branch-settings/kpis/:id. */
export const updateKpis = (
  ctx: Ctx,
  user: AuthUser,
  req: Request,
  body: {
    label?: string | undefined;
    unit?: 'ETB' | '%' | 'count' | undefined;
    higherIsBetter?: boolean | undefined;
    isActive?: boolean | undefined;
    sortOrder?: number | undefined;
  },
  id: string,
) =>
  withCtx(ctx, async (trx) => {
    const patch: Record<string, unknown> = {};
    if (body.label !== undefined) patch.label = body.label;
    if (body.unit !== undefined) patch.unit = body.unit;
    if (body.higherIsBetter !== undefined) patch.higher_is_better = body.higherIsBetter;
    if (body.isActive !== undefined) patch.is_active = body.isActive;
    if (body.sortOrder !== undefined) patch.sort_order = body.sortOrder;
    const [k] = await trx('kpi_definitions').where({ id, bank_id: user.bankId }).update(patch).returning('*');
    if (!k) throw notFound('KPI');
    await audit(trx, ctx, 'update', 'kpi', id, { after: body, req });
    return k;
  });

/** Database work for PUT /branch-settings/mappings/:kind. */
export const setMappings = (ctx: Ctx, user: AuthUser, req: Request, kind: 'kpi' | 'watchlist', body: { mapping: Record<string, string> }) =>
  withCtx(ctx, async (trx) => {
    const allowed = new Set((await fieldsFor(trx, user.bankId!, kind)).map((f) => f.key));
    const clean = Object.fromEntries(Object.entries(body.mapping).filter(([k, v]) => allowed.has(k) && v));
    await trx('upload_mappings')
      .insert({ bank_id: user.bankId, kind, mapping: JSON.stringify(clean) })
      .onConflict(['bank_id', 'kind'])
      .merge({ mapping: JSON.stringify(clean) });
    await audit(trx, ctx, 'update', `upload_mapping_${kind}`, null, { after: clean, req });
  });

/** Database work for PUT /branch-settings/threshold. */
export const setThreshold = (ctx: Ctx, user: AuthUser, req: Request, body: { threshold: number }) =>
  withCtx(ctx, async (trx) => {
    await trx('banks')
      .where('id', user.bankId)
      .update({ settings: trx.raw(`settings || ?::jsonb`, [JSON.stringify({ flagThreshold: body.threshold })]) });
    await audit(trx, ctx, 'update', 'flag_threshold', null, { after: body, req });
  });

/** Database work for PUT /branch-settings/checklist. */
export const setChecklist = (ctx: Ctx, user: AuthUser, req: Request, body: { items: { section: string; text: string }[] }) =>
  withCtx(ctx, async (trx) => {
    const t = await trx('checklist_templates').where({ bank_id: user.bankId, is_default: true }).first();
    const old: any[] = t?.items ?? [];
    const used = new Set(old.map((o) => o.key));
    let n = old.length;
    const items = body.items.map((it) => {
      const same = old.find((o) => o.text === it.text && o.section === it.section);
      if (same) return same;
      while (used.has(`item${++n}`));
      used.add(`item${n}`);
      return { key: `item${n}`, ...it };
    });
    if (t)
      await trx('checklist_templates')
        .where('id', t.id)
        .update({ items: JSON.stringify(items), updated_at: trx.fn.now() });
    else await trx('checklist_templates').insert({ bank_id: user.bankId, name: 'Branch visit', items: JSON.stringify(items), is_default: true });
    await audit(trx, ctx, 'update', 'checklist', t?.id ?? null, { after: { count: items.length }, req });
    return items;
  });
