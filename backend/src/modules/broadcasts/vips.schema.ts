// Model: validation rules for data coming into vips.
import { normalizePhone, VIP_CONSENT_METHODS } from '@blp/shared';
import { z } from 'zod';
import { AppError } from '../../lib/errors';

export const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Choose a date');

export const schema = z.object({
  name: z.string().trim().min(2, 'Write the name').max(150),
  phone: z.string().trim().max(30),
  title: z.string().trim().max(150).nullable().optional(),
  department: z.string().trim().max(150).nullable().optional(),
  note: z.string().trim().max(1000).nullable().optional(),
  consentDate: isoDate.nullable().optional(),
  consentMethod: z.enum(VIP_CONSENT_METHODS).nullable().optional(),
});

export function phoneOf(raw: string) {
  const p = normalizePhone(raw);
  if (!p) throw new AppError('VALIDATION_ERROR', 'Enter a phone number like 0911 23 45 67', { phone: 'Not a phone number' });
  return p;
}

export function consentOf(b: { consentDate?: string | null; consentMethod?: string | null }) {
  if (!!b.consentDate !== !!b.consentMethod)
    throw new AppError('VALIDATION_ERROR', 'Give both the date and how they agreed', { consentMethod: 'Both are needed' });
  return b.consentDate ? { consent_at: `${b.consentDate}T09:00:00+03:00`, consent_method: b.consentMethod } : { consent_at: null, consent_method: null };
}
