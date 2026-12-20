// Model: validation rules for data coming into directives.
import { z } from 'zod';
import { uuid } from '../../lib/validate';

export const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Choose a date');

export const schema = z.object({
  title: z.string().trim().min(2, 'Write what Head Office asked for').max(300),
  fromName: z.string().trim().min(2, 'Say who it came from').max(150),
  dueDate: isoDate,
  memoNumber: z.string().trim().max(60).nullable().optional(),
  assigneeId: uuid.nullable().optional(),
  note: z.string().trim().max(4000).nullable().optional(),
  fileId: uuid.nullable().optional(),
});
