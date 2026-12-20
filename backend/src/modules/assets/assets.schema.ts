// Model: validation rules for the asset register.
import { ASSET_CONDITIONS, ASSET_STATUSES } from '@blp/shared';
import { z } from 'zod';
import { uuid } from '../../lib/validate';

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Choose a date');
const money = z.number().min(0).max(1e15);
const text = (n: number) => z.string().trim().max(n).nullable().optional();
const note = z.string().trim().max(1000).nullable().optional();

export const assetSchema = z.object({
  name: z.string().trim().min(2, 'Give it a name').max(150),
  categoryId: uuid,
  tag: text(40),
  unitId: uuid.optional(),
  holderId: uuid.nullable().optional(),
  status: z.enum(ASSET_STATUSES).optional(),
  condition: z.enum(ASSET_CONDITIONS).optional(),
  serialNo: text(80),
  model: text(100),
  purchaseDate: date.nullable().optional(),
  purchaseCost: money.nullable().optional(),
  warrantyUntil: date.nullable().optional(),
  nextServiceOn: date.nullable().optional(),
  notes: text(2000),
});
export const updateSchema = assetSchema.omit({ unitId: true, holderId: true, status: true, condition: true }).partial();
export const listQuery = z.object({
  box: z.enum(['office', 'mine']).optional(),
  unitId: uuid.optional(),
  categoryId: uuid.optional(),
  status: z.enum(ASSET_STATUSES).optional(),
  q: z.string().max(100).optional(),
  due: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
});
export const actionSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('move'), unitId: uuid, note }),
  z.object({ action: z.literal('assign'), holderId: uuid.nullable(), note }),
  z.object({ action: z.literal('condition'), condition: z.enum(ASSET_CONDITIONS), note }),
  z.object({ action: z.literal('status'), status: z.enum(ASSET_STATUSES), note }),
  z.object({ action: z.literal('service'), on: date.optional(), cost: money.nullable().optional(), note }),
  z.object({ action: z.literal('repaired'), cost: money.nullable().optional(), note }),
  z.object({ action: z.literal('note'), note: z.string().trim().min(2, 'Write the note').max(1000) }),
]);
export const faultSchema = z.object({
  problem: z.string().trim().min(3, 'Say what is wrong').max(1000),
  cost: money.nullable().optional(),
  notWorking: z.boolean().optional(),
  fileIds: z.array(uuid).max(5).optional(),
});
export const exportSchema = z.object({ unitId: uuid });
export const settingsSchema = z.object({ manageBy: z.enum(['admin', 'admin_and_heads']), repairApproval: z.boolean() });
export const categoriesSchema = z.object({
  items: z
    .array(
      z.object({
        id: uuid.optional(),
        name: z.string().trim().min(2, 'Give the category a name').max(80),
        description: z.string().trim().max(200).nullable().optional(),
        remove: z.boolean().optional(),
        serviceMonths: z.number().int().min(1).max(60).nullable(),
        active: z.boolean(),
      }),
    )
    .min(1)
    .max(60),
});
