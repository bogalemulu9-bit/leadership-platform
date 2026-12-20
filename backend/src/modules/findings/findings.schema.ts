// Model: validation rules for data coming into findings.
import { FINDING_SEVERITIES, FINDING_SOURCES } from '@blp/shared';
import { z } from 'zod';
import { uuid } from '../../lib/validate';

export const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Choose a date');

export const schema = z.object({
  orgUnitId: uuid,
  finding: z.string().trim().min(3, 'Write the finding').max(2000),
  dueDate: isoDate,
  source: z.enum(FINDING_SOURCES).default('own_visit'),
  severity: z.enum(FINDING_SEVERITIES).default('medium'),
  responsibleId: uuid.nullable().optional(),
});
