// Controller: handles each directives request, using the model and the view.
import * as model from './directives.model';
import { DIRECTIVE_STATUSES } from '@blp/shared';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { AppError } from '../../lib/errors';
import { parse, patchSchema, uuid } from '../../lib/validate';
import { isoDate, schema } from './directives.schema';

/** GET /directives */
export const list = async (req: Request, res: Response) => {
  const q = parse(z.object({ status: z.enum(['open', 'done', 'all']).default('open') }), req.query);
  const items = await model.list(req.ctx!, req.user!, q);
  res.json({ items });
};

/** POST /directives */
export const create = async (req: Request, res: Response) => {
  const body = parse(schema, req.body);
  if (!req.user!.unitId) throw new AppError('FORBIDDEN', 'Your account has no unit. Ask your Bank Admin.');
  const row = await model.create(req.ctx!, req.user!, req, body);
  res.status(201).json({ data: row });
};

/** GET /directives/:id */
export const get = async (req: Request, res: Response) => {
  const id = parse(uuid, req.params.id);
  const data = await model.get(req.ctx!, req.user!, id);
  res.json({ data });
};

/** PATCH /directives/:id */
export const update = async (req: Request, res: Response) => {
  const id = parse(uuid, req.params.id);
  const body = parse(patchSchema(schema), req.body);
  const data = await model.update(req.ctx!, req.user!, req, id, body);
  res.json({ data });
};

/** POST /directives/:id/status */
export const status = async (req: Request, res: Response) => {
  const id = parse(uuid, req.params.id);
  const body = parse(z.object({ status: z.enum(DIRECTIVE_STATUSES) }), req.body);
  const data = await model.status(req.ctx!, req.user!, req, id, body);
  res.json({ data });
};

/** POST /directives/:id/tasks: Create a task linked to the directive. */
export const tasks = async (req: Request, res: Response) => {
  const id = parse(uuid, req.params.id);
  const body = parse(
    z.object({ title: z.string().trim().min(2).max(300), dueDate: isoDate, assigneeId: uuid.nullable().optional(), note: z.string().max(4000).optional() }),
    req.body,
  );
  const task = await model.tasks(req.ctx!, req.user!, id, body);
  res.status(201).json({ data: task });
};

/** DELETE /directives/:id */
export const remove = async (req: Request, res: Response) => {
  const id = parse(uuid, req.params.id);
  await model.remove(req.ctx!, req.user!, req, id);
  res.json({ data: { ok: true } });
};
