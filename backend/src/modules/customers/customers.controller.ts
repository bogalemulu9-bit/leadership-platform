// Controller: handles each customers request, using the model and the view.
import * as model from './customers.model';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { parse, patchSchema, uuid } from '../../lib/validate';
import { schema } from './customers.schema';

/** GET /customers */
export const list = async (req: Request, res: Response) => {
  const q = parse(z.object({ unitId: uuid.optional(), due: z.enum(['1', '0']).optional(), q: z.string().trim().max(100).optional() }), req.query);
  const items = await model.list(req.ctx!, req.user!, req, q);
  res.json({ items });
};

/** POST /customers */
export const create = async (req: Request, res: Response) => {
  const body = parse(schema, req.body);
  const row = await model.create(req.ctx!, req.user!, req, body);
  res.status(201).json({ data: row });
};

/** PATCH /customers/:id */
export const update = async (req: Request, res: Response) => {
  const id = parse(uuid, req.params.id);
  const body = parse(patchSchema(schema), req.body);
  const row = await model.update(req.ctx!, req, id, body);
  res.json({ data: row });
};

/** POST /customers/:id/contacted: "I called them": last contact today, next contact in N days (default 30). */
export const contacted = async (req: Request, res: Response) => {
  const id = parse(uuid, req.params.id);
  const body = parse(z.object({ nextInDays: z.number().int().min(1).max(365).default(30), note: z.string().trim().max(2000).optional() }), req.body ?? {});
  const row = await model.contacted(req.ctx!, req.user!, req, id, body);
  res.json({ data: row });
};

/** DELETE /customers/:id */
export const remove = async (req: Request, res: Response) => {
  const id = parse(uuid, req.params.id);
  await model.remove(req.ctx!, req, id);
  res.status(204).end();
};
