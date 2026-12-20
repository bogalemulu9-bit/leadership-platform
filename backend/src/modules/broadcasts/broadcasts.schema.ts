// Model: validation rules for data coming into broadcasts.
import { BANK_ROLE_KEYS, BROADCAST_CHANNELS } from '@blp/shared';
import { z } from 'zod';
import { uuid } from '../../lib/validate';

export const targetSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('role'), roleKey: z.enum(BANK_ROLE_KEYS.filter((r) => r !== 'bank_admin') as [string, ...string[]]), unitId: uuid.optional() }),
  z.object({ type: z.literal('unit'), unitId: uuid }),
  z.object({ type: z.literal('users'), userIds: z.array(uuid).min(1, 'Choose at least one person').max(500) }),
  z.object({ type: z.literal('vip'), contactIds: z.array(uuid).max(500).optional() }),
]);

export const sendSchema = z.object({
  message: z.string().trim().min(2, 'Write the message').max(1000),
  target: targetSchema,
  channels: z.array(z.enum(BROADCAST_CHANNELS)).min(1, 'Choose at least one channel'),
  telegramChannelIds: z.array(uuid).max(50).default([]),
  stepUpToken: z.string().optional(),
});
