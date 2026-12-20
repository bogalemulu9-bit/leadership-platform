// Model: data access for auth: queries, columns, types and data rules. Controllers call these; the request is passed only for the audit trail.
import type { Request } from 'express';
import { config } from '../../config';
import { systemCtx, withCtx, type Ctx, type Trx } from '../../db/knex';
import { audit } from '../../lib/audit';
import { hashSecret, randomToken, sha256, verifySecret } from '../../lib/crypto';
import { AppError } from '../../lib/errors';
import { signAccess } from '../../lib/tokens';
import type { AuthUser } from '../../middleware/auth';

export const MAX_FAILED_LOGINS = 5;

export const LOCK_MINUTES = 15;

export const MAX_FAILED_PINS = 5;

async function recordPinFailure(trx: Trx, user: { id: string; failedPins: number }) {
  const failed = user.failedPins + 1;
  await trx('users')
    .where('id', user.id)
    .update(failed >= MAX_FAILED_PINS ? { failed_pins: 0, pin_hash: null } : { failed_pins: failed });
  return failed >= MAX_FAILED_PINS ? ('pinoff' as const) : ('wrong' as const);
}

export async function issueTokens(trx: Trx, user: any, deviceInfo?: string) {
  const refreshToken = randomToken();
  await trx('refresh_tokens').insert({
    user_id: user.id,
    bank_id: user.bankId ?? null,
    token_hash: sha256(refreshToken),
    device_info: deviceInfo?.slice(0, 200) ?? null,
    expires_at: new Date(Date.now() + config.REFRESH_TOKEN_DAYS * 86_400_000),
  });
  const accessToken = signAccess({ sub: user.id, bankId: user.bankId, role: user.roleKey, unitId: user.orgUnitId });
  return { accessToken, refreshToken, mustChangePassword: user.mustChangePassword, hasPin: !!user.pinHash };
}

/** Database work for POST /auth/refresh. */
export const refresh = (ctx: Ctx, body: { refreshToken: string }) =>
  withCtx(ctx, async (trx) => {
    const row = await trx('refresh_tokens').where('token_hash', sha256(body.refreshToken)).first();
    if (!row) return { error: 'invalid' } as const;
    if (row.revokedAt) {
      await trx('refresh_tokens').where('user_id', row.userId).whereNull('revoked_at').update({ revoked_at: trx.fn.now() });
      return { error: 'invalid' } as const;
    }
    if (new Date(row.expiresAt) < new Date()) return { error: 'invalid' } as const;
    const user = await trx('users as u').leftJoin('banks as b', 'b.id', 'u.bank_id').where('u.id', row.userId).first('u.*', 'b.status as bank_status');
    if (!user || user.status !== 'active' || (user.bankStatus && user.bankStatus !== 'active')) return { error: 'invalid' } as const;
    await trx('refresh_tokens').where('id', row.id).update({ revoked_at: trx.fn.now() });
    return issueTokens(trx, user, row.deviceInfo);
  });

/** Database work for POST /auth/pin-login. */
export const pinLogin = (ctx: Ctx, body: { refreshToken: string; pin: string }) =>
  withCtx(ctx, async (trx) => {
    const row = await trx('refresh_tokens').where('token_hash', sha256(body.refreshToken)).whereNull('revoked_at').first();
    if (!row || new Date(row.expiresAt) < new Date()) return { error: 'session' } as const;
    const user = await trx('users as u').leftJoin('banks as b', 'b.id', 'u.bank_id').where('u.id', row.userId).first('u.*', 'b.status as bank_status');
    if (!user || user.status !== 'active' || (user.bankStatus && user.bankStatus !== 'active')) return { error: 'session' } as const;
    if (!user.pinHash) return { error: 'nopin' } as const;
    if (!(await verifySecret(user.pinHash, body.pin))) {
      const outcome = await recordPinFailure(trx, user);
      return { error: outcome === 'pinoff' ? 'pinoff' : 'pin' } as const;
    }
    await trx('users').where('id', user.id).update({ failed_pins: 0, last_login_at: trx.fn.now() });
    await trx('refresh_tokens').where('id', row.id).update({ revoked_at: trx.fn.now() });
    return issueTokens(trx, user, row.deviceInfo);
  });

/** Database work for POST /auth/logout. */
export const logout = (ctx: Ctx, body: { refreshToken: string }) =>
  withCtx(ctx, (trx) => trx('refresh_tokens').where('token_hash', sha256(body.refreshToken)).whereNull('revoked_at').update({ revoked_at: trx.fn.now() }));

/** Database work for POST /auth/verify-pin. */
export const verifyPin = (ctx: Ctx, me: AuthUser, body: { pin: string }) =>
  withCtx(ctx, async (trx) => {
    const user = await trx('users').where('id', me.id).first();
    if (!user.pinHash) return 'nopin';
    if (await verifySecret(user.pinHash, body.pin)) {
      await trx('users').where('id', user.id).update({ failed_pins: 0 });
      return 'ok';
    }
    return recordPinFailure(trx, user);
  });

/** Database work for POST /auth/login. */
export const login = (ctx: Ctx, req: Request, body: { email: string; password: string }) =>
  withCtx(ctx, async (trx) => {
    const user = await trx('users as u')
      .leftJoin('banks as b', 'b.id', 'u.bank_id')
      .whereRaw('lower(u.email) = ?', [body.email])
      .first('u.*', 'b.status as bank_status');
    const invalid = new AppError('UNAUTHORIZED', 'Email or password is not correct');
    if (!user) {
      await verifySecret('$argon2id$v=19$m=65536,t=3,p=4$c2FsdHNhbHQ$ZmFrZWZha2VmYWtlZmFrZQ', body.password); // even timing
      throw invalid;
    }
    if (user.lockedUntil && new Date(user.lockedUntil) > new Date()) {
      throw new AppError('LOCKED', `Too many wrong passwords. Try again after ${LOCK_MINUTES} minutes.`);
    }
    if (user.status !== 'active' || (user.bankStatus && user.bankStatus !== 'active')) {
      throw new AppError('UNAUTHORIZED', 'Your account is not active. Contact your Bank Admin.');
    }
    const ok = await verifySecret(user.passwordHash, body.password);
    if (!ok) {
      const failed = user.failedLogins + 1;
      await trx('users')
        .where('id', user.id)
        .update({
          failed_logins: failed >= MAX_FAILED_LOGINS ? 0 : failed,
          locked_until: failed >= MAX_FAILED_LOGINS ? new Date(Date.now() + LOCK_MINUTES * 60_000) : null,
        });
      await audit(trx, { ...systemCtx, userId: user.id }, 'login_failed', 'user', user.id, { req, bankId: user.bankId });
      return { error: failed >= MAX_FAILED_LOGINS ? 'locked' : 'invalid' } as const;
    }
    await trx('users').where('id', user.id).update({ failed_logins: 0, failed_pins: 0, locked_until: null, last_login_at: trx.fn.now() });
    await audit(trx, { ...systemCtx, userId: user.id }, 'login', 'user', user.id, { req, bankId: user.bankId });
    return issueTokens(trx, user, req.get('user-agent'));
  });

/** Database work for POST /auth/change-password. */
export const changePassword = (ctx: Ctx, me: AuthUser, req: Request, body: { currentPassword: string; newPassword: string }) =>
  withCtx(ctx, async (trx) => {
    const user = await trx('users').where('id', me.id).first();
    if (!(await verifySecret(user.passwordHash, body.currentPassword))) {
      throw new AppError('VALIDATION_ERROR', 'Current password is not correct', { currentPassword: 'Not correct' });
    }
    await trx('users')
      .where('id', user.id)
      .update({ password_hash: await hashSecret(body.newPassword), must_change_password: false, updated_at: trx.fn.now() });
    await audit(trx, ctx, 'password_changed', 'user', user.id, { req });
  });

/** Database work for POST /auth/pin. */
export const pin = (ctx: Ctx, me: AuthUser, req: Request, body: { password: string; pin: string }) =>
  withCtx(ctx, async (trx) => {
    const user = await trx('users').where('id', me.id).first();
    if (!(await verifySecret(user.passwordHash, body.password))) {
      throw new AppError('VALIDATION_ERROR', 'Password is not correct', { password: 'Not correct' });
    }
    await trx('users')
      .where('id', user.id)
      .update({ pin_hash: await hashSecret(body.pin), failed_pins: 0 });
    await audit(trx, ctx, 'pin_set', 'user', user.id, { req });
  });
