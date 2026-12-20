// Controller: handles each me request, using the model and the view.
import * as model from './me.model';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { camelRow } from '../../lib/case';
import { parse } from '../../lib/validate';
import { DEFAULT_SETTINGS } from './me.model';
import { settingsSchema } from './me.schema';

/** GET /me: Everything the app needs after sign-in: profile, role label, unit, bank branding, modules, permissions, settings. */
export const list = async (req: Request, res: Response) => {
  const data = await model.list(req.ctx!, req.user!);
  res.json({ data });
};

/** PATCH /me/settings */
export const updateSettings = async (req: Request, res: Response) => {
  const body = parse(settingsSchema, req.body);
  const row = await model.updateSettings(req.ctx!, req.user!, body);
  res.json({ data: { ...DEFAULT_SETTINGS, ...camelRow(row), userId: undefined, updatedAt: undefined } });
};

/** PATCH /me/profile */
export const updateProfile = async (req: Request, res: Response) => {
  const body = parse(
    z.object({
      fullName: z.string().trim().min(2, 'Enter your full name').max(120).optional(),
      phone: z.string().trim().max(30).nullable().optional(),
    }),
    req.body,
  );
  await model.updateProfile(req.ctx!, req.user!, body);
  res.json({ data: { ok: true } });
};

/** POST /me/devices */
export const devices = async (req: Request, res: Response) => {
  const body = parse(z.object({ platform: z.enum(['android', 'ios', 'web']), pushToken: z.string().min(10).max(500) }), req.body);
  await model.devices(req.ctx!, req.user!, body);
  res.json({ data: { ok: true } });
};

/** POST /me/devices/remove: Sign-out on a phone: stop pushing to it. */
export const devicesRemove = async (req: Request, res: Response) => {
  const body = parse(z.object({ pushToken: z.string().min(10).max(500) }), req.body);
  await model.devicesRemove(req.ctx!, req.user!, body);
  res.json({ data: { ok: true } });
};

/** GET /me/devices */
export const getDevices = async (req: Request, res: Response) => {
  const items = await model.getDevices(req.ctx!, req.user!);
  res.json({ items });
};

/** GET /me/branches: Branches in the user's area, for pickers (visits, findings, watchlist, customers). */
export const getBranches = async (req: Request, res: Response) => {
  const items = await model.getBranches(req.ctx!, req.user!);
  res.json({ items });
};
