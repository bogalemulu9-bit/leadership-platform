// Controller: handles each contacts request, using the model and the view.
import * as model from './contacts.model';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { notFound } from '../../lib/errors';
import { parse, patchSchema, uuid } from '../../lib/validate';
import { personalSchema, schema, sendSchema } from './contacts.schema';
import * as personal from './personal.model';

/** GET /contacts */
export const list = async (req: Request, res: Response) => {
  const q = parse(z.object({ q: z.string().trim().max(100).optional() }), req.query);
  const rows = await model.list(req.ctx!, q);
  res.json({ items: rows });
};

/** POST /contacts */
export const create = async (req: Request, res: Response) => {
  const body = parse(schema, req.body);
  const row = await model.create(req.ctx!, req.user!, body);
  res.status(201).json({ data: row });
};

/** PATCH /contacts/:id */
export const update = async (req: Request, res: Response) => {
  const id = parse(uuid, req.params.id);
  const body = parse(patchSchema(schema), req.body);
  const row = await model.update(req.ctx!, id, body);
  res.json({ data: row });
};

/** DELETE /contacts/:id */
export const remove = async (req: Request, res: Response) => {
  const id = parse(uuid, req.params.id);
  const n = await model.remove(req.ctx!, id);
  if (!n) throw notFound('Contact');
  res.json({ data: { ok: true } });
};

// ---------------------------------------------------------------- my own contacts

/** GET /contacts/mine */
export const listMine = async (req: Request, res: Response) => {
  const q = parse(
    z.object({
      q: z.string().trim().max(100).optional(),
      tag: z.string().trim().max(40).optional(),
      due: z
        .string()
        .regex(/^\d{4}-\d{2}-\d{2}$/)
        .optional(),
    }),
    req.query,
  );
  res.json({ items: await personal.list(req.ctx!, req.user!, q) });
};

/** POST /contacts/mine */
export const createMine = async (req: Request, res: Response) => {
  const body = parse(personalSchema, req.body);
  res.status(201).json({ data: await personal.create(req.ctx!, req.user!, body) });
};

/** PATCH /contacts/mine/:id */
export const updateMine = async (req: Request, res: Response) => {
  const id = parse(uuid, req.params.id);
  const body = parse(patchSchema(personalSchema), req.body);
  res.json({ data: await personal.update(req.ctx!, req.user!, id, body) });
};

/** DELETE /contacts/mine/:id */
export const removeMine = async (req: Request, res: Response) => {
  const id = parse(uuid, req.params.id);
  res.json({ data: await personal.remove(req.ctx!, req.user!, id) });
};

/** POST /contacts/mine/:id/send: send a copy to colleagues. */
export const sendMine = async (req: Request, res: Response) => {
  const id = parse(uuid, req.params.id);
  const body = parse(sendSchema, req.body);
  res.json({ data: await personal.send(req.ctx!, req.user!, id, body.userIds) });
};
