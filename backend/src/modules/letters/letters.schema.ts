// Model: validation rules for data coming into letters.
import { LETTER_LANGUAGES } from '@blp/shared';
import { z } from 'zod';
import { patchSchema, uuid } from '../../lib/validate';
import { IMAGE_KINDS } from './letters.service';

export const opt = (max: number) => z.string().trim().max(max).nullable().optional();

export const letterFields = {
  signerId: uuid.optional(),
  language: z.enum(LETTER_LANGUAGES).default('en'),
  recipientName: z.string().trim().min(2, 'Write who the letter is to').max(200),
  subject: z.string().trim().min(2, 'Write the subject').max(300),
  body: z.string().trim().min(5, 'Write the letter').max(20000),
  recipientTitle: opt(200),
  recipientOrg: opt(200),
  recipientAddress: opt(400),
  cc: opt(1000),
  theirRef: opt(80),
  enclosures: opt(600),
};

export const kindSchema = z.enum(IMAGE_KINDS);

export const createSchema = z.object(letterFields);

export const updateSchema = patchSchema(z.object(letterFields));
