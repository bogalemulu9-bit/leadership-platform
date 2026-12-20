// Controller: handles each appointments request, using the model and the view.
import * as model from './appointments.model';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { notFound } from '../../lib/errors';
import { parse, patchSchema, uuid } from '../../lib/validate';
import { checkEnd, schema } from './appointments.schema';

/** GET /appointments */
export const list = async (req: Request, res: Response) => {
  const q = parse(z.object({ from: z.coerce.date(), to: z.coerce.date() }), req.query);
  const rows = await model.list(req.ctx!, req.user!, q);
  res.json({ items: rows });
};

/** POST /appointments */
export const create = async (req: Request, res: Response) => {
  const body = parse(schema, req.body);
  checkEnd(body.startsAt, body.endsAt);
  const row = await model.create(req.ctx!, req.user!, body);
  res.status(201).json({ data: row });
};

/** GET /appointments/:id */
export const get = async (req: Request, res: Response) => {
  const id = parse(uuid, req.params.id);
  const data = await model.get(req.ctx!, req.user!, id);
  res.json({ data });
};

/** PATCH /appointments/:id */
export const update = async (req: Request, res: Response) => {
  const id = parse(uuid, req.params.id);
  const body = parse(patchSchema(schema), req.body);
  const row = await model.update(req.ctx!, req.user!, id, body);
  res.json({ data: row });
};

/** DELETE /appointments/:id */
export const remove = async (req: Request, res: Response) => {
  const id = parse(uuid, req.params.id);
  const n = await model.remove(req.ctx!, req.user!, id);
  if (!n) throw notFound('Appointment');
  res.json({ data: { ok: true } });
};
