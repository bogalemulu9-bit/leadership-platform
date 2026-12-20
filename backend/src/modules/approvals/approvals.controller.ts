// Controller: handles each approvals request, using the model.
import type { Request, Response } from 'express';
import { parse, uuid } from '../../lib/validate';
import { publicUrl } from '../letters/letters.service';
import * as model from './approvals.model';
import { decideSchema, fileSchema, listQuery, previewQuery, reassignSchema, requestSchema, resubmitSchema, typeSchema } from './approvals.schema';

const id = (req: Request) => parse(uuid, req.params.id);

/** GET /approvals?box=todo|mine|done|all */
export const list = async (req: Request, res: Response) => res.json({ items: await model.list(req.ctx!, req.user!, parse(listQuery, req.query)) });
/** GET /approvals/types: the request types a person can choose. */
export const types = async (req: Request, res: Response) => {
  const all = (await model.getSetup(req.ctx!, req.user!.bankId!)).types;
  res.json({ items: all.filter((t) => t.active).map(({ id, name, description, hasAmount }) => ({ id, name, description, hasAmount })) });
};
/** GET /approvals/preview?typeId=&amount= */
export const preview = async (req: Request, res: Response) => {
  const q = parse(previewQuery, req.query);
  res.json({ items: await model.preview(req.ctx!, req.user!, q.typeId, q.amount ?? null) });
};
/** POST /approvals */
export const submit = async (req: Request, res: Response) =>
  res.status(201).json({ data: await model.submit(req.ctx!, req.user!, parse(requestSchema, req.body), req) });
/** GET /approvals/:id */
export const get = async (req: Request, res: Response) => res.json({ data: await model.get(req.ctx!, req.user!, id(req)) });
/** POST /approvals/:id/decide */
export const decide = async (req: Request, res: Response) =>
  res.json({ data: await model.decide(req.ctx!, req.user!, id(req), parse(decideSchema, req.body), req) });
/** POST /approvals/:id/resubmit */
export const resubmit = async (req: Request, res: Response) =>
  res.json({ data: await model.resubmit(req.ctx!, req.user!, id(req), parse(resubmitSchema, req.body), req) });
/** POST /approvals/:id/cancel */
export const cancel = async (req: Request, res: Response) => res.json({ data: await model.cancel(req.ctx!, req.user!, id(req), req) });
/** POST /approvals/:id/reassign */
export const reassign = async (req: Request, res: Response) =>
  res.json({ data: await model.reassign(req.ctx!, req.user!, id(req), parse(reassignSchema, req.body).approverId, req) });
/** POST /approvals/:id/files */
export const addFile = async (req: Request, res: Response) =>
  res.status(201).json({ data: await model.addFile(req.ctx!, req.user!, id(req), parse(fileSchema, req.body).fileId) });
/** GET /approvals/:id/files/:fid/link */
export const fileLink = async (req: Request, res: Response) => {
  const { path } = await model.fileLink(req.ctx!, req.user!, id(req), parse(uuid, req.params.fid));
  res.json({ data: { url: publicUrl(path) } });
};

/** GET /approvals/setup (organisation admin) */
export const setup = async (req: Request, res: Response) => res.json({ data: await model.getSetup(req.ctx!, req.user!.bankId!) });
/** POST /approvals/setup/types */
export const addType = async (req: Request, res: Response) =>
  res.status(201).json({ data: await model.addType(req.ctx!, req.user!.bankId!, parse(typeSchema, req.body), req) });
/** DELETE /approvals/setup/types/:id */
export const removeType = async (req: Request, res: Response) => res.json({ data: await model.removeType(req.ctx!, req.user!.bankId!, id(req), req) });
/** PATCH /approvals/setup/types/:id */
export const updateType = async (req: Request, res: Response) =>
  res.json({ data: await model.updateType(req.ctx!, req.user!.bankId!, id(req), parse(typeSchema.partial(), req.body), req) });
