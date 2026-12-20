import crypto from 'node:crypto';
import { config } from '../config';
import { AppError } from './errors';

// AES-256-GCM for connection secrets (SMS API keys, Telegram bot token, mailbox passwords).
// SECRETS_KEY must be independent of JWT_ACCESS_SECRET so a JWT leak does not expose stored credentials.
// In production config.ts enforces that SECRETS_KEY is set; in development it falls back gracefully.
const rawKey = config.SECRETS_KEY ?? config.JWT_ACCESS_SECRET;
// HKDF-SHA256 derives exactly 32 bytes for AES-256 from the key material.
const key = Buffer.from(crypto.hkdfSync('sha256', rawKey, Buffer.alloc(0), 'blp-secrets-v1', 32));

/** Layout: 12-byte IV | 16-byte tag | ciphertext. */
export function encryptJson(value: unknown): Buffer {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key, iv);
  const body = Buffer.concat([c.update(JSON.stringify(value), 'utf8'), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), body]);
}

/** Thrown when a saved secret cannot be read: it was saved with another SECRETS_KEY. */
export class SecretUnreadable extends AppError {
  constructor() {
    super('VALIDATION_ERROR', 'A saved connection cannot be read because the server key (SECRETS_KEY) changed. Enter the connection again.');
  }
}

export function decryptJson<T = any>(buf: Buffer): T {
  try {
    const d = crypto.createDecipheriv('aes-256-gcm', key, buf.subarray(0, 12));
    d.setAuthTag(buf.subarray(12, 28));
    return JSON.parse(Buffer.concat([d.update(buf.subarray(28)), d.final()]).toString('utf8'));
  } catch {
    throw new SecretUnreadable();
  }
}

/** "sk_live_abcdef123" -> "••••f123" for showing that a secret is set without showing it. */
export const mask = (s: string | null | undefined) => (s ? `••••${s.slice(-4)}` : null);
