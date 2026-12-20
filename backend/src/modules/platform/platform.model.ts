// Model: data access for platform: queries, columns, types and data rules. Controllers call these; the request is passed only for the audit trail.
import { BANK_ROLE_KEYS, MODULE_KEYS, ORG_TEMPLATES, type ModuleKey, type OrgType } from '@blp/shared';
import type { Request } from 'express';
import { withCtx, type Ctx } from '../../db/knex';
import { audit } from '../../lib/audit';
import { bankDto, hiddenRoles, levelLabels, positionsOf, roleLabelMap } from '../../lib/bank';
import { insertBankDefaults } from '../../lib/bankDefaults';
import { AppError, notFound } from '../../lib/errors';
import type { AuthUser } from '../../middleware/auth';

/** All banks on the platform with user counts. */
export const listBanks = (ctx: Ctx) =>
  withCtx(ctx, (trx) =>
    trx('banks as b')
      .select('b.*')
      .select(trx.raw('(select count(*) from users u where u.bank_id = b.id) as user_count'))
      .select(trx.raw('(select count(*) from org_units o where o.bank_id = b.id) as unit_count'))
      .orderBy('b.name'),
  );

/** One bank with its modules and role names. */
export const getBank = (ctx: Ctx, id: string) =>
  withCtx(ctx, async (trx) => {
    const bank = await trx('banks').where('id', id).first();
    if (!bank) throw notFound('Bank');
    const modules = await trx('bank_modules').where('bank_id', id);
    const labels = await roleLabelMap(trx, id);
    const admins = await trx('users').where({ bank_id: id, role_key: 'bank_admin' }).select('id', 'full_name', 'email', 'status');
    const counts = await trx('users').where('bank_id', id).count('* as n').first();
    return {
      ...bankDto(bank),
      settings: bank.settings,
      modules: Object.fromEntries(MODULE_KEYS.map((k) => [k, modules.find((m: any) => m.moduleKey === k)?.enabled ?? false])),
      moduleTexts: Object.fromEntries(
        modules.filter((m: any) => m.label || m.description).map((m: any) => [m.moduleKey, { label: m.label ?? null, description: m.description ?? null }]),
      ),
      roleLabels: Object.fromEntries(BANK_ROLE_KEYS.map((k) => [k, labels[k]])),
      hiddenRoles: await hiddenRoles(trx, id),
      levelLabels: await levelLabels(trx, id),
      positions: await positionsOf(trx, id),
      admins,
      userCount: counts?.n ?? 0,
      uploadModules: bank.uploadModules ?? ['dashboard'],
    };
  });

/** Database work for GET /platform/label-requests. */
export const getLabelRequests = (ctx: Ctx, status: 'pending' | 'approved' | 'rejected') =>
  withCtx(ctx, (trx) =>
    trx('label_requests as r')
      .join('banks as b', 'b.id', 'r.bank_id')
      .join('users as u', 'u.id', 'r.requested_by')
      .where('r.status', status)
      .orderBy('r.created_at', 'desc')
      .select('r.*', 'b.name as bank_name', 'u.full_name as requested_by_name'),
  );

/** Database work for POST /platform/banks. */
export const banks = (
  ctx: Ctx,
  req: Request,
  body: {
    name: string;
    shortName: string;
    orgType: OrgType;
    admin: { fullName: string; email: string; phone?: string | undefined };
    primaryColor?: string | undefined;
    accentColor?: string | undefined;
  },
  passwordHash: string,
  password: string,
) =>
  withCtx(ctx, async (trx) => {
    const exists = await trx('banks').whereRaw('lower(short_name) = lower(?)', [body.shortName]).first('id');
    if (exists) throw new AppError('CONFLICT', 'An organisation with this short name already exists', { shortName: 'Already used' });
    const emailUsed = await trx('users').whereRaw('lower(email) = ?', [body.admin.email]).first('id');
    if (emailUsed) throw new AppError('CONFLICT', 'This email is already used by another user', { 'admin.email': 'Already used' });

    const [bank] = await trx('banks')
      .insert({
        name: body.name,
        short_name: body.shortName.toUpperCase(),
        org_type: body.orgType,
        ...(body.primaryColor ? { primary_color: body.primaryColor } : {}),
        ...(body.accentColor ? { accent_color: body.accentColor } : {}),
      })
      .returning('*');
    await applyTemplate(trx, bank.id, body.orgType, true);
    await insertBankDefaults(trx, bank.id, body.orgType);
    const [admin] = await trx('users')
      .insert({
        bank_id: bank.id,
        role_key: 'bank_admin',
        full_name: body.admin.fullName,
        email: body.admin.email,
        phone: body.admin.phone ?? null,
        password_hash: passwordHash,
        must_change_password: true,
      })
      .returning(['id', 'full_name', 'email']);
    await audit(trx, ctx, 'create', 'bank', bank.id, { after: bank, req, bankId: bank.id });
    await audit(trx, ctx, 'create', 'user', admin.id, { after: admin, req, bankId: bank.id });
    return { bank: bankDto(bank), admin: { ...admin, temporaryPassword: password } };
  });

/** Database work for PATCH /platform/banks/:id. */
export const updateBanks = (
  ctx: Ctx,
  req: Request,
  id: string,
  body: {
    name?: string | undefined;
    primaryColor?: string | undefined;
    accentColor?: string | undefined;
    timezone?: string | undefined;
    status?: 'active' | 'suspended' | undefined;
    logoFileId?: string | null | undefined;
    uploadModules?: string[] | undefined;
  },
) =>
  withCtx(ctx, async (trx) => {
    const before = await trx('banks').where('id', id).first();
    if (!before) throw notFound('Bank');
    if (body.logoFileId) {
      const f = await trx('files').where({ id: body.logoFileId, bank_id: id }).first('mime_type');
      if (!f || !String(f.mimeType).startsWith('image/')) throw new AppError('VALIDATION_ERROR', 'Logo must be an image uploaded for this bank');
    }
    const [after] = await trx('banks')
      .where('id', id)
      .update({
        ...(body.name ? { name: body.name } : {}),
        ...(body.primaryColor ? { primary_color: body.primaryColor } : {}),
        ...(body.accentColor ? { accent_color: body.accentColor } : {}),
        ...(body.timezone ? { timezone: body.timezone } : {}),
        ...(body.status ? { status: body.status } : {}),
        ...(body.logoFileId !== undefined ? { logo_file_id: body.logoFileId } : {}),
        ...(body.uploadModules !== undefined ? { upload_modules: body.uploadModules } : {}),
        updated_at: trx.fn.now(),
      })
      .returning('*');
    await audit(trx, ctx, 'update', 'bank', id, { before, after, req, bankId: id });
    return { ...bankDto(after), uploadModules: after.uploadModules ?? ['dashboard'] };
  });

/** Database work for PUT /platform/banks/:id/modules. */
export const setBanksModules = (
  ctx: Ctx,
  req: Request,
  id: string,
  body: {
    modules: Partial<
      Record<
        | 'email'
        | 'appointments'
        | 'watchlist'
        | 'contacts'
        | 'letters'
        | 'tasks'
        | 'notes'
        | 'directives'
        | 'reports'
        | 'broadcasts'
        | 'dashboard'
        | 'visits'
        | 'findings'
        | 'today'
        | 'customers'
        | 'staff'
        | 'hub',
        boolean
      >
    >;
  },
) =>
  withCtx(ctx, async (trx) => {
    if (!(await trx('banks').where('id', id).first('id'))) throw notFound('Bank');
    for (const [key, enabled] of Object.entries(body.modules) as [ModuleKey, boolean][]) {
      await trx('bank_modules').insert({ bank_id: id, module_key: key, enabled }).onConflict(['bank_id', 'module_key']).merge({ enabled });
    }
    await audit(trx, ctx, 'update', 'bank_modules', id, { after: body.modules, req, bankId: id });
  });

/** Database work for PUT /platform/banks/:id/modules/:key/text. */
export const setModuleText = (ctx: Ctx, req: Request, id: string, key: ModuleKey, t: { label: string | null; description: string | null }) =>
  withCtx(ctx, async (trx) => {
    if (!(await trx('banks').where('id', id).first('id'))) throw notFound('Bank');
    await trx('bank_modules')
      .insert({ bank_id: id, module_key: key, enabled: true, label: t.label, description: t.description })
      .onConflict(['bank_id', 'module_key'])
      .merge({ label: t.label, description: t.description });
    await audit(trx, ctx, 'update', 'bank_modules', id, { after: { key, ...t }, req, bankId: id });
    return t;
  });

/** Database work for POST /platform/label-requests/:id/decide. */
export const labelRequestsDecide = (ctx: Ctx, user: AuthUser, req: Request, id: string, body: { approve: boolean }) =>
  withCtx(ctx, async (trx) => {
    const r = await trx('label_requests').where({ id, status: 'pending' }).first();
    if (!r) throw notFound('Request');
    await trx('label_requests')
      .where('id', id)
      .update({ status: body.approve ? 'approved' : 'rejected', decided_by: user.id, decided_at: trx.fn.now() });
    if (body.approve) {
      await trx('role_labels').insert({ bank_id: r.bankId, role_key: r.roleKey, label: r.label }).onConflict(['bank_id', 'role_key']).merge({ label: r.label });
    }
    await audit(trx, ctx, body.approve ? 'approve' : 'reject', 'label_request', id, { after: r, req, bankId: r.bankId });
  });

// ---------------------------------------------------------------- Any organisation: names, positions, users

const mustExist = async (trx: any, id: string) => {
  if (!(await trx('banks').where('id', id).first('id'))) throw notFound('Organisation');
};

/** Names of levels and positions from a template; with `modules`, also which modules are on. */
export async function applyTemplate(trx: any, bankId: string, orgType: OrgType, modules: boolean) {
  const t = ORG_TEMPLATES[orgType];
  await trx('banks').where('id', bankId).update({ org_type: orgType, updated_at: trx.fn.now() });
  await trx('org_level_labels').where('bank_id', bankId).del();
  await trx('org_level_labels').insert(t.levels.map((label, i) => ({ bank_id: bankId, level: i + 1, label })));
  for (const k of BANK_ROLE_KEYS) {
    await trx('role_labels')
      .insert({ bank_id: bankId, role_key: k, label: t.roles[k], hidden: false })
      .onConflict(['bank_id', 'role_key'])
      .merge({ label: t.roles[k], hidden: false });
  }
  if (modules) {
    for (const k of MODULE_KEYS) {
      const enabled = !t.modulesOff.includes(k);
      await trx('bank_modules').insert({ bank_id: bankId, module_key: k, enabled }).onConflict(['bank_id', 'module_key']).merge({ enabled });
    }
  }
}

/** Database work for POST /platform/banks/:id/template. */
export const setTemplate = (ctx: Ctx, req: Request, id: string, body: { orgType: OrgType; modules: boolean }) =>
  withCtx(ctx, async (trx) => {
    await mustExist(trx, id);
    const before = { roles: await roleLabelMap(trx, id), levels: await levelLabels(trx, id) };
    await applyTemplate(trx, id, body.orgType, body.modules);
    await audit(trx, ctx, 'update', 'organisation_template', id, { before, after: body, req, bankId: id });
  });

/** Database work for PUT /platform/banks/:id/level-labels. A level that has units cannot be removed. */
export const setLevelLabels = (ctx: Ctx, req: Request, id: string, body: { levels: string[] }) =>
  withCtx(ctx, async (trx) => {
    await mustExist(trx, id);
    const deepest = await trx('org_units').where('bank_id', id).max('level as n').first();
    if (Number(deepest?.n ?? 0) > body.levels.length) {
      throw new AppError('VALIDATION_ERROR', `The structure already has ${deepest?.n} levels. Keep at least ${deepest?.n} level names.`, {
        levels: 'Too few levels',
      });
    }
    const before = await levelLabels(trx, id);
    await trx('org_level_labels').where('bank_id', id).del();
    await trx('org_level_labels').insert(body.levels.map((label, i) => ({ bank_id: id, level: i + 1, label })));
    await audit(trx, ctx, 'update', 'level_labels', id, { before, after: body.levels, req, bankId: id });
  });

/** Database work for PUT /platform/banks/:id/role-labels: rename standard positions and choose the hidden ones. */
export const setBanksRoleLabels = (ctx: Ctx, req: Request, id: string, body: { labels: Partial<Record<string, string>>; hidden?: string[] }) =>
  withCtx(ctx, async (trx) => {
    await mustExist(trx, id);
    if (body.hidden?.includes('bank_admin')) throw new AppError('VALIDATION_ERROR', 'The admin position cannot be hidden', { hidden: 'Not allowed' });
    const before = { labels: await roleLabelMap(trx, id), hidden: await hiddenRoles(trx, id) };
    const labels = await roleLabelMap(trx, id);
    for (const role of BANK_ROLE_KEYS) {
      const label = body.labels[role] ?? labels[role];
      const hidden = body.hidden ? body.hidden.includes(role) : before.hidden.includes(role);
      if (body.labels[role] === undefined && !body.hidden) continue;
      await trx('role_labels').insert({ bank_id: id, role_key: role, label, hidden }).onConflict(['bank_id', 'role_key']).merge({ label, hidden });
    }
    await audit(trx, ctx, 'update', 'role_labels', id, { before, after: body, req, bankId: id });
  });

/** Database work for POST /platform/banks/:id/positions. */
export const createPosition = (ctx: Ctx, req: Request, id: string, body: { name: string; baseRole: string; sortOrder?: number }) =>
  withCtx(ctx, async (trx) => {
    await mustExist(trx, id);
    const [p] = await trx('positions')
      .insert({ bank_id: id, name: body.name, base_role: body.baseRole, sort_order: body.sortOrder ?? 0 })
      .returning('*')
      .catch((e: any) => {
        if (e?.code === '23505') throw new AppError('CONFLICT', 'This position already exists', { name: 'Already used' });
        throw e;
      });
    await audit(trx, ctx, 'create', 'position', p.id, { after: p, req, bankId: id });
    return { id: p.id, name: p.name, baseRole: p.baseRole, sortOrder: p.sortOrder };
  });

/** Database work for PATCH /platform/banks/:id/positions/:positionId. New access applies to everyone in the position. */
export const updatePosition = (ctx: Ctx, req: Request, id: string, positionId: string, body: { name?: string; baseRole?: string; sortOrder?: number }) =>
  withCtx(ctx, async (trx) => {
    const before = await trx('positions').where({ id: positionId, bank_id: id }).first();
    if (!before) throw notFound('Position');
    const [p] = await trx('positions')
      .where('id', positionId)
      .update({
        ...(body.name ? { name: body.name } : {}),
        ...(body.baseRole ? { base_role: body.baseRole } : {}),
        ...(body.sortOrder !== undefined ? { sort_order: body.sortOrder } : {}),
        updated_at: trx.fn.now(),
      })
      .returning('*')
      .catch((e: any) => {
        if (e?.code === '23505') throw new AppError('CONFLICT', 'This position already exists', { name: 'Already used' });
        throw e;
      });
    let moved = 0;
    if (body.baseRole && body.baseRole !== before.baseRole) {
      moved = await trx('users').where({ bank_id: id, position_id: positionId }).update({ role_key: body.baseRole, updated_at: trx.fn.now() });
      if (before.baseRole === 'assistant')
        await trx('assistant_links').whereIn('assistant_id', trx('users').where('position_id', positionId).select('id')).del();
    }
    await audit(trx, ctx, body.baseRole && body.baseRole !== before.baseRole ? 'permission' : 'update', 'position', positionId, {
      before,
      after: p,
      req,
      bankId: id,
    });
    return { id: p.id, name: p.name, baseRole: p.baseRole, sortOrder: p.sortOrder, usersUpdated: moved };
  });

/** Database work for DELETE /platform/banks/:id/positions/:positionId. People keep the access; their title becomes the standard one. */
export const deletePosition = (ctx: Ctx, req: Request, id: string, positionId: string) =>
  withCtx(ctx, async (trx) => {
    const p = await trx('positions').where({ id: positionId, bank_id: id }).first();
    if (!p) throw notFound('Position');
    const users = await trx('users').where('position_id', positionId).count('* as n').first();
    await trx('positions').where('id', positionId).del();
    await audit(trx, ctx, 'delete', 'position', positionId, { before: p, req, bankId: id });
    return { usersKept: Number(users?.n ?? 0) };
  });
