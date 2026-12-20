import { z } from 'zod';
import { AppError } from './errors';

/** Parse input with a zod schema; on failure throw VALIDATION_ERROR with one plain message per field. */
export function parse<T extends z.ZodTypeAny>(schema: T, input: unknown): z.infer<T> {
  const result = schema.safeParse(input);
  if (result.success) return result.data;
  const fields: Record<string, string> = {};
  for (const issue of result.error.issues) {
    const key = issue.path.join('.') || '_';
    if (!fields[key]) fields[key] = issue.message;
  }
  const first = Object.entries(fields)[0];
  throw new AppError('VALIDATION_ERROR', first ? `${first[0]}: ${first[1]}` : 'Invalid input', fields);
}

export const uuid = z.string().uuid('Must be a valid id');
export const email = z.string().trim().toLowerCase().email('Enter a valid email address');
export const hexColor = z.string().regex(/^#[0-9A-Fa-f]{6}$/, 'Use a color like #0B2F5B');

/**
 * For PATCH bodies: every field optional and NO defaults. (zod's .partial() keeps .default(),
 * so a partial edit would silently reset fields such as priority or "higher is better".)
 */
export function patchSchema<T extends z.ZodObject<any>>(schema: T): ReturnType<T['partial']> {
  const shape: Record<string, z.ZodTypeAny> = {};
  for (const [k, v] of Object.entries(schema.shape)) {
    let t: any = v;
    while (t instanceof z.ZodDefault || t instanceof z.ZodOptional) t = t.unwrap();
    shape[k] = t.optional();
  }
  return z.object(shape) as any;
}
