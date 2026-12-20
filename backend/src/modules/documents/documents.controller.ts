// Controller: handles each document library request, using the model.
import type { Request, Response } from 'express';
import { parse, uuid } from '../../lib/validate';
import { publicUrl } from '../letters/letters.service';
import * as model from './documents.model';
import { docSchema, fileQuery, listQuery, settingsSchema, statusSchema, typesSchema, updateSchema, versionSchema } from './documents.schema';

const id = (req: Request) => parse(uuid, req.params.id);

/** GET /documents */
export const list = async (req: Request, res: Response) => res.json({ data: await model.list(req.ctx!, req.user!, parse(listQuery, req.query)) });
/** GET /documents/types */
export const types = async (req: Request, res: Response) =>
  res.json({ items: (await model.getSetup(req.ctx!, req.user!.bankId!)).types.filter((t) => t.active) });
/** GET /documents/audience: offices and positions I can choose as readers. */
export const audience = async (req: Request, res: Response) => res.json({ data: await model.audienceChoices(req.ctx!, req.user!) });
/** POST /documents */
export const create = async (req: Request, res: Response) =>
  res.status(201).json({ data: await model.create(req.ctx!, req.user!, parse(docSchema, req.body), req) });
/** GET /documents/:id */
export const get = async (req: Request, res: Response) => res.json({ data: await model.get(req.ctx!, req.user!, id(req)) });
/** PATCH /documents/:id */
export const update = async (req: Request, res: Response) =>
  res.json({ data: await model.update(req.ctx!, req.user!, id(req), parse(updateSchema, req.body), req) });
/** DELETE /documents/:id */
export const remove = async (req: Request, res: Response) => res.json({ data: await model.remove(req.ctx!, req.user!, id(req), req) });
/** POST /documents/:id/publish */
export const publish = async (req: Request, res: Response) => res.json({ data: await model.publish(req.ctx!, req.user!, id(req), req) });
/** POST /documents/:id/versions */
export const addVersion = async (req: Request, res: Response) =>
  res.status(201).json({ data: await model.addVersion(req.ctx!, req.user!, id(req), parse(versionSchema, req.body), req) });
/** POST /documents/:id/confirm */
export const confirm = async (req: Request, res: Response) => res.json({ data: await model.confirm(req.ctx!, req.user!, id(req)) });
/** POST /documents/:id/status */
export const setStatus = async (req: Request, res: Response) =>
  res.json({ data: await model.setStatus(req.ctx!, req.user!, id(req), parse(statusSchema, req.body).status, req) });
/** GET /documents/:id/file?version= */
export const fileLink = async (req: Request, res: Response) => {
  const { path } = await model.fileLink(req.ctx!, req.user!, id(req), parse(fileQuery, req.query).version);
  res.json({ data: { url: publicUrl(path) } });
};
/** GET /documents/:id/readers */
export const readers = async (req: Request, res: Response) => res.json({ items: await model.readers(req.ctx!, req.user!, id(req)) });
/** GET /documents/setup (organisation admin) */
export const setup = async (req: Request, res: Response) => res.json({ data: await model.getSetup(req.ctx!, req.user!.bankId!) });
/** PUT /documents/setup/settings */
export const saveSettings = async (req: Request, res: Response) =>
  res.json({ data: await model.saveSettings(req.ctx!, req.user!.bankId!, parse(settingsSchema, req.body), req) });
/** PUT /documents/setup/types */
export const saveTypes = async (req: Request, res: Response) =>
  res.json({ data: await model.saveTypes(req.ctx!, req.user!.bankId!, parse(typesSchema, req.body).items, req) });
