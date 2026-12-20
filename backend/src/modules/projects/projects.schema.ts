// Model: validation rules for projects.
import { PROJECT_STATUSES } from '@blp/shared';
import { z } from 'zod';
import { uuid } from '../../lib/validate';

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Choose a date');
const money = z.number().min(0).max(1e15);

export const projectSchema = z.object({
  name: z.string().trim().min(3, 'Give the project a name').max(150),
  goal: z.string().trim().max(2000).nullable().optional(),
  ownerId: uuid.optional(),
  status: z.enum(PROJECT_STATUSES).optional(),
  priority: z.enum(['low', 'normal', 'high']).optional(),
  startDate: date.nullable().optional(),
  endDate: date.nullable().optional(),
  budget: money.nullable().optional(),
  spent: money.optional(),
  memberIds: z.array(uuid).max(100).optional(),
  milestones: z
    .array(z.object({ title: z.string().trim().min(2).max(200), dueDate: date.nullable().optional() }))
    .max(50)
    .optional(),
});
export const membersSchema = z.object({ members: z.array(z.object({ userId: uuid, role: z.enum(['member', 'viewer']).default('member') })).max(100) });
export const milestoneSchema = z.object({ title: z.string().trim().min(2, 'Name the milestone').max(200), dueDate: date.nullable().optional() });
export const milestonePatch = z.object({
  title: z.string().trim().min(2).max(200).optional(),
  dueDate: date.nullable().optional(),
  done: z.boolean().optional(),
});
export const updateSchema = z.object({
  body: z.string().trim().min(2, 'Write what happened').max(3000),
  progress: z.number().int().min(0).max(100).nullable().optional(),
  spentAdd: money.nullable().optional(),
});
export const taskSchema = z.object({
  title: z.string().trim().min(2).max(300),
  dueDate: date,
  assigneeId: uuid.nullable().optional(),
  priority: z.enum(['low', 'normal', 'high']).optional(),
});
export const listQuery = z.object({ scope: z.enum(['mine', 'all']).optional(), status: z.string().max(20).optional() });
