// Model: validation rules for employees, leave and attendance.
import { ATTENDANCE_METHODS, ATTENDANCE_STATUSES, LEAVE_APPROVALS, PROFILE_VISIBILITY } from '@blp/shared';
import { z } from 'zod';
import { uuid } from '../../lib/validate';

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Choose a date');
const time = z.string().regex(/^\d{2}:\d{2}$/, 'Use hours:minutes, for example 08:30');
const text = (max: number) => z.string().trim().max(max).nullable().optional();

export const settingsSchema = z.object({
  attendanceMethods: z.array(z.enum(ATTENDANCE_METHODS)).max(4).optional(),
  workDays: z.array(z.number().int().min(1).max(7)).min(1, 'Choose at least one working day').max(7).optional(),
  workStart: time.optional(),
  workEnd: time.optional(),
  lateAfterMinutes: z.number().int().min(0).max(240).optional(),
  officeRadiusM: z.number().int().min(50).max(5000).optional(),
  leaveApproval: z.enum(LEAVE_APPROVALS).optional(),
  hrUserId: uuid.nullable().optional(),
  profileVisibility: z.enum(PROFILE_VISIBILITY).optional(),
  holidays: z.array(isoDate).max(60).optional(),
  leaveTypes: z
    .array(
      z.object({
        id: uuid.optional(),
        name: z.string().trim().min(2).max(60),
        description: z.string().trim().max(200).nullable().optional(),
        remove: z.boolean().optional(),
        daysPerYear: z.number().min(0).max(366).nullable(),
        extraEvery2Years: z.number().min(0).max(10).optional(),
        paid: z.boolean().optional(),
        needsDocument: z.boolean().optional(),
        active: z.boolean().optional(),
      }),
    )
    .max(30)
    .optional(),
});

export const profileSchema = z.object({
  employeeNo: text(40),
  managerId: uuid.nullable().optional(),
  startDate: isoDate.nullable().optional(),
  workPhone: text(30),
  emergencyName: text(120),
  emergencyPhone: text(30),
  note: text(1000),
});

export const leaveSchema = z.object({ typeId: uuid, startDate: isoDate, endDate: isoDate, reason: text(500) });
export const decideSchema = z.object({ approve: z.boolean(), note: text(300) });
export const adjustSchema = z.object({
  userId: uuid,
  typeId: uuid,
  year: z.number().int().min(2000).max(2100),
  days: z.number().min(-366).max(366),
  note: text(200),
});

export const checkInSchema = z.object({
  latitude: z.number().min(-90).max(90).optional(),
  longitude: z.number().min(-180).max(180).optional(),
  accuracy: z.number().min(0).max(100000).optional(),
  field: z.boolean().optional(),
});
export const markSchema = z.object({ userId: uuid, date: isoDate, status: z.enum(ATTENDANCE_STATUSES), note: text(300) });
export const importSchema = z.object({ csv: z.string().min(5, 'Paste or choose the file').max(2_000_000) });
export const locationSchema = z.object({ latitude: z.number().min(-90).max(90).nullable(), longitude: z.number().min(-180).max(180).nullable() });
export const monthQuery = z.object({ month: z.string().regex(/^\d{4}-\d{2}$/) });
export const dayQuery = z.object({ date: isoDate.optional() });
