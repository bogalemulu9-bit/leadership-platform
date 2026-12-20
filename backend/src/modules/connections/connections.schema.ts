// Model: validation rules for data coming into connections.
import { z } from 'zod';

export const smsSchema = z.discriminatedUnion('provider', [
  z.object({ provider: z.literal('test') }),
  z.object({
    provider: z.literal('africastalking'),
    username: z.string().trim().min(1, 'Enter the username').max(100),
    apiKey: z.string().trim().max(200).optional(),
    senderId: z.string().trim().max(11).nullable().optional(),
  }),
  z.object({
    provider: z.literal('http'),
    url: z.string().trim().url('Enter the gateway address (https://…)').max(500),
    method: z.enum(['POST', 'GET']).default('POST'),
    contentType: z.enum(['json', 'form']).default('json'),
    bodyTemplate: z.string().max(2000).default('{"to":"{to}","message":"{text}"}'),
    headerName: z.string().trim().max(60).nullable().optional(),
    headerValue: z.string().trim().max(500).optional(),
    senderId: z.string().trim().max(11).nullable().optional(),
  }),
]);
