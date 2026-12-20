// Controller: handles each reports request, using the model and the view.
import * as model from './reports.model';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { parse, uuid } from '../../lib/validate';
import { isoDate, schema } from './reports.schema';

/** GET /reports/schedules */
export const getSchedules = async (req: Request, res: Response) => {
  const rows = await model.getSchedules(req.ctx!, req.user!);
  res.json({ items: rows });
};

/** POST /reports/schedules */
export const schedules = async (req: Request, res: Response) => {
  const body = parse(schema, req.body);
  const row = await model.schedules(req.ctx!, req.user!, body);
  res.status(201).json({ data: row });
};

/** PATCH /reports/schedules/:id */
export const updateSchedules = async (req: Request, res: Response) => {
  const id = parse(uuid, req.params.id);
  const body = parse(
    z.object({
      name: z.string().trim().min(2).max(200).optional(),
      recipient: z.string().trim().max(200).nullable().optional(),
      isActive: z.boolean().optional(),
    }),
    req.body,
  );
  const row = await model.updateSchedules(req.ctx!, req.user!, id, body);
  res.json({ data: row });
};

/** GET /reports/due */
export const getDue = async (req: Request, res: Response) => {
  const q = parse(z.object({ from: isoDate.optional(), to: isoDate.optional() }), req.query);
  const items = await model.getDue(req.ctx!, req.user!, q);
  res.json({ items });
};

/** POST /reports/submit */
export const submit = async (req: Request, res: Response) => {
  const body = parse(z.object({ scheduleId: uuid, dueDate: isoDate, fileId: uuid.optional() }), req.body);
  await model.submit(req.ctx!, req.user!, body);
  res.json({ data: { ok: true } });
};

/** POST /reports/unsubmit */
export const unsubmit = async (req: Request, res: Response) => {
  const body = parse(z.object({ scheduleId: uuid, dueDate: isoDate }), req.body);
  await model.unsubmit(req.ctx!, req.user!, body);
  res.json({ data: { ok: true } });
};
