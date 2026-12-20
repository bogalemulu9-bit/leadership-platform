// Controller: handles each download-public request, using the model and the view.
import * as model from './download-public.model';
import type { Request, Response } from 'express';
import { systemCtx, type Ctx } from '../../db/knex';
import { verifyDownload } from '../../lib/downloads';
import { storage } from '../../lib/storage';
import { monthXlsx } from '../people/attendance.model';
import { teamXlsx } from '../performance/performance.model';

/** GET /public/download/:token */
export const getDownload = async (req: Request, res: Response) => {
  const c = verifyDownload(String(req.params.token));
  const user = await model.activeUserForLink(systemCtx, c);
  if (!user || user.bankId !== c.bid) return res.status(404).type('text/plain').send('Not found');
  const ctx: Ctx = { userId: user.id, bankId: user.bankId, role: user.roleKey, unitId: user.orgUnitId, platform: false };
  if (c.what === 'upload-template' && (c.arg === 'kpi' || c.arg === 'watchlist')) {
    const buf = await model.uploadTemplate(ctx, user, c);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${c.arg === 'kpi' ? 'branch-kpi-template' : 'watchlist-template'}.xlsx"`);
    res.setHeader('Cache-Control', 'no-store');
    return res.send(buf);
  }
  if (c.what === 'performance') {
    const buf = await teamXlsx(ctx, { id: user.id, bankId: user.bankId, role: user.roleKey, unitId: user.orgUnitId }, c.arg || undefined);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="performance-${c.arg || 'current'}.xlsx"`);
    res.setHeader('Cache-Control', 'no-store');
    return res.send(buf);
  }
  if (c.what === 'timesheet' && c.arg && /^\d{4}-\d{2}$/.test(c.arg)) {
    const buf = await monthXlsx(ctx, { id: user.id, bankId: user.bankId, role: user.roleKey, unitId: user.orgUnitId }, c.arg);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="attendance-${c.arg}.xlsx"`);
    res.setHeader('Cache-Control', 'no-store');
    return res.send(buf);
  }
  if (c.what === 'onboarding-template') {
    const buf = await model.onboardingTemplate(ctx, user);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="branches-and-people.xlsx"');
    res.setHeader('Cache-Control', 'no-store');
    return res.send(buf);
  }
  if (c.what === 'own-file' && c.arg) {
    const f = await model.ownFile(ctx, c, user);
    if (!f) return res.status(404).type('text/plain').send('Not found');
    res.setHeader('Content-Type', f.mimeType);
    res.setHeader('Content-Disposition', `attachment; filename="${encodeURIComponent(f.fileName)}"`);
    res.setHeader('Cache-Control', 'private, no-store');
    return res.send(await storage.get(f.storageKey));
  }
  if (c.what === 'cases' && c.arg) {
    const buf = await model.casesXlsx(ctx, user, c);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="complaints-and-incidents.xlsx"');
    res.setHeader('Cache-Control', 'no-store');
    return res.send(buf);
  }
  if (c.what === 'document' && c.arg) {
    const f = await model.documentFile(ctx, user, c);
    if (!f) return res.status(404).type('text/plain').send('Not found');
    res.setHeader('Content-Type', f.mimeType);
    res.setHeader('Content-Disposition', `inline; filename="${encodeURIComponent(f.fileName)}"`);
    res.setHeader('Cache-Control', 'private, no-store');
    return res.send(await storage.get(f.storageKey));
  }
  if (c.what === 'assets' && c.arg) {
    const buf = await model.assetsXlsx(ctx, user, c);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="asset-register.xlsx"');
    res.setHeader('Cache-Control', 'no-store');
    return res.send(buf);
  }
  if (c.what === 'budget' && c.arg) {
    const buf = await model.budgetXlsx(ctx, user, c);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="budget-${c.arg.split(':')[0]}.xlsx"`);
    res.setHeader('Cache-Control', 'no-store');
    return res.send(buf);
  }
  if (c.what === 'expense-receipt' && c.arg) {
    const f = await model.expenseReceipt(ctx, user, c);
    if (!f) return res.status(404).type('text/plain').send('Not found');
    res.setHeader('Content-Type', f.mimeType);
    res.setHeader('Content-Disposition', `inline; filename="${encodeURIComponent(f.fileName)}"`);
    res.setHeader('Cache-Control', 'private, no-store');
    return res.send(await storage.get(f.storageKey));
  }
  if (c.what === 'approval-file' && c.arg) {
    const f = await model.approvalFile(ctx, user, c);
    if (!f) return res.status(404).type('text/plain').send('Not found');
    res.setHeader('Content-Type', f.mimeType);
    res.setHeader('Content-Disposition', `inline; filename="${encodeURIComponent(f.fileName)}"`);
    res.setHeader('Cache-Control', 'private, no-store');
    return res.send(await storage.get(f.storageKey));
  }
  if (c.what === 'mail-attachment' && c.arg) {
    const a = await model.mailAttachment(ctx, user, c);
    res.setHeader('Content-Type', a.contentType || 'application/octet-stream');
    res.setHeader('Content-Disposition', `inline; filename="${encodeURIComponent(a.filename)}"`);
    res.setHeader('Cache-Control', 'private, no-store');
    return res.send(a.content);
  }
  res.status(404).type('text/plain').send('Not found');
};
