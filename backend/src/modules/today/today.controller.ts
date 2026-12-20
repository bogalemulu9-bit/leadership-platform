// Controller: handles each today request, using the model and the view.
import * as model from './today.model';
import type { Request, Response } from 'express';

/** GET /today: One payload for the home screen, built from the modules this person can use. */
export const list = async (req: Request, res: Response) => {
  const u = req.user!;
  const data = await model.list(req.ctx!, u);
  res.json({ data });
};
