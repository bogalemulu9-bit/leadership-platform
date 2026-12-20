// Controller: handles each findings request, using the model and the view.
import * as model from './findings.model';
import { FINDING_STATUSES } from '@blp/shared';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { parse, patchSchema, uuid } from '../../lib/validate';
import { isoDate, schema } from './findings.schema';

/** GET /findings */
export const list = async (req: Request, res: Response) => {
  const q = parse(
    z.object({ status: z.enum(['open', 'closed', 'all']).default('open'), unitId: uuid.optional(), mine: z.enum(['1', '0']).optional() }),
    req.query,
  );
  const items = await model.list(req.ctx!, req.user!, req, q);
  res.json({ items });
};

/** POST /findings */
export const create = async (req: Request, res: Response) => {
  const body = parse(schema, req.body);
  const row = await model.create(req.ctx!, req, body);
  res.status(201).json({ data: row });
};

/** GET /findings/:id */
export const get = async (req: Request, res: Response) => {
  const id = parse(uuid, req.params.id);
  const data = await model.get(req.ctx!, req.user!, req, id);
  res.json({ data });
};

/** PATCH /findings/:id */
export const update = async (req: Request, res: Response) => {
  const id = parse(uuid, req.params.id);
  const body = parse(patchSchema(schema).omit({ orgUnitId: true }), req.body);
  const row = await model.update(req.ctx!, req.user!, req, id, body);
  res.json({ data: row });
};

/** POST /findings/:id/status: Open -> In progress -> Closed. Closing needs a note on what was done; evidence is optional. */
export const status = async (req: Request, res: Response) => {
  const id = parse(uuid, req.params.id);
  const body = parse(
    z.object({ status: z.enum(FINDING_STATUSES), closingNote: z.string().trim().max(2000).nullable().optional(), evidenceFileId: uuid.nullable().optional() }),
    req.body,
  );
  await model.status(req.ctx!, req.user!, req, id, body);
  res.json({ data: { ok: true } });
};

/** POST /findings/:id/tasks */
export const tasks = async (req: Request, res: Response) => {
  const id = parse(uuid, req.params.id);
  const body = parse(z.object({ title: z.string().trim().min(2).max(300), dueDate: isoDate, assigneeId: uuid.nullable().optional() }), req.body);
  const row = await model.tasks(req.ctx!, req, id, body);
  res.status(201).json({ data: row });
};

/** DELETE /findings/:id */
export const remove = async (req: Request, res: Response) => {
  const id = parse(uuid, req.params.id);
  await model.remove(req.ctx!, req.user!, req, id);
  res.status(204).end();
};
