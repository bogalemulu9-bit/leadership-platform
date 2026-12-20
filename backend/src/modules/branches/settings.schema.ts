// Model: validation rules for data coming into settings.
import { z } from 'zod';

export const kpiSchema = z.object({
  label: z.string().trim().min(2, 'Write the KPI name').max(60),
  unit: z.enum(['ETB', '%', 'count']).default('count'),
  higherIsBetter: z.boolean().default(true),
});
