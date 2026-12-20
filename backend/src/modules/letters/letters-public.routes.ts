import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { isTest } from '../../config';
import * as ctrl from './letters-public.controller';

export const limiter = rateLimit({
  windowMs: 60_000,
  limit: isTest ? 1000 : 60,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (_req, res) => res.status(429).type('text/plain').send('Too many requests. Wait a minute and try again.'),
});
// Mounted at /l (share links for recipients) and /v (verification printed on each letter).
export const shareRouter = Router();
shareRouter.use(limiter);
shareRouter.get('/:token', ctrl.showSharedLetter);
shareRouter.get('/:token/pdf', ctrl.sharedLetterPdf);
export const verifyRouter = Router();
verifyRouter.use(limiter);
verifyRouter.get('/:code', ctrl.checkLetter);
// Mounted under /api/v1/public: short-lived links the app opens in the phone's PDF viewer.
export const letterFileRouter = Router();
letterFileRouter.use(limiter);
letterFileRouter.get('/letter-file/:token', ctrl.letterFile);
