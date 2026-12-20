import type { RoleKey } from '@blp/shared';
import jwt from 'jsonwebtoken';
import { config } from '../config';
import { AppError } from './errors';

export interface AccessClaims {
  sub: string;
  bankId: string | null;
  role: RoleKey;
  unitId: string | null;
  typ: 'access';
}

export const signAccess = (c: Omit<AccessClaims, 'typ'>) =>
  jwt.sign({ ...c, typ: 'access' }, config.JWT_ACCESS_SECRET, { expiresIn: `${config.ACCESS_TOKEN_MINUTES}m` });

export const signStepUp = (userId: string) => jwt.sign({ sub: userId, typ: 'stepup' }, config.JWT_ACCESS_SECRET, { expiresIn: '5m' });

export function verifyAccess(token: string): AccessClaims {
  try {
    const c = jwt.verify(token, config.JWT_ACCESS_SECRET) as any;
    if (c.typ !== 'access') throw new Error('wrong type');
    return c;
  } catch {
    throw new AppError('UNAUTHORIZED', 'Your session has expired. Please sign in again.');
  }
}

export function verifyStepUp(token: string | undefined, userId: string) {
  try {
    if (!token) throw new Error('missing');
    const c = jwt.verify(token, config.JWT_ACCESS_SECRET) as any;
    if (c.typ !== 'stepup' || c.sub !== userId) throw new Error('wrong');
  } catch {
    throw new AppError('FORBIDDEN', 'Confirm with your PIN or fingerprint first');
  }
}
