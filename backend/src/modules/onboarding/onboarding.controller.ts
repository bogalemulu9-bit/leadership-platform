// Controller: handles each onboarding request, using the model and the view.
import * as model from './onboarding.model';
import ExcelJS from 'exceljs';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { hashSecret, tempPassword } from '../../lib/crypto';
import { signDownload } from '../../lib/downloads';
import { AppError, notFound } from '../../lib/errors';
import { parse, uuid } from '../../lib/validate';
import { publicUrl } from '../letters/letters.service';
import { norm, PersonRow } from './onboarding.model';

export function sheetRows(wb: ExcelJS.Workbook, name: string, index: number): string[][] {
  const ws = wb.worksheets.find((w) => w.name.trim().toLowerCase() === name.toLowerCase()) ?? wb.worksheets[index];
  if (!ws) return [];
  const out: string[][] = [];
  ws.eachRow({ includeEmpty: false }, (r, n) => {
    if (n === 1) return;
    const v: any[] = [];
    for (let c = 1; c <= 5; c++) {
      const x: any = r.getCell(c).value;
      v.push(x && typeof x === 'object' ? (x.text ?? x.result ?? (x.richText ? x.richText.map((t: any) => t.text).join('') : '')) : (x ?? ''));
    }
    if (v.some((x) => norm(x))) out.push(v.map(norm));
  });
  return out;
}

/** POST /onboarding/template-link */
export const templateLink = async (req: Request, res: Response) => {
  const token = signDownload({ sub: req.user!.id, bid: req.user!.bankId!, what: 'onboarding-template' });
  res.json({ data: { url: publicUrl(`/api/v1/public/download/${token}`) } });
};

/** POST /onboarding/preview */
export const preview = async (req: Request, res: Response) => {
  if (!req.file) throw new AppError('VALIDATION_ERROR', 'Choose the filled Excel file', { file: 'Required' });
  if (!req.file.originalname.toLowerCase().endsWith('.xlsx')) throw new AppError('VALIDATION_ERROR', 'Use the Excel template (.xlsx)', { file: '.xlsx only' });
  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(req.file.buffer as any);
  } catch {
    throw new AppError('VALIDATION_ERROR', 'This Excel file could not be read', { file: 'Unreadable' });
  }
  const sRows = sheetRows(wb, 'Structure', 0);
  const pRows = sheetRows(wb, 'People', 1);
  if (sRows.length + pRows.length > 3000) throw new AppError('VALIDATION_ERROR', 'Too many rows (over 3,000). Split the file.');

  const data = await model.preview(req.ctx!, req.user!, req, sRows, pRows);
  res.status(201).json({ data });
};

/** POST /onboarding/:id/import: POST /onboarding/:id/import */
export const runImport = async (req: Request, res: Response) => {
  const id = parse(uuid, req.params.id);
  // Hash outside the transaction: argon2 is slow on purpose.
  const pre = await model.findImport(req.ctx!, req.user!, id);
  if (!pre) throw notFound('Import');
  if (pre.status !== 'validated') throw new AppError('CONFLICT', 'This file was already imported');
  const newPeople = (pre.plan.people as PersonRow[]).filter((p) => !p.error && p.status === 'new');
  const creds = await Promise.all(
    newPeople.map(async (p) => {
      const pw = tempPassword();
      return { email: p.email, pw, hash: await hashSecret(pw) };
    }),
  );

  const data = await model.runImport(req.ctx!, req.user!, req, id, newPeople, creds);
  res.json({ data });
};

/** POST /onboarding/:id/welcome-link */
export const welcomeLink = async (req: Request, res: Response) => {
  const id = parse(uuid, req.params.id);
  const imp = await model.welcomeLink(req.ctx!, req.user!, id);
  if (!imp?.welcomeFileId) throw notFound('Welcome list');
  const token = signDownload({ sub: req.user!.id, bid: req.user!.bankId!, what: 'own-file', arg: imp.welcomeFileId });
  res.json({ data: { url: publicUrl(`/api/v1/public/download/${token}`) } });
};

/** DELETE /onboarding/:id/welcome: Delete the welcome list once the passwords are handed out. */
export const removeWelcome = async (req: Request, res: Response) => {
  const id = parse(uuid, req.params.id);
  await model.removeWelcome(req.ctx!, req.user!, req, id);
  res.status(204).end();
};

/** GET /onboarding/imports */
export const getImports = async (req: Request, res: Response) => {
  const items = await model.getImports(req.ctx!, req.user!);
  res.json({ items: items.map((i: any) => ({ ...i, hasWelcomeList: !!i.welcomeFileId, welcomeFileId: undefined })) });
};

/** GET /onboarding/checklist */
export const getChecklist = async (req: Request, res: Response) => {
  const bankId = req.user!.bankId!;
  const data = await model.getChecklist(req.ctx!, bankId);
  res.json({ data });
};

// ---------------- Usage ----------------
/** GET /onboarding/usage: Who uses the app and what for. Activity = signing in, opening the app (session refresh) or changing something. */
export const getUsage = async (req: Request, res: Response) => {
  const q = parse(z.object({ days: z.coerce.number().int().min(1).max(90).default(14) }), req.query);
  const bankId = req.user!.bankId!;
  const data = await model.getUsage(req.ctx!, bankId, q);
  res.json({ data });
};
