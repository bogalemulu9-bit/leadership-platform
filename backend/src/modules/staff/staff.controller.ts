// Controller: handles each staff request, using the model and the view.
import * as model from './staff.model';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { parse, patchSchema, uuid } from '../../lib/validate';
import { schema } from './staff.schema';

/** GET /staff/people: People in the author's unit and below, to pick from. */
export const getPeople = async (req: Request, res: Response) => {
  const items = await model.getPeople(req.ctx!, req.user!, req);
  res.json({ items });
};

/** GET /staff: One line per employee: counts by type and the latest event. */
export const list = async (req: Request, res: Response) => {
  const items = await model.list(req.ctx!, req.user!);
  res.json({ items });
};

/** GET /staff/records */
export const getRecords = async (req: Request, res: Response) => {
  const q = parse(z.object({ employeeUserId: uuid.optional(), employeeName: z.string().max(150).optional() }), req.query);
  const items = await model.getRecords(req.ctx!, req.user!, q);
  res.json({ items });
};

/** POST /staff/records */
export const records = async (req: Request, res: Response) => {
  const body = parse(schema, req.body);
  const row = await model.records(req.ctx!, req.user!, req, body);
  res.status(201).json({ data: row });
};

/** PATCH /staff/records/:id */
export const updateRecords = async (req: Request, res: Response) => {
  const id = parse(uuid, req.params.id);
  const body = parse(patchSchema(schema).omit({ employeeUserId: true, employeeName: true }), req.body);
  const row = await model.updateRecords(req.ctx!, req, id, body);
  res.json({ data: row });
};

/** DELETE /staff/records/:id */
export const removeRecords = async (req: Request, res: Response) => {
  const id = parse(uuid, req.params.id);
  await model.removeRecords(req.ctx!, req, id);
  res.status(204).end();
};
