// Controller: handles each uploads request, using the model and the view.
import * as model from './uploads.model';
import type { Request, Response } from 'express';
import crypto from 'node:crypto';
import { z } from 'zod';
import { type ScopeUser } from '../../lib/branches';
import { signDownload } from '../../lib/downloads';
import { AppError } from '../../lib/errors';
import { storage } from '../../lib/storage';
import { parse, uuid } from '../../lib/validate';
import { publicUrl } from '../letters/letters.service';
import { readTable } from './parse.service';
import { KINDS } from './uploads.model';

export const scopeUser = (req: any): ScopeUser => ({ id: req.user.id, bankId: req.user.bankId, role: req.user.role, unitId: req.user.unitId });

/** GET /uploads: What the upload screen needs: expected columns (with the bank's own header names) and recent uploads. */
export const list = async (req: Request, res: Response) => {
  const q = parse(z.object({ kind: z.enum(KINDS).default('kpi') }), req.query);
  const data = await model.list(req.ctx!, req.user!, q);
  res.json({ data });
};

/** POST /uploads/template-link: Link to an Excel template with the right columns and one row per branch in the user's area. */
export const templateLink = async (req: Request, res: Response) => {
  const body = parse(z.object({ kind: z.enum(KINDS) }), req.body);
  const token = signDownload({ sub: req.user!.id, bid: req.user!.bankId!, what: 'upload-template', arg: body.kind });
  res.json({ data: { url: publicUrl(`/api/v1/public/download/${token}`) } });
};

/** POST /uploads/preview: Read and check the file. Nothing is imported yet: the preview comes back with errors per row. */
export const preview = async (req: Request, res: Response) => {
  const q = parse(
    z.object({
      kind: z.enum(KINDS),
      periodDate: z
        .string()
        .regex(/^\d{4}-\d{2}-\d{2}$/)
        .optional(),
    }),
    { ...req.query, ...(req.body ?? {}) },
  );
  const file = req.file;
  if (!file) throw new AppError('VALIDATION_ERROR', 'Choose a file to upload', { file: 'Required' });
  const table = await readTable(file.buffer, file.originalname);
  if (table.rows.length > 5000)
    throw new AppError('VALIDATION_ERROR', 'The file has more than 5,000 rows. Split it and upload in parts.', { file: 'Too many rows' });
  const u = scopeUser(req);

  const fileId = crypto.randomUUID();
  const key = `${u.bankId}/uploads/${new Date().toISOString().slice(0, 7)}/${fileId}-${file.originalname.replace(/[^\w.-]+/g, '_').slice(-80)}`;
  await storage.put(key, file.buffer);
  const data = await model.preview(req.ctx!, u, q, table, fileId, key, file).catch(async (err) => {
    await storage.remove(key);
    throw err;
  });
  res.status(201).json({ data });
};

/** POST /uploads/:id/import: POST /uploads/:id/import */
export const runImport = async (req: Request, res: Response) => {
  const id = parse(uuid, req.params.id);
  const u = scopeUser(req);
  const data = await model.runImport(req.ctx!, req, id, u);
  res.json({ data });
};

/** POST /uploads/:id/discard */
export const discard = async (req: Request, res: Response) => {
  const id = parse(uuid, req.params.id);
  await model.discard(req.ctx!, req.user!, id);
  res.json({ data: { ok: true } });
};
