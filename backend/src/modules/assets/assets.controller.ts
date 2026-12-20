// Controller: handles each asset register request, using the model.
import type { Request, Response } from 'express';
import { parse, uuid } from '../../lib/validate';
import { publicUrl } from '../letters/letters.service';
import * as model from './assets.model';
import { actionSchema, assetSchema, categoriesSchema, exportSchema, faultSchema, listQuery, settingsSchema, updateSchema } from './assets.schema';

const id = (req: Request) => parse(uuid, req.params.id);

/** GET /assets */
export const list = async (req: Request, res: Response) => res.json({ data: await model.list(req.ctx!, req.user!, parse(listQuery, req.query)) });
/** GET /assets/categories */
export const categories = async (req: Request, res: Response) =>
  res.json({ items: (await model.getSetup(req.ctx!, req.user!.bankId!)).categories.filter((c) => c.active) });
/** GET /assets/people: people an asset can be given to. */
export const people = async (req: Request, res: Response) => res.json({ items: await model.people(req.ctx!, req.user!) });
/** POST /assets */
export const create = async (req: Request, res: Response) =>
  res.status(201).json({ data: await model.create(req.ctx!, req.user!, parse(assetSchema, req.body), req) });
/** GET /assets/:id */
export const get = async (req: Request, res: Response) => res.json({ data: await model.get(req.ctx!, req.user!, id(req)) });
/** PATCH /assets/:id */
export const update = async (req: Request, res: Response) =>
  res.json({ data: await model.update(req.ctx!, req.user!, id(req), parse(updateSchema, req.body), req) });
/** POST /assets/:id/actions */
export const act = async (req: Request, res: Response) => res.json({ data: await model.act(req.ctx!, req.user!, id(req), parse(actionSchema, req.body), req) });
/** POST /assets/:id/fault */
export const fault = async (req: Request, res: Response) =>
  res.status(201).json({ data: await model.reportFault(req.ctx!, req.user!, id(req), parse(faultSchema, req.body), req) });
/** POST /assets/export-link */
export const exportLink = async (req: Request, res: Response) =>
  res.json({ data: { url: publicUrl(model.exportLink(req.user!, parse(exportSchema, req.body).unitId).path) } });
/** GET /assets/setup (organisation admin) */
export const setup = async (req: Request, res: Response) => res.json({ data: await model.getSetup(req.ctx!, req.user!.bankId!) });
/** PUT /assets/setup/settings */
export const saveSettings = async (req: Request, res: Response) =>
  res.json({ data: await model.saveSettings(req.ctx!, req.user!.bankId!, parse(settingsSchema, req.body), req) });
/** PUT /assets/setup/categories */
export const saveCategories = async (req: Request, res: Response) =>
  res.json({ data: await model.saveCategories(req.ctx!, req.user!.bankId!, parse(categoriesSchema, req.body).items, req) });
