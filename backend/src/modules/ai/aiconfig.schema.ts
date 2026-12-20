// Model: validation rules for the AI services and rules of an organisation.
import { AI_DATA_AREAS, AI_DATA_LEVELS, AI_FEATURE_KEYS } from '@blp/shared';
import { z } from 'zod';
import { uuid } from '../../lib/validate';

const providerEnum = z.enum(['test', 'openai', 'gemini', 'anthropic', 'compatible']);
export const serviceSchema = z.object({
  name: z.string().trim().min(2, 'Give it a name').max(60),
  provider: providerEnum,
  baseUrl: z.string().trim().max(300).nullable().optional(),
  apiKey: z.string().trim().max(500).optional(),
  model: z.string().trim().max(120).nullable().optional(),
  isLocal: z.boolean().optional(),
  priority: z.number().int().min(1).max(20).optional(),
  enabled: z.boolean().optional(),
});
export const policySchema = z.object({
  enabled: z.boolean().optional(),
  features: z.partialRecord(z.enum(AI_FEATURE_KEYS), z.boolean()).optional(),
  dailyLimit: z.number().int().min(1).max(1000).optional(),
  data: z.partialRecord(z.enum(AI_DATA_AREAS), z.enum(AI_DATA_LEVELS)).optional(),
});
export const modelsSchema = z.object({
  id: uuid.optional(),
  provider: providerEnum.optional(),
  baseUrl: z.string().trim().max(300).nullable().optional(),
  apiKey: z.string().trim().max(500).optional(),
});
