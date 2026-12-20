// Controller: handles each settings request, using the model and the view.
import * as model from './settings.model';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { parse, patchSchema, uuid } from '../../lib/validate';
import { KINDS } from '../uploads/uploads.model';
import { kpiSchema } from './settings.schema';

/** GET /branch-settings */
export const list = async (req: Request, res: Response) => {
  const b = req.user!.bankId!;
  const data = await model.list(req.ctx!, b);
  res.json({ data });
};

/** POST /branch-settings/kpis */
export const kpis = async (req: Request, res: Response) => {
  const body = parse(kpiSchema, req.body);
  const row = await model.kpis(req.ctx!, req.user!, req, body);
  res.status(201).json({ data: row });
};

/** PATCH /branch-settings/kpis/:id */
export const updateKpis = async (req: Request, res: Response) => {
  const id = parse(uuid, req.params.id);
  const body = parse(patchSchema(kpiSchema).extend({ isActive: z.boolean().optional(), sortOrder: z.number().int().min(0).max(999).optional() }), req.body);
  const row = await model.updateKpis(req.ctx!, req.user!, req, body, id);
  res.json({ data: row });
};

/** PUT /branch-settings/mappings/:kind: Column names in the bank's own export, e.g. "Total Deposit (Actual)". Empty = use the default name. */
export const setMappings = async (req: Request, res: Response) => {
  const kind = parse(z.enum(KINDS), req.params.kind);
  const body = parse(z.object({ mapping: z.record(z.string().max(60), z.string().trim().max(80)) }), req.body);
  await model.setMappings(req.ctx!, req.user!, req, kind, body);
  res.json({ data: { ok: true } });
};

/** PUT /branch-settings/threshold */
export const setThreshold = async (req: Request, res: Response) => {
  const body = parse(z.object({ threshold: z.number().min(50).max(100) }), req.body);
  await model.setThreshold(req.ctx!, req.user!, req, body);
  res.json({ data: { ok: true } });
};

/** PUT /branch-settings/checklist: Replace the checklist. Items keep their key when the text is unchanged, so old visits still read correctly. */
export const setChecklist = async (req: Request, res: Response) => {
  const body = parse(
    z.object({
      items: z
        .array(z.object({ section: z.string().trim().min(1).max(60), text: z.string().trim().min(3).max(200) }))
        .min(1, 'Add at least one item')
        .max(80),
    }),
    req.body,
  );
  const items = await model.setChecklist(req.ctx!, req.user!, req, body);
  res.json({ data: { items } });
};
