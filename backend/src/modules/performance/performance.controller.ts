// Controller: handles each performance request, using the model.
import type { Request, Response } from 'express';
import { signDownload } from '../../lib/downloads';
import { parse, uuid } from '../../lib/validate';
import * as model from './performance.model';
import {
  ackSchema,
  confirmSchema,
  kpiSchema,
  periodQuery,
  positionKpisSchema,
  rateSchema,
  resultSchema,
  reviewSchema,
  selfSchema,
  settingsSchema,
  targetsSchema,
} from './performance.schema';

const bank = (req: Request) => req.user!.bankId!;

/** GET /performance/setup */
export const setup = async (req: Request, res: Response) => res.json({ data: await model.getSetup(req.ctx!, bank(req)) });
/** PUT /performance/settings */
export const settings = async (req: Request, res: Response) =>
  res.json({ data: await model.saveSettings(req.ctx!, bank(req), parse(settingsSchema, req.body), req) });
/** POST /performance/kpis */
export const addKpi = async (req: Request, res: Response) =>
  res.status(201).json({ data: await model.addKpi(req.ctx!, bank(req), parse(kpiSchema, req.body), req) });
/** PATCH /performance/kpis/:id */
/** DELETE /performance/kpis/:id */
export const removeKpi = async (req: Request, res: Response) => res.json({ data: await model.removeKpi(req.ctx!, bank(req), parse(uuid, req.params.id), req) });
export const updateKpi = async (req: Request, res: Response) =>
  res.json({ data: await model.updateKpi(req.ctx!, bank(req), parse(uuid, req.params.id), parse(kpiSchema.partial(), req.body), req) });
/** PUT /performance/position-kpis */
export const positionKpis = async (req: Request, res: Response) =>
  res.json({ data: await model.setPositionKpis(req.ctx!, bank(req), parse(positionKpisSchema, req.body), req) });

/** GET /performance/scorecard/:userId */
export const scorecard = async (req: Request, res: Response) =>
  res.json({ data: await model.scorecard(req.ctx!, req.user!, parse(uuid, req.params.userId), parse(periodQuery, req.query).period) });
/** GET /performance/team */
export const team = async (req: Request, res: Response) => res.json({ data: await model.team(req.ctx!, req.user!, parse(periodQuery, req.query).period) });
/** POST /performance/team-link: a five-minute link to the team's scores as Excel. */
export const teamLink = async (req: Request, res: Response) => {
  const q = parse(periodQuery, req.body ?? {});
  const token = signDownload({ sub: req.user!.id, bid: bank(req), what: 'performance', arg: q.period ?? '' });
  res.json({ data: { url: `/api/v1/public/download/${token}` } });
};
/** PUT /performance/targets */
export const targets = async (req: Request, res: Response) =>
  res.json({ data: await model.setTargets(req.ctx!, req.user!, parse(targetsSchema, req.body), req) });
/** PUT /performance/results */
export const result = async (req: Request, res: Response) => res.json({ data: await model.setResult(req.ctx!, req.user!, parse(resultSchema, req.body), req) });
/** POST /performance/results/confirm */
export const confirm = async (req: Request, res: Response) =>
  res.json({ data: await model.confirmResults(req.ctx!, req.user!, parse(confirmSchema, req.body), req) });
/** POST /performance/evaluations/self */
export const self = async (req: Request, res: Response) => res.json({ data: await model.selfReview(req.ctx!, req.user!, parse(selfSchema, req.body), req) });
/** POST /performance/evaluations/rate */
export const rate = async (req: Request, res: Response) => res.json({ data: await model.rate(req.ctx!, req.user!, parse(rateSchema, req.body), req) });
/** POST /performance/evaluations/acknowledge */
export const acknowledge = async (req: Request, res: Response) =>
  res.json({ data: await model.acknowledge(req.ctx!, req.user!, parse(ackSchema, req.body), req) });
/** POST /performance/evaluations/review */
export const review = async (req: Request, res: Response) => res.json({ data: await model.review(req.ctx!, req.user!, parse(reviewSchema, req.body), req) });
