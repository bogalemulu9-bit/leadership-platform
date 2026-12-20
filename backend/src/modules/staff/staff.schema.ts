// Model: validation rules for data coming into staff.
import { STAFF_ACTIONS, STAFF_STATUSES, STAFF_TYPES } from '@blp/shared';
import { z } from 'zod';
import { uuid } from '../../lib/validate';

export const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Choose a date');

export const schema = z.object({
  employeeUserId: uuid.nullable().optional(),
  employeeName: z.string().trim().min(2, 'Choose or write the employee').max(150).optional(),
  type: z.enum(STAFF_TYPES),
  whatHappened: z.string().trim().min(3, 'Write what happened').max(4000),
  eventDate: isoDate.optional(),
  actionTaken: z.enum(STAFF_ACTIONS).nullable().optional(),
  followUpDate: isoDate.nullable().optional(),
  evidenceFileId: uuid.nullable().optional(),
  status: z.enum(STAFF_STATUSES).optional(),
});
