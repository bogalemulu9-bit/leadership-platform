// Model: validation rules for budget and expenses.
import { z } from 'zod';
import { uuid } from '../../lib/validate';

const money = z.number().min(0).max(1e15);
const year = z.string().regex(/^FY\d{4}$/, 'Choose a year');

export const overviewQuery = z.object({ year: year.optional(), unitId: uuid.optional() });
export const linesSchema = z.object({
  unitId: uuid,
  year,
  items: z
    .array(z.object({ categoryId: uuid, amount: money }))
    .min(1)
    .max(100),
});
export const expenseSchema = z.object({
  amount: z.number().positive('Enter the amount').max(1e15),
  categoryId: uuid,
  description: z.string().trim().min(3, 'Say what it was for').max(300),
  spentOn: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  vendor: z.string().trim().max(150).nullable().optional(),
  unitId: uuid.optional(),
  fileIds: z.array(uuid).max(5).optional(),
});
export const expenseQuery = z.object({
  box: z.enum(['mine', 'office']).optional(),
  unitId: uuid.optional(),
  categoryId: uuid.optional(),
  year: year.optional(),
});
export const exportSchema = z.object({ year, unitId: uuid.optional() });
export const settingsSchema = z.object({
  approvalRequired: z.boolean(),
  setBy: z.enum(['admin', 'admin_and_heads']),
  fiscalStartMonth: z.number().int().min(1).max(12),
  warnAt: z.number().int().min(50).max(100),
});
export const categoriesSchema = z.object({
  items: z
    .array(
      z.object({
        id: uuid.optional(),
        name: z.string().trim().min(2, 'Give the category a name').max(80),
        description: z.string().trim().max(200).nullable().optional(),
        active: z.boolean(),
        remove: z.boolean().optional(),
      }),
    )
    .min(1)
    .max(60),
});
