// Controller: handles each projects request, using the model.
import type { Request, Response } from 'express';
import { parse, uuid } from '../../lib/validate';
import * as model from './projects.model';
import { listQuery, membersSchema, milestonePatch, milestoneSchema, projectSchema, taskSchema, updateSchema } from './projects.schema';

const id = (req: Request) => parse(uuid, req.params.id);

/** GET /projects */
export const list = async (req: Request, res: Response) => res.json({ items: await model.list(req.ctx!, req.user!, parse(listQuery, req.query)) });
/** POST /projects */
export const create = async (req: Request, res: Response) =>
  res.status(201).json({ data: await model.create(req.ctx!, req.user!, parse(projectSchema, req.body), req) });
/** GET /projects/:id */
export const get = async (req: Request, res: Response) => res.json({ data: await model.get(req.ctx!, req.user!, id(req)) });
/** PATCH /projects/:id */
export const update = async (req: Request, res: Response) =>
  res.json({ data: await model.update(req.ctx!, req.user!, id(req), parse(projectSchema.partial(), req.body), req) });
/** DELETE /projects/:id */
export const remove = async (req: Request, res: Response) => res.json({ data: await model.remove(req.ctx!, req.user!, id(req), req) });
/** PUT /projects/:id/members */
export const members = async (req: Request, res: Response) =>
  res.json({ data: await model.setMembers(req.ctx!, req.user!, id(req), parse(membersSchema, req.body).members, req) });
/** POST /projects/:id/milestones */
export const addMilestone = async (req: Request, res: Response) =>
  res.status(201).json({ data: await model.addMilestone(req.ctx!, req.user!, id(req), parse(milestoneSchema, req.body)) });
/** PATCH /projects/:id/milestones/:mid */
export const updateMilestone = async (req: Request, res: Response) =>
  res.json({ data: await model.updateMilestone(req.ctx!, req.user!, id(req), parse(uuid, req.params.mid), parse(milestonePatch, req.body), req) });
/** DELETE /projects/:id/milestones/:mid */
export const removeMilestone = async (req: Request, res: Response) =>
  res.json({ data: await model.removeMilestone(req.ctx!, req.user!, id(req), parse(uuid, req.params.mid)) });
/** POST /projects/:id/updates */
export const addUpdate = async (req: Request, res: Response) =>
  res.status(201).json({ data: await model.addUpdate(req.ctx!, req.user!, id(req), parse(updateSchema, req.body), req) });
/** POST /projects/:id/tasks */
export const addTask = async (req: Request, res: Response) =>
  res.status(201).json({ data: await model.addTask(req.ctx!, req.user!, id(req), parse(taskSchema, req.body)) });
