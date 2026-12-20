import 'dotenv/config';
import { z } from 'zod';

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().default(4000),
  DATABASE_URL: z.string().min(1),
  JWT_ACCESS_SECRET: z.string().min(32, 'JWT_ACCESS_SECRET must be at least 32 characters'),
  ACCESS_TOKEN_MINUTES: z.coerce.number().default(15),
  REFRESH_TOKEN_DAYS: z.coerce.number().default(30),
  STORAGE_DIR: z.string().default('./storage'),
  CORS_ORIGINS: z.string().default(''),
  PUBLIC_BASE_URL: z.string().default('http://localhost:4000'),
  // 32+ characters. Encrypts SMS/Telegram keys and mailbox passwords (AES-256-GCM). Required in production. Keep it safe: lose it and saved connections must be entered again.
  SECRETS_KEY: z.preprocess((v) => (v === '' ? undefined : v), z.string().min(32, 'SECRETS_KEY must be at least 32 characters').optional()),
  WORKER: z.enum(['on', 'off']).default('on'),
  // Optional: only if 'Enhanced push security' is switched on in the Expo account.
  EXPO_ACCESS_TOKEN: z.preprocess((v) => (v === '' ? undefined : v), z.string().optional()),
  SUPER_ADMIN_EMAIL: z.string().optional(),
  SUPER_ADMIN_PASSWORD: z.string().optional(),
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  console.error('Invalid environment configuration:');
  for (const issue of parsed.error.issues) console.error(` - ${issue.path.join('.')}: ${issue.message}`);
  process.exit(1);
}

export const config = parsed.data;

// SECRETS_KEY is optional in development but must be set in production — without it all stored
// credentials (SMS, Telegram, mailbox) are encrypted with a key derived from JWT_ACCESS_SECRET,
// meaning a JWT secret leak also leaks all stored integration credentials.
if (config.NODE_ENV === 'production' && !config.SECRETS_KEY) {
  console.error('SECRETS_KEY is required in production. Generate one with: openssl rand -hex 32');
  process.exit(1);
}
export const isTest = config.NODE_ENV === 'test';
