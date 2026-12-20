// Model: validation rules for the knowledge base.
import { KB_KINDS } from '@blp/shared';
import { z } from 'zod';
import { uuid } from '../../lib/validate';

export const articleSchema = z.object({
  topicId: uuid,
  title: z.string().trim().min(5, 'Write the question or title').max(200),
  body: z.string().trim().min(10, 'Write the answer').max(20000),
  kind: z.enum(KB_KINDS).optional(),
  tags: z.array(z.string().max(40)).max(10).optional(),
  send: z.boolean().optional(),
});
export const updateSchema = articleSchema.omit({ send: true }).partial();
export const listQuery = z.object({
  box: z.enum(['library', 'mine', 'review']).optional(),
  topicId: uuid.optional(),
  kind: z.enum(KB_KINDS).optional(),
  q: z.string().max(100).optional(),
  sort: z.enum(['new', 'helpful']).optional(),
});
export const reviewSchema = z.object({ decision: z.enum(['publish', 'return']), comment: z.string().trim().max(1000).nullable().optional() });
export const feedbackSchema = z.object({ helpful: z.boolean() });
export const statusSchema = z.object({ status: z.enum(['archived', 'published']) });
export const settingsSchema = z.object({ writeBy: z.enum(['everyone', 'heads', 'admin']), reviewRequired: z.boolean() });
export const topicsSchema = z.object({
  items: z
    .array(
      z.object({
        id: uuid.optional(),
        name: z.string().trim().min(2, 'Give the topic a name').max(80),
        description: z.string().trim().max(200).nullable().optional(),
        active: z.boolean(),
        remove: z.boolean().optional(),
      }),
    )
    .min(1)
    .max(80),
});
