// Model: validation rules for the document library.
import { z } from 'zod';
import { uuid } from '../../lib/validate';

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Choose a date');
export const docSchema = z.object({
  typeId: uuid,
  title: z.string().trim().min(3, 'Give the document a title').max(200),
  fileId: uuid,
  description: z.string().trim().max(2000).nullable().optional(),
  referenceNo: z.string().trim().max(60).nullable().optional(),
  unitId: uuid.optional(),
  audience: z.enum(['all', 'units', 'roles']).optional(),
  unitIds: z.array(uuid).max(200).optional(),
  roleKeys: z.array(z.string().max(60)).max(30).optional(),
  mustConfirm: z.boolean().optional(),
  effectiveOn: date.nullable().optional(),
  reviewOn: date.nullable().optional(),
  tags: z.array(z.string().max(40)).max(10).optional(),
});
export const updateSchema = docSchema.omit({ fileId: true, unitId: true }).partial();
export const listQuery = z.object({
  box: z.enum(['library', 'toconfirm', 'mine']).optional(),
  typeId: uuid.optional(),
  q: z.string().max(100).optional(),
  archived: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
});
export const versionSchema = z.object({ fileId: uuid, note: z.string().trim().max(500).nullable().optional() });
export const statusSchema = z.object({ status: z.enum(['archived', 'published']) });
export const fileQuery = z.object({ version: z.coerce.number().int().min(1).optional() });
export const settingsSchema = z.object({ publishBy: z.enum(['admin', 'admin_and_heads']), notifyReaders: z.boolean() });
export const typesSchema = z.object({
  items: z
    .array(
      z.object({
        id: uuid.optional(),
        name: z.string().trim().min(2, 'Give it a name').max(80),
        description: z.string().trim().max(200).nullable().optional(),
        needsSignoff: z.boolean(),
        mustConfirm: z.boolean(),
        active: z.boolean(),
        remove: z.boolean().optional(),
      }),
    )
    .min(1)
    .max(60),
});
