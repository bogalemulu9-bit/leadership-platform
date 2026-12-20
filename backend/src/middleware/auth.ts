import { hasPermission, type Permission, type RoleKey } from '@blp/shared';
import type { NextFunction, Request, Response } from 'express';
import { withCtx, type Ctx } from '../db/knex';
import { AppError, forbidden } from '../lib/errors';
import { verifyAccess } from '../lib/tokens';

export interface AuthUser {
  id: string;
  bankId: string | null;
  role: RoleKey;
  unitId: string | null;
  fullName: string;
  email: string;
  mustChangePassword: boolean;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
      ctx?: Ctx;
    }
  }
}

/** Verify the access token, then load the user fresh so disabled users and role changes apply at once. */
export async function requireAuth(req: Request, _res: Response, next: NextFunction) {
  const header = req.get('authorization') ?? '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  if (!token) throw new AppError('UNAUTHORIZED', 'Please sign in');
  const claims = verifyAccess(token);
  const ctx: Ctx = {
    userId: claims.sub,
    bankId: claims.bankId,
    role: claims.role,
    unitId: claims.unitId,
    platform: claims.role === 'super_admin',
  };
  const row = await withCtx(ctx, (trx) =>
    trx('users as u')
      .leftJoin('banks as b', 'b.id', 'u.bank_id')
      .where('u.id', claims.sub)
      .first('u.id', 'u.bank_id', 'u.role_key', 'u.org_unit_id', 'u.full_name', 'u.email', 'u.status', 'u.must_change_password', 'b.status as bank_status'),
  );
  if (!row || row.status !== 'active') throw new AppError('UNAUTHORIZED', 'Your account is not active');
  if (row.bankStatus && row.bankStatus !== 'active') throw new AppError('UNAUTHORIZED', 'Your bank account is suspended');
  req.user = {
    id: row.id,
    bankId: row.bankId,
    role: row.roleKey,
    unitId: row.orgUnitId,
    fullName: row.fullName,
    email: row.email,
    mustChangePassword: row.mustChangePassword,
  };
  req.ctx = { ...ctx, role: row.roleKey, unitId: row.orgUnitId, bankId: row.bankId };
  next();
}

export const requirePermission = (permission: Permission) => (req: Request, _res: Response, next: NextFunction) => {
  if (!req.user || !hasPermission(req.user.role, permission)) throw forbidden();
  next();
};

/** Users who must change their temporary password may only use the account routes. */
export function requirePasswordChanged(req: Request, _res: Response, next: NextFunction) {
  if (req.user?.mustChangePassword) throw new AppError('FORBIDDEN', 'Change your temporary password first');
  next();
}
