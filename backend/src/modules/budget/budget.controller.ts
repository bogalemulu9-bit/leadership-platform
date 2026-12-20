// Controller: handles each budget and expenses request, using the model.
import type { Request, Response } from 'express';
import { parse, uuid } from '../../lib/validate';
import { publicUrl } from '../letters/letters.service';
import * as model from './budget.model';
import { categoriesSchema, expenseQuery, expenseSchema, exportSchema, linesSchema, overviewQuery, settingsSchema } from './budget.schema';

/** GET /budget?year=&unitId= */
export const overview = async (req: Request, res: Response) => res.json({ data: await model.overview(req.ctx!, req.user!, parse(overviewQuery, req.query)) });
/** PUT /budget/lines */
export const setLines = async (req: Request, res: Response) => res.json({ data: await model.setLines(req.ctx!, req.user!, parse(linesSchema, req.body), req) });
/** GET /budget/categories: the categories a person can choose. */
export const categories = async (req: Request, res: Response) =>
  res.json({ items: (await model.getSetup(req.ctx!, req.user!.bankId!)).categories.filter((c) => c.active) });
/** GET /budget/expenses */
export const expenses = async (req: Request, res: Response) =>
  res.json({ items: await model.listExpenses(req.ctx!, req.user!, parse(expenseQuery, req.query)) });
/** POST /budget/expenses */
export const createExpense = async (req: Request, res: Response) =>
  res.status(201).json({ data: await model.createExpense(req.ctx!, req.user!, parse(expenseSchema, req.body), req) });
/** GET /budget/expenses/:id/receipts/:fid/link */
export const receiptLink = async (req: Request, res: Response) => {
  const { path } = await model.receiptLink(req.ctx!, req.user!, parse(uuid, req.params.id), parse(uuid, req.params.fid));
  res.json({ data: { url: publicUrl(path) } });
};
/** POST /budget/export-link: the budget page as Excel. */
export const exportLink = async (req: Request, res: Response) => {
  const b = parse(exportSchema, req.body);
  res.json({ data: { url: publicUrl(model.exportLink(req.user!, b.year, b.unitId).path) } });
};
/** GET /budget/setup (organisation admin) */
export const setup = async (req: Request, res: Response) => res.json({ data: await model.getSetup(req.ctx!, req.user!.bankId!) });
/** PUT /budget/setup/settings */
export const saveSettings = async (req: Request, res: Response) =>
  res.json({ data: await model.saveSettings(req.ctx!, req.user!.bankId!, parse(settingsSchema, req.body), req) });
/** PUT /budget/setup/categories */
export const saveCategories = async (req: Request, res: Response) =>
  res.json({ data: await model.saveCategories(req.ctx!, req.user!.bankId!, parse(categoriesSchema, req.body).items, req) });
