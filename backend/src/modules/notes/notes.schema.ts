// Model: validation rules for data coming into notes.
import { NOTE_TYPES } from '@blp/shared';
import { z } from 'zod';
import { uuid } from '../../lib/validate';

export const tags = z
  .array(z.string().trim().min(1).max(40))
  .max(20)
  .transform((t) => [...new Set(t.map((x) => x.toLowerCase()))]);

export const schema = z.object({
  body: z.string().trim().min(1, 'Write something').max(20000),
  title: z.string().trim().max(200).nullable().optional(),
  type: z.enum(NOTE_TYPES).optional(),
  tags: tags.optional(),
  pinned: z.boolean().optional(),
  appointmentId: uuid.nullable().optional(),
  /** Whose words these are: "CEO", "Management meeting". */
  source: z.string().trim().max(120).nullable().optional(),
  attendees: z.string().trim().max(1000).nullable().optional(),
  agenda: z.array(z.string().trim().min(1).max(300)).max(40).optional(),
  decisions: z.array(z.string().trim().min(1).max(500)).max(60).optional(),
});

export const sharesSchema = z.object({
  people: z.array(z.object({ userId: uuid, canEdit: z.boolean().default(false) })).max(100),
});
