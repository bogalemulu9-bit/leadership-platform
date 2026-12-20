// Controller: handles each broadcasts request, using the model and the view.
import * as model from './broadcasts.model';
import type { Request, Response } from 'express';
import { verifyStepUp } from '../../lib/tokens';
import { parse, uuid } from '../../lib/validate';
import { sendSchema } from './broadcasts.schema';

/** GET /broadcasts/options: What the compose screen needs: who you can reach, which channels are connected. */
export const getOptions = async (req: Request, res: Response) => {
  const me = req.user!;
  const data = await model.getOptions(req.ctx!, me);
  res.json({ data });
};

/** POST /broadcasts/preview */
export const preview = async (req: Request, res: Response) => {
  const body = parse(sendSchema, req.body);
  const data = await model.preview(req.ctx!, req, body);
  res.json({ data });
};

/** POST /broadcasts */
export const create = async (req: Request, res: Response) => {
  const body = parse(sendSchema, req.body);
  const me = req.user!;
  if (body.channels.includes('sms')) verifyStepUp(body.stepUpToken, me.id);
  const data = await model.create(req.ctx!, req, body, me);
  res.status(201).json({ data });
};

/** GET /broadcasts */
export const list = async (req: Request, res: Response) => {
  const items = await model.list(req.ctx!, req.user!);
  res.json({ items });
};

/** GET /broadcasts/:id */
export const get = async (req: Request, res: Response) => {
  const id = parse(uuid, req.params.id);
  const data = await model.get(req.ctx!, req.user!, id);
  res.json({ data });
};
