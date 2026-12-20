// Controller: handles each watchlist request, using the model and the view.
import * as model from './watchlist.model';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { parse, patchSchema, uuid } from '../../lib/validate';
import { fields } from './watchlist.schema';

/** GET /watchlist/branches */
export const getBranches = async (req: Request, res: Response) => {
  res.json({ items: await model.getBranches(req.ctx!, req) });
};

/** GET /watchlist */
export const list = async (req: Request, res: Response) => {
  const q = parse(
    z.object({ unitId: uuid.optional(), q: z.string().trim().max(100).optional(), status: z.enum(['active', 'resolved']).default('active') }),
    req.query,
  );
  const data = await model.list(req.ctx!, req.user!, req, q);
  res.json({ data });
};

/** POST /watchlist */
export const create = async (req: Request, res: Response) => {
  const body = parse(z.object({ orgUnitId: uuid, ...fields }), req.body);
  const row = await model.create(req.ctx!, req.user!, req, body);
  res.status(201).json({ data: row });
};

/** PATCH /watchlist/:id */
export const update = async (req: Request, res: Response) => {
  const id = parse(uuid, req.params.id);
  const body = parse(patchSchema(z.object(fields)), req.body);
  const row = await model.update(req.ctx!, req, id, body);
  res.json({ data: row });
};

/** POST /watchlist/:id/resolve */
export const resolve = async (req: Request, res: Response) => {
  const id = parse(uuid, req.params.id);
  const body = parse(z.object({ resolved: z.boolean().default(true) }), req.body ?? {});
  await model.resolve(req.ctx!, req, id, body);
  res.json({ data: { ok: true } });
};
