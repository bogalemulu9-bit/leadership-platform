// Controller: the user guide for everyone, and its setup for the organisation admin and the Super Admin.
import type { Request, Response } from 'express';
import { parse, uuid } from '../../lib/validate';
import * as model from './guide.model';
import { orderSchema, pageSchema } from './guide.schema';

export type BankOf = (req: Request) => Promise<{ ctx: any; bankId: string }>;

/** GET /guide: the pages I see. */
export const mine = async (req: Request, res: Response) => res.json({ items: await model.forMe(req.ctx!, req.user!) });

export const setupHandlers = (bankOf: BankOf) => ({
  get: async (req: Request, res: Response) => {
    const { ctx, bankId } = await bankOf(req);
    res.json({ data: await model.getSetup(ctx, bankId) });
  },
  add: async (req: Request, res: Response) => {
    const { ctx, bankId } = await bankOf(req);
    res.status(201).json({ data: await model.addPage(ctx, bankId, parse(pageSchema, req.body), req) });
  },
  update: async (req: Request, res: Response) => {
    const { ctx, bankId } = await bankOf(req);
    res.json({ data: await model.updatePage(ctx, bankId, parse(uuid, req.params.pid), parse(pageSchema.partial(), req.body), req) });
  },
  remove: async (req: Request, res: Response) => {
    const { ctx, bankId } = await bankOf(req);
    res.json({ data: await model.removePage(ctx, bankId, parse(uuid, req.params.pid), req) });
  },
  order: async (req: Request, res: Response) => {
    const { ctx, bankId } = await bankOf(req);
    res.json({ data: await model.reorder(ctx, bankId, parse(orderSchema, req.body).ids) });
  },
  reset: async (req: Request, res: Response) => {
    const { ctx, bankId } = await bankOf(req);
    res.json({ data: await model.resetToStandard(ctx, bankId, req) });
  },
  addMissing: async (req: Request, res: Response) => {
    const { ctx, bankId } = await bankOf(req);
    res.json({ data: await model.addMissingStandard(ctx, bankId, req) });
  },
  image: async (req: Request, res: Response) => {
    const { bankId } = await bankOf(req);
    res.status(201).json({ data: await model.saveImage(bankId, (req as any).file) });
  },
});
