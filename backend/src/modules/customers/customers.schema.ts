// Model: validation rules for data coming into customers.
import { CUSTOMER_RELATIONSHIPS, looksLikeAccountNumber } from '@blp/shared';
import { z } from 'zod';
import { uuid } from '../../lib/validate';

export const noAccount = (s: string) => !looksLikeAccountNumber(s);

export const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Choose a date');

export const schema = z.object({
  orgUnitId: uuid,
  name: z.string().trim().min(2, 'Write the customer name').max(200).refine(noAccount, 'Do not enter account numbers'),
  phone: z
    .string()
    .trim()
    .regex(/^\+?[0-9 ()-]{7,20}$/, 'Enter a phone number like +251 91 123 4567')
    .nullable()
    .optional(),
  relationship: z.enum(CUSTOMER_RELATIONSHIPS).nullable().optional(),
  lastContactDate: isoDate.nullable().optional(),
  nextContactDate: isoDate.nullable().optional(),
  note: z.string().trim().max(2000).refine(noAccount, 'Do not enter account numbers').nullable().optional(),
});
