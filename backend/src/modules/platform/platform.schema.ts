// Model: validation rules for data coming into platform.
import { BANK_ROLE_KEYS, MAX_LEVELS, ORG_TYPES } from '@blp/shared';
import { z } from 'zod';
import { email, hexColor } from '../../lib/validate';

export const createBankSchema = z.object({
  name: z.string().trim().min(2, 'Enter the name').max(120),
  /** Bank, government office, company or other: decides the starting names of levels and positions. */
  orgType: z.enum(ORG_TYPES).default('bank'),
  shortName: z
    .string()
    .trim()
    .min(2)
    .max(20)
    .regex(/^[A-Za-z0-9-]+$/, 'Use letters, numbers and dashes only'),
  primaryColor: hexColor.optional(),
  accentColor: hexColor.optional(),
  admin: z.object({
    fullName: z.string().trim().min(2, 'Enter the admin name').max(120),
    email,
    phone: z.string().trim().max(30).optional(),
  }),
});

const name = (what: string) => z.string().trim().min(2, `Enter the ${what}`).max(60);
const roleEnum = z.enum(BANK_ROLE_KEYS as [string, ...string[]]);

/** Start again from a template: names of levels and positions (and, if asked, which modules are on). */
export const templateSchema = z.object({ orgType: z.enum(ORG_TYPES), modules: z.boolean().default(false) });

/** Names of the structure levels, from the top: "Regional Bureau", "Zone", "Woreda Office"… */
export const levelLabelsSchema = z.object({
  levels: z.array(name('level name')).min(1, 'Add at least one level').max(MAX_LEVELS, `Up to ${MAX_LEVELS} levels`),
});

/** Rename standard positions and hide the ones this organisation does not use. */
export const roleLabelsSchema = z.object({
  labels: z.partialRecord(roleEnum, name('position name')).default({}),
  hidden: z.array(roleEnum).optional(),
});

/** One of the organisation's own positions, with the access of a standard position. */
export const positionSchema = z.object({ name: name('position name'), baseRole: roleEnum, sortOrder: z.number().int().min(0).max(999).optional() });

/** Super Admin changes a user of an organisation. */
export const platformUserSchema = z.object({
  fullName: z.string().trim().min(2).max(120).optional(),
  phone: z.string().trim().max(30).optional(),
  roleKey: roleEnum.optional(),
  positionId: z.string().uuid().nullable().optional(),
  orgUnitId: z.string().uuid().nullable().optional(),
  status: z.enum(['active', 'disabled']).optional(),
});
