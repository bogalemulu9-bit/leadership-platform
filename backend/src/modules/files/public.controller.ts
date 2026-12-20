// Controller: handles each public request, using the model and the view.
import * as model from './public.model';
import type { Request, Response } from 'express';
import { systemCtx } from '../../db/knex';
import { notFound } from '../../lib/errors';
import { storage } from '../../lib/storage';
import { parse, uuid } from '../../lib/validate';

/** GET /public/banks/:id/logo */
export const getBanksLogo = async (req: Request, res: Response) => {
  const id = parse(uuid, req.params.id);
  const f = await model.getBanksLogo(systemCtx, id);
  if (!f) throw notFound('Logo');
  res.setHeader('Content-Type', f.mimeType);
  res.setHeader('Cache-Control', 'public, max-age=86400');
  res.send(await storage.get(f.storageKey));
};
