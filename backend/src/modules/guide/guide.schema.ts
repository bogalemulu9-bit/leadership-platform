// Model: validation rules for the user guide.
import { MODULE_KEYS } from '@blp/shared';
import { z } from 'zod';
import { uuid } from '../../lib/validate';

export const pageSchema = z.object({
  moduleKey: z.enum(MODULE_KEYS).nullable().optional(),
  title: z.string().trim().min(2, 'Give the page a title').max(150),
  description: z.string().trim().max(1000).nullable().optional(),
  steps: z.array(z.string().trim().max(500)).max(20).optional(),
  image: z.string().max(200).nullable().optional(),
  roleKeys: z.array(z.string().max(60)).max(30).optional(),
  active: z.boolean().optional(),
});
export const orderSchema = z.object({ ids: z.array(uuid).min(1).max(500) });
