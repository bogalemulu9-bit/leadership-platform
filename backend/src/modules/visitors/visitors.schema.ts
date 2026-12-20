// Model: validation rules for data coming into visitors.
import { GATE_DEVICES, SMS_LANGUAGES, normalizePhone } from '@blp/shared';
import { z } from 'zod';
import { uuid } from '../../lib/validate';

export const phone = z
  .string()
  .trim()
  .min(5, 'Enter a phone number')
  .max(30)
  .regex(/^[+0-9 ()-]+$/, 'Use digits, spaces and + only')
  .transform((p, c) => {
    const n = normalizePhone(p);
    if (!n) {
      c.addIssue({ code: 'custom', message: 'Enter a phone number like 0911 223344' });
      return z.NEVER;
    }
    return n;
  });

const text = (max: number) => z.string().trim().max(max).nullable().optional();

/** The gate registers a visitor. Only name, phone and the person to see are required. */
export const registerSchema = z.object({
  name: z.string().trim().min(2, 'Enter the visitor’s name').max(120),
  phone,
  hostId: uuid,
  caseTypeId: uuid.nullable().optional(),
  purpose: text(500),
  partySize: z.number().int().min(1).max(50).optional(),
  /** The gate officer told the visitor what is recorded and why. */
  told: z.literal(true, { error: 'Tell the visitor what is recorded, then tick the box' }),
});

/** An appointment booked for a visitor. */
export const bookSchema = z
  .object({
    hostId: uuid,
    visitorName: z.string().trim().min(2, 'Enter the visitor’s name').max(120),
    visitorPhone: phone,
    subject: z.string().trim().min(2, 'Enter the subject').max(200),
    startsAt: z.coerce.date({ error: 'Choose the date and time' }),
    endsAt: z.coerce.date().nullable().optional(),
    caseTypeId: uuid.nullable().optional(),
    place: text(200),
    sendSms: z.boolean().optional(),
  })
  .refine((b) => !b.endsAt || b.endsAt > b.startsAt, { message: 'The end must be after the start', path: ['endsAt'] });

export const doneSchema = z.object({ note: text(4000) });
export const declineSchema = z.object({ reason: z.string().trim().min(2, 'Give a short reason').max(300) });
export const redirectSchema = z.object({ hostId: uuid, reason: text(300) });
export const rescheduleSchema = z.object({
  startsAt: z.coerce.date({ error: 'Choose the date and time' }),
  subject: z.string().trim().max(200).optional(),
});
export const noteSchema = z.object({ note: text(4000) });

export const dayQuery = z.object({
  date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
});
export const rangeQuery = z.object({ from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) });
export const historyQuery = z.object({ phone });

export const settingsSchema = z.object({
  gateDevice: z.enum(GATE_DEVICES).optional(),
  receptionCanBook: z.boolean().optional(),
  smsAppointment: z.boolean().optional(),
  smsQueue: z.boolean().optional(),
  smsCallIn: z.boolean().optional(),
  smsLanguage: z.enum(SMS_LANGUAGES).optional(),
  smsTemplateEn: z.string().trim().max(480).nullable().optional(),
  smsTemplateAm: z.string().trim().max(480).nullable().optional(),
  retentionDays: z.number().int().min(30, 'At least 30 days').max(365, 'At most 365 days').optional(),
  caseTypes: z
    .array(
      z.object({
        id: uuid.optional(),
        name: z.string().trim().min(2).max(60),
        description: z.string().trim().max(200).nullable().optional(),
        active: z.boolean().optional(),
        remove: z.boolean().optional(),
      }),
    )
    .max(30)
    .optional(),
});
export type SettingsInput = z.infer<typeof settingsSchema>;
