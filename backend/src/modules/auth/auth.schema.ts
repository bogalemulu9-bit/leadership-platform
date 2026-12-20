// Model: validation rules for data coming into auth.
import { PASSWORD_MIN_LENGTH, PIN_LENGTH } from '@blp/shared';
import { z } from 'zod';

export const passwordSchema = z
  .string()
  .min(PASSWORD_MIN_LENGTH, `Use at least ${PASSWORD_MIN_LENGTH} characters`)
  .regex(/[A-Za-z]/, 'Include at least one letter')
  .regex(/[0-9]/, 'Include at least one number');

export const pinSchema = z.string().regex(new RegExp(`^\\d{${PIN_LENGTH}}$`), `PIN must be ${PIN_LENGTH} digits`);
