// Controller: handles each notes request, using the model and the view.
import * as model from './notes.model';
import { NOTE_TYPES } from '@blp/shared';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { notFound } from '../../lib/errors';
import { parse, patchSchema, uuid } from '../../lib/validate';
import { schema, sharesSchema } from './notes.schema';

/** GET /notes */
export const list = async (req: Request, res: Response) => {
  const q = parse(
    z.object({
      q: z.string().trim().max(100).optional(),
      type: z.enum(NOTE_TYPES).optional(),
      tag: z.string().trim().max(40).optional(),
      limit: z.coerce.number().int().min(1).max(200).default(100),
      scope: z.enum(['mine', 'shared']).optional(),
    }),
    req.query,
  );
  const rows = await model.list(req.ctx!, req.user!, q);
  res.json({ items: rows });
};

/** POST /notes */
export const create = async (req: Request, res: Response) => {
  const body = parse(schema, req.body);
  const row = await model.create(req.ctx!, req.user!, body);
  res.status(201).json({ data: row });
};

/** GET /notes/:id */
export const get = async (req: Request, res: Response) => {
  const id = parse(uuid, req.params.id);
  res.json({ data: await model.get(req.ctx!, req.user!, id) });
};

/** PATCH /notes/:id */
export const update = async (req: Request, res: Response) => {
  const id = parse(uuid, req.params.id);
  const body = parse(patchSchema(schema), req.body);
  const row = await model.update(req.ctx!, req.user!, id, body);
  res.json({ data: row });
};

/** DELETE /notes/:id */
export const remove = async (req: Request, res: Response) => {
  const id = parse(uuid, req.params.id);
  const n = await model.remove(req.ctx!, req.user!, id);
  if (!n) throw notFound('Note');
  res.json({ data: { ok: true } });
};

/** POST /notes/:id/to-task: Turn a line of a note into a task. */
export const toTask = async (req: Request, res: Response) => {
  const id = parse(uuid, req.params.id);
  const body = parse(
    z.object({ title: z.string().trim().min(2).max(300), dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), assigneeId: uuid.nullable().optional() }),
    req.body,
  );
  const task = await model.toTask(req.ctx!, req.user!, id, body);
  res.status(201).json({ data: task });
};

/** GET /notes/people?q=: colleagues a note can be shared with. */
export const people = async (req: Request, res: Response) => {
  const q = parse(z.object({ q: z.string().trim().max(60).optional() }), req.query);
  res.json({ items: await model.people(req.ctx!, req.user!, q.q) });
};

/** PUT /notes/:id/shares: choose who sees the note (to read, or to read and edit). */
export const setShares = async (req: Request, res: Response) => {
  const id = parse(uuid, req.params.id);
  const body = parse(sharesSchema, req.body);
  res.json({ items: await model.setShares(req.ctx!, req.user!, id, body.people, req) });
};

/** POST /notes/:id/leave: take a note shared with me out of my list. */
export const leave = async (req: Request, res: Response) => {
  const id = parse(uuid, req.params.id);
  res.json({ data: await model.leave(req.ctx!, req.user!, id) });
};
