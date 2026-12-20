// Controller: handles each notifications request, using the model and the view.
import * as model from './notifications.model';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { parse, uuid } from '../../lib/validate';

/** GET /notifications */
export const list = async (req: Request, res: Response) => {
  const q = parse(z.object({ unread: z.enum(['true', 'false']).optional(), limit: z.coerce.number().int().min(1).max(100).default(30) }), req.query);
  const data = await model.list(req.ctx!, req.user!, q);
  res.json(data);
};

/** POST /notifications/:id/read */
export const read = async (req: Request, res: Response) => {
  const id = parse(uuid, req.params.id);
  await model.read(req.ctx!, req.user!, id);
  res.json({ data: { ok: true } });
};

/** POST /notifications/read-all */
export const readAll = async (req: Request, res: Response) => {
  await model.readAll(req.ctx!, req.user!);
  res.json({ data: { ok: true } });
};
