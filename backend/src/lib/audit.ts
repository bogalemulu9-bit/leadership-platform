import type { Request } from 'express';
import type { Ctx, Trx } from '../db/knex';

const SECRET_KEYS = new Set(['password_hash', 'passwordHash', 'pin_hash', 'pinHash', 'token_hash', 'tokenHash']);
const clean = (v: any) => {
  if (!v || typeof v !== 'object') return v ?? null;
  const out: any = {};
  for (const [k, val] of Object.entries(v)) if (!SECRET_KEYS.has(k)) out[k] = val;
  return out;
};

export async function audit(
  trx: Trx,
  ctx: Ctx,
  action: string,
  entity: string,
  entityId: string | null,
  opts: { before?: any; after?: any; req?: Request; bankId?: string | null } = {},
) {
  await trx('audit_log').insert({
    bank_id: opts.bankId !== undefined ? opts.bankId : ctx.bankId,
    user_id: ctx.userId,
    action,
    entity,
    entity_id: entityId,
    before: opts.before ? JSON.stringify(clean(opts.before)) : null,
    after: opts.after ? JSON.stringify(clean(opts.after)) : null,
    ip: opts.req?.ip ?? null,
    user_agent: opts.req?.get('user-agent') ?? null,
  });
}
