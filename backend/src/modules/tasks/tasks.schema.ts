// Model: validation rules for data coming into tasks.
import { z } from 'zod';
import { uuid } from '../../lib/validate';

export const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Choose a date');

export const listQuery = z.object({
  view: z.enum(['mine', 'assigned', 'received', 'all']).default('all'),
  status: z.enum(['open', 'done', 'all']).default('open'),
  sourceType: z.string().max(20).optional(),
  sourceId: uuid.optional(),
  dueOn: isoDate.optional(),
  limit: z.coerce.number().int().min(1).max(200).default(100),
});

export const createSchema = z.object({
  title: z.string().trim().min(2, 'Write the task').max(300),
  dueDate: isoDate,
  assigneeId: uuid.nullable().optional(),
  note: z.string().trim().max(4000).nullable().optional(),
  priority: z.enum(['low', 'normal', 'high']).optional(),
});
