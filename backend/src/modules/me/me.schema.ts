// Model: validation rules for data coming into me.
import { z } from 'zod';
import { uuid } from '../../lib/validate';

export const settingsSchema = z.object({
  theme: z.enum(['light', 'dark', 'system']).optional(),
  fontSize: z.enum(['small', 'medium', 'large']).optional(),
  layout: z.enum(['tabs', 'sidebar']).optional(),
  homeOrder: z.array(z.string()).max(30).optional(),
  notificationPrefs: z.record(z.string(), z.boolean()).optional(),
  photoFileId: uuid.nullable().optional(),
  emailSignature: z.string().max(2000).nullable().optional(),
  language: z.enum(['en', 'am']).optional(),
  calendar: z.enum(['gregorian', 'ethiopian', 'both']).optional(),
});
