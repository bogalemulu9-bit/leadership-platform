// Controller: handles each complaints and incidents request, using the model.
import type { Request, Response } from 'express';
import { parse, uuid } from '../../lib/validate';
import { publicUrl } from '../letters/letters.service';
import * as model from './complaints.model';
import { actionSchema, caseSchema, categoriesSchema, exportSchema, listQuery, reportQuery, settingsSchema } from './complaints.schema';

const id = (req: Request) => parse(uuid, req.params.id);

/** GET /complaints */
export const list = async (req: Request, res: Response) => res.json({ data: await model.list(req.ctx!, req.user!, parse(listQuery, req.query)) });
/** GET /complaints/categories */
export const categories = async (req: Request, res: Response) =>
  res.json({ items: (await model.getSetup(req.ctx!, req.user!.bankId!)).categories.filter((c) => c.active) });
/** GET /complaints/people */
export const people = async (req: Request, res: Response) => res.json({ items: await model.people(req.ctx!, req.user!) });
/** GET /complaints/report */
export const report = async (req: Request, res: Response) => res.json({ data: await model.report(req.ctx!, req.user!, parse(reportQuery, req.query)) });
/** POST /complaints/export-link */
export const exportLink = async (req: Request, res: Response) => {
  const b = parse(exportSchema, req.body);
  res.json({ data: { url: publicUrl(model.exportLink(req.user!, b.unitId, b.from, b.to).path) } });
};
/** POST /complaints */
export const create = async (req: Request, res: Response) =>
  res.status(201).json({ data: await model.create(req.ctx!, req.user!, parse(caseSchema, req.body), req) });
/** GET /complaints/:id */
export const get = async (req: Request, res: Response) => res.json({ data: await model.get(req.ctx!, req.user!, id(req)) });
/** POST /complaints/:id/actions */
export const act = async (req: Request, res: Response) => res.json({ data: await model.act(req.ctx!, req.user!, id(req), parse(actionSchema, req.body), req) });
/** GET /complaints/setup (organisation admin) */
export const setup = async (req: Request, res: Response) => res.json({ data: await model.getSetup(req.ctx!, req.user!.bankId!) });
/** PUT /complaints/setup/settings */
export const saveSettings = async (req: Request, res: Response) =>
  res.json({ data: await model.saveSettings(req.ctx!, req.user!.bankId!, parse(settingsSchema, req.body), req) });
/** PUT /complaints/setup/categories */
export const saveCategories = async (req: Request, res: Response) =>
  res.json({ data: await model.saveCategories(req.ctx!, req.user!.bankId!, parse(categoriesSchema, req.body).items, req) });
