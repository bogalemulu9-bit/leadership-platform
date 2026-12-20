// Controller: handles each vips request, using the model and the view.
import * as model from './vips.model';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { parse, patchSchema, uuid } from '../../lib/validate';
import { schema } from './vips.schema';
import { dto } from './vips.view';

/** GET /vips */
export const list = async (req: Request, res: Response) => {
  const items = await model.list(req.ctx!, req.user!);
  res.json({ items: items.map(dto) });
};

/** POST /vips */
export const create = async (req: Request, res: Response) => {
  const body = parse(schema, req.body);
  const row = await model.create(req.ctx!, req.user!, req, body);
  res.status(201).json({ data: dto(row) });
};

/** PATCH /vips/:id */
export const update = async (req: Request, res: Response) => {
  const id = parse(uuid, req.params.id);
  const body = parse(patchSchema(schema).extend({ optedOut: z.boolean().optional() }), req.body);
  const row = await model.update(req.ctx!, req, id, body);
  res.json({ data: dto(row) });
};

/** DELETE /vips/:id */
export const remove = async (req: Request, res: Response) => {
  const id = parse(uuid, req.params.id);
  await model.remove(req.ctx!, req, id);
  res.status(204).end();
};
