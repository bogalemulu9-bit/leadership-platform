// Model: validation rules for data coming into contacts.
import { z } from 'zod';

export const schema = z.object({
  name: z.string().trim().min(2, 'Enter the name').max(120),
  phone: z
    .string()
    .trim()
    .min(5, 'Enter a phone number')
    .max(30)
    .regex(/^[+0-9 ()-]+$/, 'Use digits, spaces and + only'),
  title: z.string().trim().max(120).nullable().optional(),
  department: z.string().trim().max(120).nullable().optional(),
  email: z
    .string()
    .trim()
    .toLowerCase()
    .email('Enter a valid email')
    .nullable()
    .optional()
    .or(z.literal('').transform(() => null)),
  note: z.string().trim().max(2000).nullable().optional(),
});

/** A contact of my own: only the name and phone are required. */
export const personalSchema = schema.extend({
  organisation: z.string().trim().max(160).nullable().optional(),
  tags: z
    .array(z.string().trim().min(1).max(40))
    .max(20)
    .transform((t) => [...new Set(t.map((x) => x.toLowerCase()))])
    .optional(),
  followUpOn: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullable()
    .optional(),
  followUpNote: z.string().trim().max(300).nullable().optional(),
});
export type PersonalInput = z.infer<typeof personalSchema>;

export const sendSchema = z.object({ userIds: z.array(z.string().uuid()).min(1, 'Choose at least one person').max(50) });
