// Controller: handles each hub request, using the model and the view.
import * as model from './hub.model';
import { hasPermission } from '@blp/shared';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { forbidden } from '../../lib/errors';
import { parse, uuid } from '../../lib/validate';

/** GET /hub */
export const list = async (req: Request, res: Response) => {
  const me = req.user!;
  const items = await model.list(req.ctx!, me);
  res.json({ items });
};

/** GET /hub/:id/messages */
export const getMessages = async (req: Request, res: Response) => {
  const id = parse(uuid, req.params.id);
  const q = parse(z.object({ before: z.string().datetime({ offset: true }).optional() }), req.query);
  const data = await model.getMessages(req.ctx!, req.user!, req, id, q);
  res.json({ data });
};

/** POST /hub/:id/messages */
export const messages = async (req: Request, res: Response) => {
  const id = parse(uuid, req.params.id);
  const body = parse(z.object({ body: z.string().trim().min(1, 'Write a message').max(4000), fileId: uuid.nullable().optional() }), req.body);
  const row = await model.messages(req.ctx!, req.user!, req, id, body);
  res.status(201).json({ data: row });
};

/** GET /hub/:id/members */
export const getMembers = async (req: Request, res: Response) => {
  const id = parse(uuid, req.params.id);
  const items = await model.getMembers(req.ctx!, req, id);
  res.json({ items });
};

/**
 * Connect a Telegram group: get a code, add the bank's bot to the group, then send "/connect CODE" in the group.
 * The group is then shown to everyone in the chosen unit.
 */
/** POST /hub/telegram */
export const telegram = async (req: Request, res: Response) => {
  const me = req.user!;
  if (!hasPermission(me.role, 'broadcasts.send')) throw forbidden('Only leaders can connect Telegram groups');
  const body = parse(z.object({ name: z.string().trim().min(2).max(120), orgUnitId: uuid }), req.body);
  const data = await model.telegram(req.ctx!, req, me, body);
  res.status(201).json({ data });
};

/** GET /hub/telegram/pending */
export const getTelegramPending = async (req: Request, res: Response) => {
  const items = await model.getTelegramPending(req.ctx!, req.user!);
  res.json({ items });
};

/** DELETE /hub/telegram/:id */
export const removeTelegram = async (req: Request, res: Response) => {
  const id = parse(uuid, req.params.id);
  await model.removeTelegram(req.ctx!, req.user!, req, id);
  res.status(204).end();
};
