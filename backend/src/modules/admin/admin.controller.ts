// Controller: handles each admin request, using the model and the view.
import * as model from './admin.model';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { hashSecret, tempPassword } from '../../lib/crypto';
import { forbidden } from '../../lib/errors';
import { parse, patchSchema, uuid } from '../../lib/validate';
import { MAX_LEVEL } from './admin.model';
import { bankRoleEnum, unitSchema, userSchema } from './admin.schema';

/** GET /admin/meta: Labels and lists the admin screens need for pickers. */
export const getMeta = async (req: Request, res: Response) => {
  const data = await model.getMeta(req.ctx!, req.user!);
  res.json({ data });
};

// ---------- Structure ----------
/** GET /admin/org-units */
export const getOrgUnits = async (req: Request, res: Response) => {
  const rows = await model.getOrgUnits(req.ctx!);
  res.json({ items: rows });
};

/** POST /admin/org-units */
export const orgUnits = async (req: Request, res: Response) => {
  const body = parse(unitSchema, req.body);
  const unit = await model.orgUnits(req.ctx!, req.user!, req, body);
  res.status(201).json({ data: unit });
};

/** PATCH /admin/org-units/:id */
export const updateOrgUnits = async (req: Request, res: Response) => {
  const id = parse(uuid, req.params.id);
  const body = parse(patchSchema(unitSchema).extend({ isActive: z.boolean().optional() }), req.body);
  const unit = await model.updateOrgUnits(req.ctx!, req, id, body);
  res.json({ data: unit });
};

/** PUT /admin/level-labels */
export const setLevelLabels = async (req: Request, res: Response) => {
  const body = parse(
    z.object({
      labels: z
        .array(z.object({ level: z.number().int().min(1).max(MAX_LEVEL), label: z.string().trim().min(2).max(40) }))
        .min(1)
        .max(MAX_LEVEL),
    }),
    req.body,
  );
  await model.setLevelLabels(req.ctx!, req.user!, req, body);
  res.json({ data: { ok: true } });
};

// ---------- Users ----------
/** GET /admin/users */
export const listUsers = async (req: Request, res: Response) => {
  const q = parse(
    z.object({
      q: z.string().trim().max(100).optional(),
      role: bankRoleEnum.optional(),
      unitId: uuid.optional(),
      status: z.enum(['active', 'disabled']).optional(),
      limit: z.coerce.number().int().min(1).max(100).default(30),
      offset: z.coerce.number().int().min(0).default(0),
    }),
    req.query,
  );
  const result = await model.listUsers(req.ctx!, req.user!, q);
  res.json(result);
};

/** GET /admin/users/:id */
export const getUser = async (req: Request, res: Response) => {
  const id = parse(uuid, req.params.id);
  const data = await model.getUser(req.ctx!, req.user!, id);
  res.json({ data });
};

/** POST /admin/users */
export const users = async (req: Request, res: Response) => {
  const body = parse(userSchema, req.body);
  const password = tempPassword();
  const passwordHash = await hashSecret(password);
  const user = await model.users(req.ctx!, req.user!, req, body, passwordHash);
  res.status(201).json({ data: { ...user, temporaryPassword: password } });
};

/** PATCH /admin/users/:id */
export const updateUsers = async (req: Request, res: Response) => {
  const id = parse(uuid, req.params.id);
  const body = parse(patchSchema(userSchema.omit({ email: true })).extend({ status: z.enum(['active', 'disabled']).optional() }), req.body);
  if (id === req.user!.id && (body.status === 'disabled' || (body.roleKey && body.roleKey !== 'bank_admin'))) {
    throw forbidden('You cannot disable yourself or remove your own admin role');
  }
  const user = await model.updateUsers(req.ctx!, req.user!, req, id, body);
  res.json({ data: user });
};

/** POST /admin/users/:id/reset-password */
export const usersResetPassword = async (req: Request, res: Response) => {
  const id = parse(uuid, req.params.id);
  const password = tempPassword();
  const passwordHash = await hashSecret(password);
  await model.usersResetPassword(req.ctx!, req, id, passwordHash);
  res.json({ data: { temporaryPassword: password } });
};

/** GET /admin/users/:id/assistants */
export const getUsersAssistants = async (req: Request, res: Response) => {
  const id = parse(uuid, req.params.id);
  const rows = await model.getUsersAssistants(req.ctx!, id);
  res.json({ items: rows });
};

/** PUT /admin/users/:id/assistants */
export const setUsersAssistants = async (req: Request, res: Response) => {
  const id = parse(uuid, req.params.id);
  const body = parse(z.object({ assistantIds: z.array(uuid).max(10) }), req.body);
  await model.setUsersAssistants(req.ctx!, req.user!, req, id, body);
  res.json({ data: { ok: true } });
};

// ---------- Requests and audit ----------
/** POST /admin/label-requests */
export const labelRequests = async (req: Request, res: Response) => {
  const body = parse(z.object({ roleKey: bankRoleEnum, label: z.string().trim().min(2).max(60), reason: z.string().trim().max(500).optional() }), req.body);
  const row = await model.labelRequests(req.ctx!, req.user!, req, body);
  res.status(201).json({ data: row });
};

/** GET /admin/label-requests */
export const getLabelRequests = async (req: Request, res: Response) => {
  const rows = await model.getLabelRequests(req.ctx!);
  res.json({ items: rows });
};

/** GET /admin/audit-log */
export const getAuditLog = async (req: Request, res: Response) => {
  const q = parse(
    z.object({
      entity: z.string().max(40).optional(),
      userId: uuid.optional(),
      before: z.coerce.number().int().optional(),
      limit: z.coerce.number().int().min(1).max(100).default(50),
    }),
    req.query,
  );
  const rows = await model.getAuditLog(req.ctx!, req.user!, q);
  res.json({ items: rows, nextCursor: rows.length === q.limit ? String(rows[rows.length - 1].id) : null });
};
