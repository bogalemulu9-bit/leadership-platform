import argon2 from 'argon2';
import crypto from 'node:crypto';

export const hashSecret = (plain: string) => argon2.hash(plain, { type: argon2.argon2id });
export const verifySecret = async (hash: string | null | undefined, plain: string) => {
  if (!hash) return false;
  try {
    return await argon2.verify(hash, plain);
  } catch {
    return false;
  }
};

export const randomToken = (bytes = 48) => crypto.randomBytes(bytes).toString('base64url');
export const sha256 = (value: string | Buffer) => crypto.createHash('sha256').update(value).digest('hex');

/** Readable temporary password: 12 chars, no look-alike characters. */
export function tempPassword(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
  const bytes = crypto.randomBytes(12);
  let out = '';
  for (const b of bytes) out += chars[b % chars.length];
  return out;
}

/** ltree label for a uuid: letters and digits only. */
export const ltreeLabel = (uuid: string) => 'u' + uuid.replace(/-/g, '');
