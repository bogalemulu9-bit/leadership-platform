// Model: validation rules for performance management.
import { KPI_AGGREGATES, KPI_SOURCES, KPI_UNITS, PMS_PERIODS } from '@blp/shared';
import { z } from 'zod';
import { uuid } from '../../lib/validate';

const text = (max: number) => z.string().trim().max(max).nullable().optional();
const month = z.string().regex(/^\d{4}-\d{2}$/, 'Choose a month');
const behaviours = z.record(z.string(), z.number().int().min(1).max(5)).nullable().optional();

export const settingsSchema = z.object({
  period: z.enum(PMS_PERIODS).optional(),
  fiscalStartMonth: z.number().int().min(1).max(12).optional(),
  resultsWeight: z.number().int().min(0).max(100).optional(),
  entry: z.enum(['self_then_manager', 'manager_only']).optional(),
  secondReview: z.boolean().optional(),
  bands: z
    .array(z.object({ min: z.number().min(0).max(120), label: z.string().trim().min(2).max(40) }))
    .min(2)
    .max(8)
    .refine((b) => b.some((x) => x.min === 0), 'One rating must start at 0')
    .optional(),
  behaviours: z.array(z.string().trim().min(2).max(60)).max(12).optional(),
});

export const kpiSchema = z.object({
  label: z.string().trim().min(2, 'Give the KPI a name').max(80),
  unit: z.enum(KPI_UNITS).optional(),
  higherIsBetter: z.boolean().optional(),
  source: z.enum(KPI_SOURCES).optional(),
  aggregate: z.enum(KPI_AGGREGATES).optional(),
  description: text(300),
  active: z.boolean().optional(),
});

export const positionKpisSchema = z.object({
  roleKey: z.string().max(40).nullable().optional(),
  positionId: uuid.nullable().optional(),
  items: z.array(z.object({ kpiId: uuid, weight: z.number().gt(0).max(100) })).max(15),
});

export const targetsSchema = z.object({
  userId: uuid,
  period: z.string().max(20),
  items: z.array(z.object({ kpiId: uuid, target: z.number().min(0).max(1e15).nullable() })).max(20),
});
export const resultSchema = z.object({ userId: uuid, kpiId: uuid, month, value: z.number().min(-1e15).max(1e15), note: text(300) });
export const confirmSchema = z.object({
  userId: uuid,
  items: z
    .array(z.object({ kpiId: uuid, month }))
    .min(1)
    .max(100),
  accept: z.boolean(),
  note: text(300),
});
export const selfSchema = z.object({ period: z.string().max(20), comment: text(2000), behaviours });
export const rateSchema = z.object({ userId: uuid, period: z.string().max(20), comment: text(2000), behaviours });
export const ackSchema = z.object({ period: z.string().max(20), comment: text(1000) });
export const reviewSchema = z.object({ userId: uuid, period: z.string().max(20), comment: text(1000) });
export const periodQuery = z.object({ period: z.string().max(20).optional() });
