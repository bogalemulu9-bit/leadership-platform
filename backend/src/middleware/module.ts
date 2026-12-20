import type { ModuleKey } from '@blp/shared';
import type { NextFunction, Request, Response } from 'express';
import { withCtx } from '../db/knex';
import { AppError } from '../lib/errors';

/** Refuse a module's routes when the Super Admin switched the module off for this bank. */
export const requireModule = (key: ModuleKey) => async (req: Request, _res: Response, next: NextFunction) => {
  const bankId = req.user?.bankId;
  if (!bankId) throw new AppError('MODULE_DISABLED', 'This module is not available');
  const row = await withCtx(req.ctx!, (trx) => trx('bank_modules').where({ bank_id: bankId, module_key: key }).first('enabled'));
  if (!row?.enabled) throw new AppError('MODULE_DISABLED', 'This module is switched off for your bank');
  next();
};
