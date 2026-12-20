// Model: validation rules for data coming into admin.
import { BANK_ROLE_KEYS } from '@blp/shared';
import { z } from 'zod';
import { email, uuid } from '../../lib/validate';

export const bankRoleEnum = z.enum(BANK_ROLE_KEYS as [string, ...string[]]);

export const unitSchema = z.object({
  name: z.string().trim().min(2, 'Enter a name').max(120),
  parentId: uuid.nullable().optional(),
  code: z.string().trim().max(30).nullable().optional(),
});

export const userSchema = z.object({
  fullName: z.string().trim().min(2, 'Enter the full name').max(120),
  email,
  phone: z.string().trim().max(30).optional(),
  /** A standard position… */
  roleKey: bankRoleEnum.optional(),
  /** …or one of the organisation's own positions (it decides the access). */
  positionId: uuid.nullable().optional(),
  orgUnitId: uuid.nullable().optional(),
});
