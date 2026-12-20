import jwt from 'jsonwebtoken';
import { config } from '../config';
import { AppError } from './errors';

/** Five-minute links for files the app opens in the browser (templates, exports). */
export type DownloadClaims = { typ: 'download'; sub: string; bid: string; what: string; arg?: string };

export const signDownload = (c: Omit<DownloadClaims, 'typ'>) => jwt.sign({ ...c, typ: 'download' }, config.JWT_ACCESS_SECRET, { expiresIn: '5m' });

export function verifyDownload(token: string): DownloadClaims {
  try {
    const c = jwt.verify(token, config.JWT_ACCESS_SECRET) as any;
    if (c.typ !== 'download') throw new Error('wrong');
    return c;
  } catch {
    throw new AppError('UNAUTHORIZED', 'This link has expired. Try again from the app.');
  }
}
