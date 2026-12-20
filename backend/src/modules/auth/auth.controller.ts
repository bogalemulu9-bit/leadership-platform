// Controller: handles each auth request, using the model and the view.
import * as model from './auth.model';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { systemCtx } from '../../db/knex';
import { AppError } from '../../lib/errors';
import { signStepUp } from '../../lib/tokens';
import { email, parse } from '../../lib/validate';
import { LOCK_MINUTES } from './auth.model';
import { passwordSchema, pinSchema } from './auth.schema';

/** POST /auth/login: Email + password sign-in. */
export const login = async (req: Request, res: Response) => {
  const body = parse(z.object({ email, password: z.string().min(1, 'Enter your password') }), req.body);
  const result = await model.login(systemCtx, req, body);
  if ('error' in result) {
    // Failed attempt is committed (counter + audit), then the error is returned.
    if (result.error === 'locked') throw new AppError('LOCKED', `Too many wrong passwords. Try again after ${LOCK_MINUTES} minutes.`);
    throw new AppError('UNAUTHORIZED', 'Email or password is not correct');
  }
  res.json({ data: result });
};

/** POST /auth/refresh: Exchange a refresh token for a new pair. A reused (already revoked) token revokes every session of that user. */
export const refresh = async (req: Request, res: Response) => {
  const body = parse(z.object({ refreshToken: z.string().min(10) }), req.body);
  const result = await model.refresh(systemCtx, body);
  if ('error' in result) throw new AppError('UNAUTHORIZED', 'Your session has ended. Please sign in again.');
  res.json({ data: result });
};

/** POST /auth/pin-login: Reopen the app with the 6-digit PIN: checks the PIN and rotates the stored refresh token. */
export const pinLogin = async (req: Request, res: Response) => {
  const body = parse(z.object({ refreshToken: z.string().min(10), pin: pinSchema }), req.body);
  const result = await model.pinLogin(systemCtx, body);
  if ('error' in result) {
    if (result.error === 'pin') throw new AppError('UNAUTHORIZED', 'Wrong PIN');
    if (result.error === 'pinoff') throw new AppError('UNAUTHORIZED', 'Too many wrong PINs. Sign in with your password.');
    if (result.error === 'nopin') throw new AppError('UNAUTHORIZED', 'No PIN set. Sign in with your password.');
    throw new AppError('UNAUTHORIZED', 'Your session has ended. Please sign in again.');
  }
  res.json({ data: result });
};

/** POST /auth/logout */
export const logout = async (req: Request, res: Response) => {
  const body = parse(z.object({ refreshToken: z.string().min(10) }), req.body);
  await model.logout(systemCtx, body);
  res.json({ data: { ok: true } });
};

/** POST /auth/change-password */
export const changePassword = async (req: Request, res: Response) => {
  const body = parse(z.object({ currentPassword: z.string().min(1), newPassword: passwordSchema }), req.body);
  if (body.currentPassword === body.newPassword) {
    throw new AppError('VALIDATION_ERROR', 'Choose a new password that is different', { newPassword: 'Must be different' });
  }
  await model.changePassword(req.ctx!, req.user!, req, body);
  res.json({ data: { ok: true } });
};

/** POST /auth/pin: Set or change the PIN. Needs the password. */
export const pin = async (req: Request, res: Response) => {
  const body = parse(z.object({ password: z.string().min(1), pin: pinSchema }), req.body);
  if (/^(\d)\1{5}$/.test(body.pin) || ['123456', '654321'].includes(body.pin)) {
    throw new AppError('VALIDATION_ERROR', 'Choose a PIN that is harder to guess', { pin: 'Too easy to guess' });
  }
  await model.pin(req.ctx!, req.user!, req, body);
  res.json({ data: { ok: true } });
};

/** POST /auth/verify-pin: PIN check for sensitive actions (signing, sharing, SMS): returns a 5-minute step-up token. */
export const verifyPin = async (req: Request, res: Response) => {
  const body = parse(z.object({ pin: pinSchema }), req.body);
  const outcome = await model.verifyPin(req.ctx!, req.user!, body);
  if (outcome === 'nopin') throw new AppError('VALIDATION_ERROR', 'Set a PIN first in Settings');
  if (outcome === 'pinoff') throw new AppError('UNAUTHORIZED', 'Too many wrong PINs. Your PIN was switched off; set a new one in Settings.');
  if (outcome === 'wrong') throw new AppError('VALIDATION_ERROR', 'Wrong PIN', { pin: 'Wrong PIN' });
  res.json({ data: { stepUpToken: signStepUp(req.user!.id) } });
};
