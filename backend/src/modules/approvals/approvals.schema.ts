// Model: validation rules for approvals.
import { APPROVAL_STATUSES, APPROVER_RULES } from '@blp/shared';
import { z } from 'zod';
import { uuid } from '../../lib/validate';

const money = z.number().min(0).max(1e15);

export const requestSchema = z.object({
  typeId: uuid,
  title: z.string().trim().min(3, 'Say what you are asking for').max(200),
  details: z.string().trim().max(5000).nullable().optional(),
  amount: money.nullable().optional(),
  fileIds: z.array(uuid).max(10).optional(),
});
export const resubmitSchema = requestSchema.omit({ typeId: true }).partial();
export const decideSchema = z.object({
  decision: z.enum(['approve', 'reject', 'return']),
  comment: z.string().trim().max(2000).nullable().optional(),
});
export const listQuery = z.object({
  box: z.enum(['todo', 'mine', 'done', 'all']).optional(),
  status: z.enum(APPROVAL_STATUSES).optional(),
});
export const previewQuery = z.object({ typeId: uuid, amount: z.coerce.number().min(0).optional() });
export const reassignSchema = z.object({ approverId: uuid });
export const fileSchema = z.object({ fileId: uuid });

const step = z.object({
  rule: z.enum(APPROVER_RULES),
  roleKey: z.string().max(60).nullable().optional(),
  userId: uuid.nullable().optional(),
  minAmount: money.nullable().optional(),
});
export const typeSchema = z.object({
  name: z.string().trim().min(2, 'Give it a name').max(100),
  description: z.string().trim().max(500).nullable().optional(),
  hasAmount: z.boolean().optional(),
  steps: z.array(step).min(1, 'Add at least one approval step').max(8).optional(),
  active: z.boolean().optional(),
});
