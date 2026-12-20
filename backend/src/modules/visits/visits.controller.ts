// Controller: handles each visits request, using the model and the view.
import * as model from './visits.model';
import { hasPermission } from '@blp/shared';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { forbidden } from '../../lib/errors';
import { parse, uuid } from '../../lib/validate';
import { isoDate } from './visits.schema';

export const mustVisit = (req: any) => {
  if (!hasPermission(req.user.role, 'visits.use')) throw forbidden('Only visitors can plan and record visits');
};
/** GET /visits */
export const list = async (req: Request, res: Response) => {
  const q = parse(z.object({ status: z.enum(['planned', 'completed', 'all']).default('planned'), unitId: uuid.optional() }), req.query);
  const items = await model.list(req.ctx!, req.user!, req, q);
  res.json({ items });
};

/** POST /visits */
export const create = async (req: Request, res: Response) => {
  mustVisit(req);
  const body = parse(z.object({ orgUnitId: uuid, plannedDate: isoDate, note: z.string().trim().max(2000).nullable().optional() }), req.body);
  const row = await model.create(req.ctx!, req.user!, req, body);
  res.status(201).json({ data: row });
};

/** GET /visits/:id */
export const get = async (req: Request, res: Response) => {
  const id = parse(uuid, req.params.id);
  const data = await model.get(req.ctx!, req.user!, req, id);
  res.json({ data });
};

/** PUT /visits/:id/answers: Save answers as you go (works offline-first: the app sends what it has). */
export const setAnswers = async (req: Request, res: Response) => {
  mustVisit(req);
  const id = parse(uuid, req.params.id);
  const body = parse(
    z.object({
      answers: z
        .array(
          z.object({
            itemKey: z.string().max(40),
            answer: z.enum(['ok', 'issue', 'na']),
            note: z.string().trim().max(1000).nullable().optional(),
            photoFileId: uuid.nullable().optional(),
          }),
        )
        .max(100),
    }),
    req.body,
  );
  await model.setAnswers(req.ctx!, req.user!, req, id, body);
  res.json({ data: { ok: true } });
};

/** POST /visits/:id/complete */
export const complete = async (req: Request, res: Response) => {
  mustVisit(req);
  const id = parse(uuid, req.params.id);
  const body = parse(z.object({ note: z.string().trim().max(2000).nullable().optional() }), req.body ?? {});
  const data = await model.complete(req.ctx!, req.user!, req, id, body);
  res.json({ data });
};

/** POST /visits/:id/cancel */
export const cancel = async (req: Request, res: Response) => {
  mustVisit(req);
  const id = parse(uuid, req.params.id);
  await model.cancel(req.ctx!, req.user!, req, id);
  res.json({ data: { ok: true } });
};

/** POST /visits/:id/issues/:itemKey/:what: One tap from an issue: a task for someone at the branch, or an audit finding to track to closure. */
export const issues = async (req: Request, res: Response) => {
  mustVisit(req);
  const id = parse(uuid, req.params.id);
  const what = parse(z.enum(['task', 'finding']), req.params.what);
  const body = parse(
    z.object({ assigneeId: uuid.nullable().optional(), dueDate: isoDate, severity: z.enum(['low', 'medium', 'high']).default('medium') }),
    req.body,
  );
  const row = await model.issues(req.ctx!, req, id, what, body);
  res.status(201).json({ data: row });
};
