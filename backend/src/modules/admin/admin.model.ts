// Model: data access for admin: queries, columns, types and data rules. Controllers call these; the request is passed only for the audit trail.
import type { Request } from 'express';
import crypto from 'node:crypto';
import { withCtx, type Ctx, type Trx } from '../../db/knex';
import { audit } from '../../lib/audit';
import { hiddenRoles, levelLabels, positionsOf, resolvePosition, roleLabelMap, titleOf } from '../../lib/bank';
import { ltreeLabel } from '../../lib/crypto';
import { AppError, notFound } from '../../lib/errors';
import type { AuthUser } from '../../middleware/auth';

export const MAX_LEVEL = 6;

export async function moveUnit(trx: Trx, unit: any, newParentId: string | null) {
  let newPath = ltreeLabel(unit.id);
  let newLevel = 1;
  if (newParentId) {
    const parent = await trx('org_units').where('id', newParentId).first();
    if (!parent) throw new AppError('VALIDATION_ERROR', 'New parent not found', { parentId: 'Not found' });
    const inside = await trx.raw('select ?::ltree <@ ?::ltree as inside', [parent.path, unit.path]);
    if (inside.rows[0].inside) throw new AppError('VALIDATION_ERROR', 'A unit cannot move under itself', { parentId: 'Not allowed' });
    newPath = `${parent.path}.${ltreeLabel(unit.id)}`;
    newLevel = parent.level + 1;
  }
  const depth = await trx('org_units').whereRaw('path <@ ?::ltree', [unit.path]).max('level as m').first();
  if (Number(depth?.m) - unit.level + newLevel > MAX_LEVEL) {
    throw new AppError('VALIDATION_ERROR', `The structure can have at most ${MAX_LEVEL} levels`);
  }
  await trx.raw(
    `update org_units
       set path = case when path = ?::ltree then ?::ltree
                       else ?::ltree || subpath(path, nlevel(?::ltree)) end,
           level = level + ?,
           updated_at = now()
     where path <@ ?::ltree`,
    [unit.path, newPath, newPath, unit.path, newLevel - unit.level, unit.path],
  );
  await trx('org_units').where('id', unit.id).update({ parent_id: newParentId });
}

export async function checkUnit(trx: Trx, roleKey: string, orgUnitId: string | null | undefined) {
  if (!orgUnitId) {
    if (roleKey === 'bank_admin' || roleKey === 'assistant' || roleKey === 'data_uploader') return;
    throw new AppError('VALIDATION_ERROR', 'Choose where this person works', { orgUnitId: 'Required' });
  }
  const unit = await trx('org_units').where('id', orgUnitId).first('id', 'is_active');
  if (!unit) throw new AppError('VALIDATION_ERROR', 'Unit not found', { orgUnitId: 'Not found' });
  if (!unit.isActive) throw new AppError('VALIDATION_ERROR', 'This unit is not active', { orgUnitId: 'Not active' });
}

/** Database work for GET /admin/meta. */
export const getMeta = (ctx: Ctx, user: AuthUser) =>
  withCtx(ctx, async (trx) => ({
    roleLabels: Object.fromEntries(Object.entries(await roleLabelMap(trx, user.bankId)).filter(([k]) => k !== 'super_admin')),
    levelLabels: await levelLabels(trx, user.bankId ?? ''),
    positions: await positionsOf(trx, user.bankId),
    hiddenRoles: await hiddenRoles(trx, user.bankId),
  }));

/** Database work for GET /admin/org-units. */
export const getOrgUnits = (ctx: Ctx) =>
  withCtx(ctx, (trx) =>
    trx('org_units as o')
      .select('o.id', 'o.parent_id', 'o.level', 'o.name', 'o.code', 'o.is_active')
      .select(trx.raw("(select count(*) from users u where u.org_unit_id = o.id and u.status = 'active') as user_count"))
      .orderBy([{ column: 'o.level' }, { column: 'o.name' }]),
  );

/** Users of the bank, with filters. */
export const listUsers = (
  ctx: Ctx,
  user: AuthUser,
  q: {
    limit: number;
    offset: number;
    q?: string | undefined;
    role?: string | undefined;
    unitId?: string | undefined;
    status?: 'active' | 'disabled' | undefined;
  },
) =>
  withCtx(ctx, async (trx) => {
    const title = await titleOf(trx, user.bankId);
    const base = trx('users as u').leftJoin('org_units as o', 'o.id', 'u.org_unit_id').where('u.bank_id', user.bankId);
    if (q.q) base.where((w) => w.whereILike('u.full_name', `%${q.q}%`).orWhereILike('u.email', `%${q.q}%`));
    if (q.role) base.where('u.role_key', q.role);
    if (q.status) base.where('u.status', q.status);
    if (q.unitId) base.whereRaw('o.path <@ (select path from org_units where id = ?)', [q.unitId]);
    const total = await base.clone().count('* as n').first();
    const rows = await base
      .clone()
      .select('u.id', 'u.full_name', 'u.email', 'u.phone', 'u.role_key', 'u.position_id', 'u.org_unit_id', 'u.status', 'u.last_login_at', 'o.name as unit_name')
      .orderBy('u.full_name')
      .limit(q.limit)
      .offset(q.offset);
    return {
      items: rows.map((r: any) => ({ ...r, roleLabel: title(r) })),
      total: Number(total?.n ?? 0),
    };
  });

/** One user with their role, unit and assistant link. */
export const getUser = (ctx: Ctx, user: AuthUser, id: string) =>
  withCtx(ctx, async (trx) => {
    const title = await titleOf(trx, user.bankId);
    const u = await trx('users as u')
      .leftJoin('org_units as o', 'o.id', 'u.org_unit_id')
      .where('u.id', id)
      .where('u.bank_id', user.bankId)
      .first('u.id', 'u.full_name', 'u.email', 'u.phone', 'u.role_key', 'u.position_id', 'u.org_unit_id', 'u.status', 'u.last_login_at', 'o.name as unit_name');
    if (!u) throw notFound('User');
    return { ...u, roleLabel: title(u) };
  });

/** Database work for GET /admin/users/:id/assistants. */
export const getUsersAssistants = (ctx: Ctx, id: string) =>
  withCtx(ctx, (trx) =>
    trx('assistant_links as a').join('users as u', 'u.id', 'a.assistant_id').where('a.principal_id', id).select('u.id', 'u.full_name', 'u.email'),
  );

/** Database work for GET /admin/label-requests. */
export const getLabelRequests = (ctx: Ctx) => withCtx(ctx, (trx) => trx('label_requests').orderBy('created_at', 'desc').limit(50));

/** Database work for GET /admin/audit-log. */
export const getAuditLog = (
  ctx: Ctx,
  user: AuthUser,
  q: { limit: number; entity?: string | undefined; userId?: string | undefined; before?: number | undefined },
) =>
  withCtx(ctx, (trx) => {
    const qb = trx('audit_log as a').leftJoin('users as u', 'u.id', 'a.user_id').where('a.bank_id', user.bankId);
    if (q.entity) qb.where('a.entity', q.entity);
    if (q.userId) qb.where('a.user_id', q.userId);
    if (q.before) qb.where('a.id', '<', q.before);
    return qb.orderBy('a.id', 'desc').limit(q.limit).select('a.id', 'a.action', 'a.entity', 'a.entity_id', 'a.created_at', 'a.ip', 'u.full_name as user_name');
  });

/** Database work for POST /admin/org-units. */
export const orgUnits = (
  ctx: Ctx,
  user: AuthUser,
  req: Request,
  body: { name: string; parentId?: string | null | undefined; code?: string | null | undefined },
) =>
  withCtx(ctx, async (trx) => {
    const id = crypto.randomUUID();
    let level = 1;
    let path = ltreeLabel(id);
    if (body.parentId) {
      const parent = await trx('org_units').where('id', body.parentId).first();
      if (!parent) throw new AppError('VALIDATION_ERROR', 'Parent unit not found', { parentId: 'Not found' });
      if (!parent.isActive) throw new AppError('VALIDATION_ERROR', 'Parent unit is not active', { parentId: 'Not active' });
      level = parent.level + 1;
      if (level > MAX_LEVEL) throw new AppError('VALIDATION_ERROR', `The structure can have at most ${MAX_LEVEL} levels`);
      path = `${parent.path}.${ltreeLabel(id)}`;
    }
    const [row] = await trx('org_units')
      .insert({ id, bank_id: user.bankId, parent_id: body.parentId ?? null, level, name: body.name, code: body.code || null, path })
      .returning(['id', 'parent_id', 'level', 'name', 'code', 'is_active']);
    await audit(trx, ctx, 'create', 'org_unit', id, { after: row, req });
    return row;
  });

/** Database work for PATCH /admin/org-units/:id. */
export const updateOrgUnits = (
  ctx: Ctx,
  req: Request,
  id: string,
  body: { name?: string | undefined; parentId?: string | null | undefined; code?: string | null | undefined; isActive?: boolean | undefined },
) =>
  withCtx(ctx, async (trx) => {
    const before = await trx('org_units').where('id', id).first();
    if (!before) throw notFound('Unit');

    if (body.parentId !== undefined && body.parentId !== before.parentId) {
      await moveUnit(trx, before, body.parentId);
    }
    if (body.isActive === false && before.isActive) {
      const active = await trx('users as u')
        .join('org_units as o', 'o.id', 'u.org_unit_id')
        .whereRaw('o.path <@ ?::ltree', [before.path])
        .where('u.status', 'active')
        .count('* as n')
        .first();
      if (Number(active?.n) > 0) {
        throw new AppError('CONFLICT', 'Move or disable the active users in this unit and the units below it first');
      }
      await trx('org_units').whereRaw('path <@ ?::ltree', [before.path]).update({ is_active: false, updated_at: trx.fn.now() });
    }
    const [after] = await trx('org_units')
      .where('id', id)
      .update({
        ...(body.name ? { name: body.name } : {}),
        ...(body.code !== undefined ? { code: body.code || null } : {}),
        ...(body.isActive === true ? { is_active: true } : {}),
        updated_at: trx.fn.now(),
      })
      .returning(['id', 'parent_id', 'level', 'name', 'code', 'is_active']);
    await audit(trx, ctx, 'update', 'org_unit', id, { before, after, req });
    return after;
  });

/** Database work for PUT /admin/level-labels. */
export const setLevelLabels = (ctx: Ctx, user: AuthUser, req: Request, body: { labels: { level: number; label: string }[] }) =>
  withCtx(ctx, async (trx) => {
    const before = await levelLabels(trx, user.bankId ?? '');
    for (const l of body.labels) {
      await trx('org_level_labels').insert({ bank_id: user.bankId, level: l.level, label: l.label }).onConflict(['bank_id', 'level']).merge({ label: l.label });
    }
    await audit(trx, ctx, 'update', 'level_labels', null, { before, after: body.labels, req });
  });

/** Database work for POST /admin/users. */
export const users = (
  ctx: Ctx,
  user: AuthUser,
  req: Request,
  body: {
    fullName: string;
    email: string;
    roleKey?: string | undefined;
    positionId?: string | null | undefined;
    phone?: string | undefined;
    orgUnitId?: string | null | undefined;
  },
  passwordHash: string,
) =>
  withCtx(ctx, async (trx) => {
    const pos = await resolvePosition(trx, user.bankId, body);
    if (!pos) throw new AppError('VALIDATION_ERROR', 'Choose a position', { roleKey: 'Choose a position' });
    await checkUnit(trx, pos.roleKey, body.orgUnitId);
    const [row] = await trx('users')
      .insert({
        bank_id: user.bankId,
        org_unit_id: body.orgUnitId ?? null,
        role_key: pos.roleKey,
        position_id: pos.positionId,
        full_name: body.fullName,
        email: body.email,
        phone: body.phone ?? null,
        password_hash: passwordHash,
        must_change_password: true,
      })
      .returning(['id', 'full_name', 'email', 'phone', 'role_key', 'position_id', 'org_unit_id', 'status'])
      .catch((err: any) => {
        // The unique index on lower(email) covers every bank, so duplicates are caught even across banks.
        if (err?.code === '23505') throw new AppError('CONFLICT', 'This email is already used', { email: 'Already used' });
        throw err;
      });
    await audit(trx, ctx, 'create', 'user', row.id, { after: row, req });
    return row;
  });

/** Database work for PATCH /admin/users/:id. */
export const updateUsers = (
  ctx: Ctx,
  user: AuthUser,
  req: Request,
  id: string,
  body: {
    roleKey?: string | undefined;
    positionId?: string | null | undefined;
    fullName?: string | undefined;
    phone?: string | undefined;
    orgUnitId?: string | null | undefined;
    status?: 'active' | 'disabled' | undefined;
  },
) =>
  withCtx(ctx, async (trx) => {
    const before = await trx('users').where('id', id).where('bank_id', user.bankId).first();
    if (!before) throw notFound('User');
    const pos = await resolvePosition(trx, before.bankId, body);
    const role = pos?.roleKey ?? before.roleKey;
    const unitId = body.orgUnitId !== undefined ? body.orgUnitId : before.orgUnitId;
    if (pos || body.orgUnitId !== undefined) await checkUnit(trx, role, unitId);
    const [after] = await trx('users')
      .where('id', id)
      .update({
        ...(body.fullName ? { full_name: body.fullName } : {}),
        ...(body.phone !== undefined ? { phone: body.phone || null } : {}),
        ...(pos ? { role_key: pos.roleKey, position_id: pos.positionId } : {}),
        ...(body.orgUnitId !== undefined ? { org_unit_id: body.orgUnitId } : {}),
        ...(body.status ? { status: body.status } : {}),
        updated_at: trx.fn.now(),
      })
      .returning(['id', 'full_name', 'email', 'phone', 'role_key', 'position_id', 'org_unit_id', 'status']);
    if (body.status === 'disabled') {
      await trx('refresh_tokens').where('user_id', id).whereNull('revoked_at').update({ revoked_at: trx.fn.now() });
    }
    if (pos && pos.roleKey !== 'assistant' && before.roleKey === 'assistant') {
      await trx('assistant_links').where('assistant_id', id).del();
    }
    await audit(trx, ctx, pos && pos.roleKey !== before.roleKey ? 'permission' : 'update', 'user', id, { before, after, req });
    return after;
  });

/** Database work for POST /admin/users/:id/reset-password. */
export const usersResetPassword = (ctx: Ctx, req: Request, id: string, passwordHash: string) =>
  withCtx(ctx, async (trx) => {
    const n = await trx('users')
      .where('id', id)
      .update({ password_hash: passwordHash, must_change_password: true, failed_logins: 0, locked_until: null, updated_at: trx.fn.now() });
    if (!n) throw notFound('User');
    await trx('refresh_tokens').where('user_id', id).whereNull('revoked_at').update({ revoked_at: trx.fn.now() });
    await audit(trx, ctx, 'reset_password', 'user', id, { req });
  });

/** Database work for PUT /admin/users/:id/assistants. */
export const setUsersAssistants = (ctx: Ctx, user: AuthUser, req: Request, id: string, body: { assistantIds: string[] }) =>
  withCtx(ctx, async (trx) => {
    const principal = await trx('users').where('id', id).first('id', 'role_key');
    if (!principal) throw notFound('User');
    if (body.assistantIds.length) {
      const found = await trx('users').whereIn('id', body.assistantIds).where({ role_key: 'assistant', status: 'active' }).select('id');
      if (found.length !== body.assistantIds.length) {
        throw new AppError('VALIDATION_ERROR', 'Only active users with the Assistant role can be linked', { assistantIds: 'Invalid' });
      }
    }
    await trx('assistant_links').where('principal_id', id).del();
    if (body.assistantIds.length) {
      await trx('assistant_links').insert(body.assistantIds.map((a) => ({ bank_id: user.bankId, assistant_id: a, principal_id: id })));
    }
    await audit(trx, ctx, 'update', 'assistant_links', id, { after: body.assistantIds, req });
  });

/** Database work for POST /admin/label-requests. */
export const labelRequests = (ctx: Ctx, user: AuthUser, req: Request, body: { roleKey: string; label: string; reason?: string | undefined }) =>
  withCtx(ctx, async (trx) => {
    const [r] = await trx('label_requests')
      .insert({ bank_id: user.bankId, role_key: body.roleKey, label: body.label, reason: body.reason ?? null, requested_by: user.id })
      .returning('*');
    await audit(trx, ctx, 'create', 'label_request', r.id, { after: r, req });
    return r;
  });
