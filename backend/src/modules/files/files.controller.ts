// Controller: handles each files request, using the model and the view.
import * as model from './files.model';
import type { Request, Response } from 'express';
import crypto from 'node:crypto';
import { z } from 'zod';
import { AppError, notFound } from '../../lib/errors';
import { storage } from '../../lib/storage';
import { parse, uuid } from '../../lib/validate';
import { ALLOWED } from './files.model';

function detectMime(buf: Buffer): string | null {
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'image/png';
  if (buf[0] === 0x25 && buf[1] === 0x50 && buf[2] === 0x44 && buf[3] === 0x46) return 'application/pdf';
  if (buf[0] === 0x52 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x46) return 'image/webp';
  if (buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46) return 'image/gif';
  if (buf[0] === 0x50 && buf[1] === 0x4b && buf[2] === 0x03 && buf[3] === 0x04) return 'application/zip'; // xlsx/docx
  if (buf[0] === 0xd0 && buf[1] === 0xcf && buf[2] === 0x11 && buf[3] === 0xe0) return 'application/msword'; // .doc/.xls
  return null;
}

/** POST /files: Upload one file (field name "file"). Super Admin passes ?bankId= to upload a bank logo. Returns the file id to use in other calls. */
export const create = async (req: Request, res: Response) => {
  const file = req.file;
  if (!file) throw new AppError('VALIDATION_ERROR', 'Choose a file to upload', { file: 'Required' });
  if (!ALLOWED.test(file.mimetype)) throw new AppError('VALIDATION_ERROR', 'This file type is not allowed', { file: 'Not allowed' });
  const detected = detectMime(file.buffer);
  if (detected && !ALLOWED.test(detected)) throw new AppError('VALIDATION_ERROR', 'The file content does not match its type', { file: 'Not allowed' });
  const q = parse(z.object({ bankId: uuid.optional(), private: z.enum(['true', 'false']).optional() }), req.query);
  const bankId = req.user!.role === 'super_admin' ? (q.bankId ?? null) : req.user!.bankId;
  const id = crypto.randomUUID();
  const ext = (file.originalname.match(/\.[A-Za-z0-9]{1,8}$/)?.[0] ?? '').toLowerCase();
  const key = `${bankId ?? 'platform'}/${new Date().toISOString().slice(0, 7)}/${id}${ext}`;
  await storage.put(key, file.buffer);
  const row = await model.create(req.ctx!, req.user!, id, bankId, q, key, file).catch(async (err) => {
    await storage.remove(key);
    throw err;
  });
  res.status(201).json({ data: row });
};

/** GET /files/:id: Download a file of your own bank. Private files only by their owner. */
export const get = async (req: Request, res: Response) => {
  const id = parse(uuid, req.params.id);
  const f = await model.get(req.ctx!, id);
  if (!f || (f.isPrivate && f.ownerId !== req.user!.id)) throw notFound('File');
  const data = await storage.get(f.storageKey);
  res.setHeader('Content-Type', f.mimeType);
  res.setHeader('Content-Disposition', `inline; filename="${encodeURIComponent(f.fileName)}"`);
  res.setHeader('Cache-Control', 'private, max-age=3600');
  res.send(data);
};
