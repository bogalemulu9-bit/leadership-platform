// Controller: handles each people request (employees, leave, attendance), using the models.
import type { Request, Response } from 'express';
import { z } from 'zod';
import { signDownload } from '../../lib/downloads';
import { parse, uuid } from '../../lib/validate';
import * as att from './attendance.model';
import * as leave from './leave.model';
import * as people from './people.model';
import {
  adjustSchema,
  checkInSchema,
  dayQuery,
  decideSchema,
  importSchema,
  leaveSchema,
  locationSchema,
  markSchema,
  monthQuery,
  profileSchema,
  settingsSchema,
} from './people.schema';

const id = (req: Request) => parse(uuid, req.params.id);

/** GET /people/settings */
export const getSettings = async (req: Request, res: Response) => res.json({ data: await people.getSettings(req.ctx!, req.user!.bankId!) });
/** PUT /people/settings */
export const saveSettings = async (req: Request, res: Response) =>
  res.json({ data: await people.saveSettings(req.ctx!, req.user!.bankId!, parse(settingsSchema, req.body), req) });
/** PUT /people/units/:id/location */
export const setLocation = async (req: Request, res: Response) =>
  res.json({ data: await people.setUnitLocation(req.ctx!, req.user!, id(req), parse(locationSchema, req.body), req) });

/** GET /people */
export const list = async (req: Request, res: Response) => {
  const q = parse(z.object({ q: z.string().trim().max(60).optional() }), req.query);
  res.json({ items: await people.list(req.ctx!, req.user!, q.q) });
};
/** GET /people/:id */
export const get = async (req: Request, res: Response) => res.json({ data: await people.get(req.ctx!, req.user!, id(req)) });
/** PATCH /people/:id */
export const update = async (req: Request, res: Response) =>
  res.json({ data: await people.update(req.ctx!, req.user!, id(req), parse(profileSchema, req.body), req) });
/** GET /people/:id/leave */
export const personLeave = async (req: Request, res: Response) => res.json({ data: await leave.ofPerson(req.ctx!, req.user!, id(req)) });

/** GET /people/leave/mine */
export const myLeave = async (req: Request, res: Response) => res.json({ data: await leave.mine(req.ctx!, req.user!) });
/** POST /people/leave */
export const requestLeave = async (req: Request, res: Response) =>
  res.status(201).json({ data: await leave.request(req.ctx!, req.user!, parse(leaveSchema, req.body), req) });
/** GET /people/leave/inbox */
export const leaveInbox = async (req: Request, res: Response) => res.json({ data: await leave.inbox(req.ctx!, req.user!) });
/** POST /people/leave/:id/decide */
export const decide = async (req: Request, res: Response) =>
  res.json({ data: await leave.decide(req.ctx!, req.user!, id(req), parse(decideSchema, req.body), req) });
/** POST /people/leave/:id/cancel */
export const cancel = async (req: Request, res: Response) => res.json({ data: await leave.cancel(req.ctx!, req.user!, id(req), req) });
/** POST /people/leave/adjust */
export const adjust = async (req: Request, res: Response) =>
  res.status(201).json({ data: await leave.adjust(req.ctx!, req.user!, parse(adjustSchema, req.body), req) });

/** POST /people/attendance/check-in */
export const checkIn = async (req: Request, res: Response) =>
  res.json({ data: await att.checkIn(req.ctx!, req.user!, parse(checkInSchema, req.body ?? {}), req) });
/** POST /people/attendance/check-out */
export const checkOut = async (req: Request, res: Response) => res.json({ data: await att.checkOut(req.ctx!, req.user!) });
/** GET /people/attendance/mine */
export const myAttendance = async (req: Request, res: Response) => res.json({ data: await att.mineView(req.ctx!, req.user!) });
/** GET /people/attendance/day */
export const dayView = async (req: Request, res: Response) => res.json({ data: await att.dayView(req.ctx!, req.user!, parse(dayQuery, req.query).date) });
/** PUT /people/attendance/mark */
export const mark = async (req: Request, res: Response) => res.json({ data: await att.mark(req.ctx!, req.user!, parse(markSchema, req.body), req) });
/** POST /people/attendance/import */
export const importCsv = async (req: Request, res: Response) =>
  res.json({ data: await att.importCsv(req.ctx!, req.user!, parse(importSchema, req.body).csv, req) });
/** GET /people/attendance/month */
export const month = async (req: Request, res: Response) => res.json({ data: await att.month(req.ctx!, req.user!, parse(monthQuery, req.query).month) });
/** POST /people/attendance/timesheet-link: a five-minute link to the month as Excel. */
export const timesheetLink = async (req: Request, res: Response) => {
  const q = parse(monthQuery, req.body);
  const token = signDownload({ sub: req.user!.id, bid: req.user!.bankId!, what: 'timesheet', arg: q.month });
  res.json({ data: { url: `/api/v1/public/download/${token}` } });
};
