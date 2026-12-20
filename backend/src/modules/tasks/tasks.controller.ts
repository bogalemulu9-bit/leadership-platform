// Controller: handles each tasks request, using the model and the view.
import * as model from './tasks.model';
import { TASK_STATUSES } from '@blp/shared';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { parse, patchSchema, uuid } from '../../lib/validate';
import { createSchema, listQuery } from './tasks.schema';

/** GET /tasks */
export const list = async (req: Request, res: Response) => {
  const q = parse(listQuery, req.query);
  const me = req.user!.id;
  const data = await model.list(req.ctx!, req.user!, q, me);
  res.json({ items: data });
};

/** GET /tasks/assignees: People the user can choose in "Assign to". */
export const getAssignees = async (req: Request, res: Response) => {
  const data = await model.getAssignees(req.ctx!, req.user!);
  res.json({ items: data });
};

/** POST /tasks */
export const create = async (req: Request, res: Response) => {
  const body = parse(createSchema, req.body);
  const task = await model.create(req.ctx!, body);
  res.status(201).json({ data: task });
};

/** GET /tasks/:id */
export const get = async (req: Request, res: Response) => {
  const id = parse(uuid, req.params.id);
  const data = await model.get(req.ctx!, req.user!, id);
  res.json({ data });
};

/** PATCH /tasks/:id */
export const update = async (req: Request, res: Response) => {
  const id = parse(uuid, req.params.id);
  const body = parse(patchSchema(createSchema), req.body);
  const data = await model.update(req.ctx!, req.user!, req, id, body);
  res.json({ data });
};

/** POST /tasks/:id/status: Change status (assignee or creator), with an optional comment. The other person is notified. */
export const status = async (req: Request, res: Response) => {
  const id = parse(uuid, req.params.id);
  const body = parse(z.object({ status: z.enum(TASK_STATUSES), comment: z.string().trim().max(2000).optional(), fileId: uuid.optional() }), req.body);
  const data = await model.status(req.ctx!, req.user!, req, id, body);
  res.json({ data });
};

/** POST /tasks/:id/comments */
export const comments = async (req: Request, res: Response) => {
  const id = parse(uuid, req.params.id);
  const body = parse(z.object({ body: z.string().trim().min(1, 'Write a comment').max(2000), fileId: uuid.optional() }), req.body);
  const data = await model.comments(req.ctx!, req.user!, id, body);
  res.status(201).json({ data });
};

/** DELETE /tasks/:id */
export const remove = async (req: Request, res: Response) => {
  const id = parse(uuid, req.params.id);
  await model.remove(req.ctx!, req.user!, req, id);
  res.json({ data: { ok: true } });
};
