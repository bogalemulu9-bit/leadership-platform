// Controller: handles each knowledge base request, using the model.
import type { Request, Response } from 'express';
import { parse, uuid } from '../../lib/validate';
import * as model from './knowledge.model';
import { articleSchema, feedbackSchema, listQuery, reviewSchema, settingsSchema, statusSchema, topicsSchema, updateSchema } from './knowledge.schema';

const id = (req: Request) => parse(uuid, req.params.id);

/** GET /knowledge */
export const list = async (req: Request, res: Response) => res.json({ data: await model.list(req.ctx!, req.user!, parse(listQuery, req.query)) });
/** GET /knowledge/topics: active topics with the number of published articles. */
export const topics = async (req: Request, res: Response) => res.json({ items: await model.topicCounts(req.ctx!, req.user!) });
/** POST /knowledge */
export const create = async (req: Request, res: Response) =>
  res.status(201).json({ data: await model.create(req.ctx!, req.user!, parse(articleSchema, req.body), req) });
/** GET /knowledge/:id */
export const get = async (req: Request, res: Response) => res.json({ data: await model.get(req.ctx!, req.user!, id(req)) });
/** PATCH /knowledge/:id */
export const update = async (req: Request, res: Response) =>
  res.json({ data: await model.update(req.ctx!, req.user!, id(req), parse(updateSchema, req.body), req) });
/** DELETE /knowledge/:id */
export const remove = async (req: Request, res: Response) => res.json({ data: await model.remove(req.ctx!, req.user!, id(req), req) });
/** POST /knowledge/:id/submit */
export const submit = async (req: Request, res: Response) => res.json({ data: await model.submit(req.ctx!, req.user!, id(req), req) });
/** POST /knowledge/:id/review */
export const review = async (req: Request, res: Response) =>
  res.json({ data: await model.review(req.ctx!, req.user!, id(req), parse(reviewSchema, req.body), req) });
/** POST /knowledge/:id/feedback */
export const feedback = async (req: Request, res: Response) =>
  res.json({ data: await model.feedback(req.ctx!, req.user!, id(req), parse(feedbackSchema, req.body).helpful) });
/** POST /knowledge/:id/status */
export const setStatus = async (req: Request, res: Response) =>
  res.json({ data: await model.setStatus(req.ctx!, req.user!, id(req), parse(statusSchema, req.body).status, req) });
/** GET /knowledge/setup (organisation admin) */
export const setup = async (req: Request, res: Response) => res.json({ data: await model.getSetup(req.ctx!, req.user!.bankId!) });
/** PUT /knowledge/setup/settings */
export const saveSettings = async (req: Request, res: Response) =>
  res.json({ data: await model.saveSettings(req.ctx!, req.user!.bankId!, parse(settingsSchema, req.body), req) });
/** PUT /knowledge/setup/topics */
export const saveTopics = async (req: Request, res: Response) =>
  res.json({ data: await model.saveTopics(req.ctx!, req.user!.bankId!, parse(topicsSchema, req.body).items, req) });
