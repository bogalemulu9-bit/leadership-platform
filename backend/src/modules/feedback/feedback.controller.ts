// Controller: handles each feedback request, using the model and the view.
import * as model from './feedback.model';
import { MODULE_KEYS } from '@blp/shared';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { systemCtx } from '../../db/knex';
import { forbidden } from '../../lib/errors';
import { parse, uuid } from '../../lib/validate';
import { STATUS } from './feedback.model';

/** POST /feedback */
export const create = async (req: Request, res: Response) => {
  if (!req.user!.bankId) throw forbidden('Super Admins see feedback; they do not send it');
  const body = parse(
    z.object({
      kind: z.enum(['problem', 'idea', 'praise']),
      moduleKey: z
        .enum([...MODULE_KEYS, 'other'] as [string, ...string[]])
        .nullable()
        .optional(),
      message: z.string().trim().min(5, 'Write a few words').max(3000),
      appInfo: z.string().max(300).optional(),
    }),
    req.body,
  );
  const row = await model.create(req.ctx!, req.user!, body);
  res.status(201).json({ data: row });
};

/** GET /feedback/mine */
export const getMine = async (req: Request, res: Response) => {
  const items = await model.getMine(req.ctx!, req.user!);
  res.json({ items });
};

/** GET /feedback: Bank Admin: this bank. Super Admin: every bank. */
export const list = async (req: Request, res: Response) => {
  const isSuper = req.user!.role === 'super_admin';
  if (!isSuper && req.user!.role !== 'bank_admin') throw forbidden();
  const items = await model.list(isSuper ? systemCtx : req.ctx!, req.user!, isSuper);
  res.json({ items });
};

/** PATCH /feedback/:id */
export const update = async (req: Request, res: Response) => {
  const isSuper = req.user!.role === 'super_admin';
  if (!isSuper && req.user!.role !== 'bank_admin') throw forbidden();
  const id = parse(uuid, req.params.id);
  const body = parse(z.object({ status: z.enum(STATUS), adminNote: z.string().trim().max(1000).nullable().optional() }), req.body);
  const row = await model.update(isSuper ? systemCtx : req.ctx!, req.user!, req.ctx!, req, id, isSuper, body);
  res.json({ data: row });
};
