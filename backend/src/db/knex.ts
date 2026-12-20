import type { RoleKey } from '@blp/shared';
import knexLib, { Knex } from 'knex';
import { config } from '../config';
import { camelRow } from '../lib/case';

// pg returns `date` columns as JS Date by default; keep them as 'YYYY-MM-DD' strings instead.
import pg from 'pg';
pg.types.setTypeParser(1082, (v: string) => v);
// numeric -> number (amounts fit safely in double for display; exact math happens in SQL)
pg.types.setTypeParser(1700, (v: string) => (v === null ? null : Number(v)));
pg.types.setTypeParser(20, (v: string) => Number(v)); // bigint counts

export const db: Knex = knexLib({
  client: 'pg',
  connection: config.DATABASE_URL,
  pool: { min: 2, max: 25, acquireTimeoutMillis: 10_000, createTimeoutMillis: 5_000 },
  postProcessResponse: (result) => {
    if (Array.isArray(result)) return result.map((r) => camelRow(r));
    if (result && typeof result === 'object' && Array.isArray((result as any).rows)) {
      return { ...result, rows: (result as any).rows.map((r: any) => camelRow(r)) };
    }
    return camelRow(result);
  },
});

export type Trx = Knex.Transaction;

export interface Ctx {
  userId: string | null;
  bankId: string | null;
  role: RoleKey | 'system';
  unitId: string | null;
  /** Platform context may read across banks: only super admin routes and the auth system use it. */
  platform: boolean;
}

export const systemCtx: Ctx = { userId: null, bankId: null, role: 'system', unitId: null, platform: true };

/** Run work in one transaction with the tenant settings that row-level security checks. */
export function withCtx<T>(ctx: Ctx, fn: (trx: Trx) => Promise<T>): Promise<T> {
  return db.transaction(async (trx) => {
    await trx.raw("select set_config('app.bank_id', ?, true), set_config('app.is_platform', ?, true), set_config('app.user_id', ?, true)", [
      ctx.bankId ?? '',
      ctx.platform ? 'on' : 'off',
      ctx.userId ?? '',
    ]);
    return fn(trx);
  });
}
