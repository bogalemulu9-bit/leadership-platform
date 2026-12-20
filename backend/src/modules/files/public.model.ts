// Model: data access for public: queries, columns, types and data rules. Controllers call these; the request is passed only for the audit trail.
import { withCtx, type Ctx } from '../../db/knex';

/** Database work for GET /public/banks/:id/logo. */
export const getBanksLogo = (ctx: Ctx, id: string) =>
  withCtx(ctx, (trx) => trx('banks as b').join('files as f', 'f.id', 'b.logo_file_id').where('b.id', id).first('f.storage_key', 'f.mime_type'));
