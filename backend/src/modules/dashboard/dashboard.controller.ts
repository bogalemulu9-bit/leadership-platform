// Controller: handles each dashboard request, using the model and the view.
import * as model from './dashboard.model';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { parse, uuid } from '../../lib/validate';
import { su } from './dashboard.model';
import { isoDate } from './dashboard.schema';

/** GET /dashboard/branches */
export const getBranches = async (req: Request, res: Response) => {
  const q = parse(z.object({ period: isoDate.optional(), areaId: uuid.optional() }), req.query);
  const data = await model.getBranches(req.ctx!, req, q);
  res.json({ data });
};

/** GET /dashboard/branches/:unitId: GET /branches/:unitId */
export const getBranch = async (req: Request, res: Response) => {
  const unitId = parse(uuid, req.params.unitId);
  const u = su(req);
  const data = await model.getBranch(req.ctx!, u, unitId);
  res.json({ data });
};
