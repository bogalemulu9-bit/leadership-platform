// Model: validation rules for data coming into reports.
import { REPORT_REPEATS } from '@blp/shared';
import { z } from 'zod';

export const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Choose a date');

export const schema = z
  .object({
    name: z.string().trim().min(2, 'Name the report').max(200),
    repeat: z.enum(REPORT_REPEATS),
    day: z.number().int().min(1).max(31).nullable().optional(),
    startDate: isoDate.optional(),
    recipient: z.string().trim().max(200).nullable().optional(),
  })
  .superRefine((v, ctx) => {
    if (v.repeat === 'weekly' && (!v.day || v.day > 7)) ctx.addIssue({ code: 'custom', path: ['day'], message: 'Choose a weekday' });
    if ((v.repeat === 'monthly' || v.repeat === 'quarterly') && !v.day) ctx.addIssue({ code: 'custom', path: ['day'], message: 'Choose a day of the month' });
    if (v.repeat === 'once' && !v.startDate) ctx.addIssue({ code: 'custom', path: ['startDate'], message: 'Choose the due date' });
  });
