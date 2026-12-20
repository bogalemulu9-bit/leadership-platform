// Model: validation rules for complaints and incidents.
import { CASE_CHANNELS, CASE_KINDS, CASE_SEVERITIES, CASE_STATUSES } from '@blp/shared';
import { z } from 'zod';
import { uuid } from '../../lib/validate';

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Choose a date');
export const caseSchema = z.object({
  kind: z.enum(CASE_KINDS),
  categoryId: uuid,
  title: z.string().trim().min(3, 'Say in a few words what happened').max(200),
  description: z.string().trim().max(5000).nullable().optional(),
  unitId: uuid.optional(),
  customerName: z.string().trim().max(120).nullable().optional(),
  customerPhone: z.string().trim().max(30).nullable().optional(),
  channel: z.enum(CASE_CHANNELS).optional(),
  severity: z.enum(CASE_SEVERITIES).optional(),
  occurredAt: z.string().datetime({ offset: true }).nullable().optional(),
});
export const listQuery = z.object({
  box: z.enum(['mine', 'office', 'reported']).optional(),
  kind: z.enum(CASE_KINDS).optional(),
  status: z.enum(['active', ...CASE_STATUSES]).optional(),
  unitId: uuid.optional(),
  q: z.string().max(100).optional(),
});
export const actionSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('status'), status: z.literal('in_progress') }),
  z.object({ action: z.literal('resolve'), resolution: z.string().trim().min(3, 'Say how it was resolved').max(3000) }),
  z.object({ action: z.literal('close') }),
  z.object({ action: z.literal('reopen'), note: z.string().trim().min(3, 'Say why it is opened again').max(1000) }),
  z.object({ action: z.literal('assign'), userId: uuid }),
  z.object({ action: z.literal('severity'), severity: z.enum(CASE_SEVERITIES) }),
  z.object({ action: z.literal('note'), note: z.string().trim().min(2, 'Write the note').max(2000) }),
]);
export const reportQuery = z.object({ from: date.optional(), to: date.optional(), unitId: uuid.optional() });
export const exportSchema = z.object({ unitId: uuid, from: date, to: date });
export const settingsSchema = z.object({
  complaintDays: z.number().int().min(1).max(90),
  incidentDays: z.number().int().min(1).max(90),
  escalate: z.boolean(),
  smsAcknowledge: z.boolean(),
  smsTemplate: z.string().trim().max(300).nullable(),
});
export const categoriesSchema = z.object({
  items: z
    .array(
      z.object({
        id: uuid.optional(),
        kind: z.enum(CASE_KINDS),
        name: z.string().trim().min(2, 'Give the category a name').max(80),
        description: z.string().trim().max(200).nullable().optional(),
        days: z.number().int().min(1).max(90).nullable().optional(),
        confidential: z.boolean(),
        active: z.boolean(),
        remove: z.boolean().optional(),
      }),
    )
    .min(1)
    .max(80),
});
