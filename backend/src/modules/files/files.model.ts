// Model: data access for files: queries, columns, types and data rules. Controllers call these; the request is passed only for the audit trail.
import { withCtx, type Ctx } from '../../db/knex';
import { sha256 } from '../../lib/crypto';
import type { AuthUser } from '../../middleware/auth';

export const MAX_BYTES = 20 * 1024 * 1024;

export const ALLOWED =
  /^(image\/(png|jpeg|webp|gif)|application\/pdf|application\/vnd\.openxmlformats-officedocument\..+|application\/msword|application\/vnd\.ms-excel|text\/csv)$/;

/** Database work for POST /files. */
export const create = (
  ctx: Ctx,
  user: AuthUser,
  id: `${string}-${string}-${string}-${string}-${string}`,
  bankId: string | null,
  q: { bankId?: string | undefined; private?: 'true' | 'false' | undefined },
  key: string,
  file: Express.Multer.File,
) =>
  withCtx(ctx, async (trx) => {
    const [r] = await trx('files')
      .insert({
        id,
        bank_id: bankId,
        owner_id: user.id,
        is_private: q.private === 'true',
        storage_key: key,
        file_name: file.originalname.slice(0, 200),
        mime_type: file.mimetype,
        size_bytes: file.size,
        sha256: sha256(file.buffer),
      })
      .returning(['id', 'file_name', 'mime_type', 'size_bytes', 'created_at']);
    return r;
  });

/** Database work for GET /files/:id. */
export const get = (ctx: Ctx, id: string) => withCtx(ctx, (trx) => trx('files').where('id', id).first());
