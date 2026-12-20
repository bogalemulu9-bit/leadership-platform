// Controller: handles each letters-public request, using the model and the view.
import * as model from './letters-public.model';
import type { Request } from 'express';
import { type Response } from 'express';
import { systemCtx, type Ctx } from '../../db/knex';
import { storage } from '../../lib/storage';
import { findShare } from './letters-public.model';
import { letterCheckView, letterNotFoundView, linkUnavailableView, page, sendPdf, sharedLetterView } from './letters-public.view';
import { verifyFileLink } from './letters.service';

/** GET /l/:token */
export const showSharedLetter = async (req: Request, res: Response) => {
  const found = await findShare(String(req.params.token).slice(0, 100));
  if (!found || !found.active) {
    return page(res, 404, linkUnavailableView(found?.bank, true));
  }
  page(res, 200, sharedLetterView(found.l, found.bank, String(req.params.token)));
};

/** GET /l/:token/pdf */
export const sharedLetterPdf = async (req: Request, res: Response) => {
  const found = await findShare(String(req.params.token).slice(0, 100));
  if (!found || !found.active) return page(res, 404, linkUnavailableView(found?.bank, false));
  const { s, l } = found;
  const f = await model.countViewAndGetPdf(systemCtx, s, l);
  sendPdf(res, await storage.get(f.storageKey), f.fileName, req.query.download === '1');
};

/** GET /v/:code */
export const checkLetter = async (req: Request, res: Response) => {
  const code = String(req.params.code)
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
  const pretty = code.length === 8 ? `${code.slice(0, 4)}-${code.slice(4)}` : code;
  const found = await model.findByVerifyCode(systemCtx, pretty);
  if (!found) {
    return page(res, 404, letterNotFoundView());
  }
  page(res, 200, letterCheckView(found.l, found.bank));
};

/** GET /public/letter-file/:token */
export const letterFile = async (req: Request, res: Response) => {
  const c = verifyFileLink(String(req.params.token));
  const user = await model.activeUserForLink(systemCtx, c);
  if (!user || user.bankId !== c.bid) return res.status(404).type('text/plain').send('Not found');
  const ctx: Ctx = { userId: user.id, bankId: user.bankId, role: user.roleKey, unitId: user.orgUnitId, platform: false };
  const download = req.query.download === '1';

  if (c.sample) {
    const pdf = await model.samplePdf(ctx, req, user);
    return sendPdf(res, pdf, 'sample-letter.pdf', download);
  }

  const out = await model.letterPdfFor(ctx, c, user);
  if (!out) return res.status(404).type('text/plain').send('Not found');
  sendPdf(res, out.pdf, out.name, download);
};
