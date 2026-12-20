// Model: validation rules for data coming into appointments.
import { z } from 'zod';
import { AppError } from '../../lib/errors';

export const schema = z.object({
  title: z.string().trim().min(2, 'Write a title').max(200),
  startsAt: z.coerce.date({ message: 'Choose a date and time' }),
  type: z.enum(['work', 'personal']).default('work'),
  endsAt: z.coerce.date().nullable().optional(),
  place: z.string().trim().max(200).nullable().optional(),
  people: z.string().trim().max(500).nullable().optional(),
  agenda: z.array(z.string().trim().min(1).max(300)).max(30).optional(),
  reminderMinutes: z.number().int().min(0).max(10080).nullable().optional(),
});

export function checkEnd(startsAt?: Date, endsAt?: Date | null) {
  if (startsAt && endsAt && endsAt < startsAt) throw new AppError('VALIDATION_ERROR', 'The end must be after the start', { endsAt: 'Before the start' });
}
