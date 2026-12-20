import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { isTest } from '../../config';
import { requireAuth } from '../../middleware/auth';
import * as ctrl from './auth.controller';

export const loginLimiter = rateLimit({
  windowMs: 60_000,
  limit: isTest ? 1000 : 10,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (_req, res) => res.status(429).json({ error: { code: 'RATE_LIMITED', message: 'Too many attempts. Wait a minute and try again.' } }),
});
export const authRouter = Router();
/** Email + password sign-in. */
authRouter.post('/login', loginLimiter, ctrl.login);
/** Exchange a refresh token for a new pair. A reused (already revoked) token revokes every session of that user. */
authRouter.post('/refresh', ctrl.refresh);
/** Reopen the app with the 6-digit PIN: checks the PIN and rotates the stored refresh token. */
authRouter.post('/pin-login', loginLimiter, ctrl.pinLogin);
authRouter.post('/logout', ctrl.logout);
authRouter.post('/change-password', requireAuth, ctrl.changePassword);
/** Set or change the PIN. Needs the password. */
authRouter.post('/pin', requireAuth, ctrl.pin);
/** PIN check for sensitive actions (signing, sharing, SMS): returns a 5-minute step-up token. */
authRouter.post('/verify-pin', requireAuth, ctrl.verifyPin);
