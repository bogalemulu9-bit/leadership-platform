// Controller: handles each visitors request, using the model.
import type { Request, Response } from 'express';
import { parse, uuid } from '../../lib/validate';
import * as model from './visitors.model';
import {
  bookSchema,
  dayQuery,
  declineSchema,
  doneSchema,
  historyQuery,
  noteSchema,
  rangeQuery,
  redirectSchema,
  registerSchema,
  rescheduleSchema,
  settingsSchema,
} from './visitors.schema';

const id = (req: Request) => parse(uuid, req.params.id);

/** GET /visitors/meta */
export const meta = async (req: Request, res: Response) => res.json({ data: await model.meta(req.ctx!, req.user!) });

/** GET /visitors/hosts */
export const hosts = async (req: Request, res: Response) => res.json({ items: await model.hosts(req.ctx!, req.user!, req.query.all === '1') });

/** GET /visitors/gate */
export const gate = async (req: Request, res: Response) => res.json({ data: await model.gateToday(req.ctx!, req.user!) });

/** GET /visitors/queue */
export const queue = async (req: Request, res: Response) => {
  const q = parse(dayQuery, req.query);
  res.json({ data: await model.queue(req.ctx!, req.user!, q.date) });
};

/** GET /visitors/history?phone= */
export const history = async (req: Request, res: Response) => {
  const q = parse(historyQuery, req.query);
  res.json({ items: await model.history(req.ctx!, req.user!, q.phone) });
};

/** POST /visitors */
export const register = async (req: Request, res: Response) => {
  const { told: _t, ...body } = parse(registerSchema, req.body);
  res.status(201).json({ data: await model.register(req.ctx!, req.user!, body, req) });
};

/** POST /visitors/appointments */
export const book = async (req: Request, res: Response) => {
  const body = parse(bookSchema, req.body);
  res.status(201).json({ data: await model.book(req.ctx!, req.user!, body, req) });
};

/** POST /visitors/:id/accept */
export const accept = async (req: Request, res: Response) => res.json({ data: await model.accept(req.ctx!, req.user!, id(req), req) });
/** POST /visitors/:id/call */
export const call = async (req: Request, res: Response) => res.json({ data: await model.call(req.ctx!, req.user!, id(req), req) });
/** POST /visitors/:id/start */
export const start = async (req: Request, res: Response) => res.json({ data: await model.start(req.ctx!, req.user!, id(req), req) });
/** POST /visitors/:id/left */
export const left = async (req: Request, res: Response) => res.json({ data: await model.left(req.ctx!, req.user!, id(req), req) });

/** POST /visitors/:id/done */
export const done = async (req: Request, res: Response) => {
  const body = parse(doneSchema, req.body ?? {});
  res.json({ data: await model.done(req.ctx!, req.user!, id(req), body, req) });
};

/** POST /visitors/:id/decline */
export const decline = async (req: Request, res: Response) => {
  const body = parse(declineSchema, req.body);
  res.json({ data: await model.decline(req.ctx!, req.user!, id(req), body, req) });
};

/** POST /visitors/:id/redirect */
export const redirect = async (req: Request, res: Response) => {
  const body = parse(redirectSchema, req.body);
  res.json({ data: await model.redirect(req.ctx!, req.user!, id(req), body, req) });
};

/** POST /visitors/:id/reschedule */
export const reschedule = async (req: Request, res: Response) => {
  const body = parse(rescheduleSchema, req.body);
  res.json({ data: await model.reschedule(req.ctx!, req.user!, id(req), body, req) });
};

/** PATCH /visitors/:id/note */
export const note = async (req: Request, res: Response) => {
  const body = parse(noteSchema, req.body);
  res.json({ data: await model.setNote(req.ctx!, req.user!, id(req), body.note) });
};

/** GET /visitors/report?from&to */
export const report = async (req: Request, res: Response) => {
  const q = parse(rangeQuery, req.query);
  res.json({ data: await model.report(req.ctx!, req.user!, q) });
};

/** GET /visitors/settings */
export const getSettings = async (req: Request, res: Response) => res.json({ data: await model.getSettings(req.ctx!, req.user!.bankId!) });

/** PUT /visitors/settings */
export const saveSettings = async (req: Request, res: Response) => {
  const body = parse(settingsSchema, req.body);
  res.json({ data: await model.saveSettings(req.ctx!, req.user!.bankId!, body, req) });
};
