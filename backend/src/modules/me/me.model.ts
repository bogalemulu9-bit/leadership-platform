// Model: data access for me: queries, columns, types and data rules. Controllers call these; the request is passed only for the audit trail.
import { ROLE_PERMISSIONS } from '@blp/shared';
import { withCtx, type Ctx } from '../../db/knex';
import { bankDto, enabledModules, levelLabels, roleLabelMap, titleOf } from '../../lib/bank';
import { branchUnits } from '../../lib/branches';
import type { AuthUser } from '../../middleware/auth';

export const DEFAULT_SETTINGS = {
  theme: 'light',
  fontSize: 'medium',
  layout: 'tabs',
  homeOrder: [],
  notificationPrefs: {},
  photoFileId: null,
  emailSignature: null,
  language: 'en',
  calendar: 'gregorian',
};

/** Database work for GET /me. */
export const list = (ctx: Ctx, me: AuthUser) =>
  withCtx(ctx, async (trx) => {
    const u = me;
    const user = await trx('users')
      .where('id', u.id)
      .first('id', 'full_name', 'email', 'phone', 'role_key', 'position_id', 'org_unit_id', 'pin_hash', 'must_change_password');
    const settings = await trx('user_settings').where('user_id', u.id).first();
    const title = await titleOf(trx, u.bankId);
    let bank = null;
    let unit = null;
    let modules: string[] = [];
    let moduleTexts: Record<string, { label: string | null; description: string | null }> = {};
    let uploadModules: string[] = [];
    if (u.bankId) {
      const b = await trx('banks').where('id', u.bankId).first();
      bank = { ...bankDto(b), adminLabel: (await roleLabelMap(trx, u.bankId)).bank_admin };
      modules = await enabledModules(trx, u.bankId);
      if (user.roleKey === 'data_uploader') uploadModules = b?.uploadModules ?? ['dashboard'];
      // The organisation's own names and descriptions of modules, set by the Super Admin.
      const texts = await trx('bank_modules')
        .where('bank_id', u.bankId)
        .where((w) => w.whereNotNull('label').orWhereNotNull('description'));
      moduleTexts = Object.fromEntries(texts.map((m: any) => [m.moduleKey, { label: m.label, description: m.description }]));
      if (u.unitId) {
        const ou = await trx('org_units').where('id', u.unitId).first('id', 'name', 'level', 'code');
        const levels = await levelLabels(trx, u.bankId);
        unit = { ...ou, levelLabel: levels.find((l) => l.level === ou.level)?.label ?? `Level ${ou.level}` };
      }
    }
    return {
      user: {
        id: user.id,
        fullName: user.fullName,
        email: user.email,
        phone: user.phone,
        role: user.roleKey,
        roleLabel: title(user),
        hasPin: !!user.pinHash,
        mustChangePassword: user.mustChangePassword,
      },
      unit,
      bank,
      modules,
      moduleTexts,
      uploadModules,
      permissions: ROLE_PERMISSIONS[user.roleKey as keyof typeof ROLE_PERMISSIONS] ?? [],
      settings: settings ? { ...DEFAULT_SETTINGS, ...settings, userId: undefined, updatedAt: undefined } : DEFAULT_SETTINGS,
    };
  });

/** Database work for PATCH /me/settings. */
export const updateSettings = (
  ctx: Ctx,
  user: AuthUser,
  body: {
    theme?: 'system' | 'light' | 'dark' | undefined;
    fontSize?: 'small' | 'medium' | 'large' | undefined;
    layout?: 'tabs' | 'sidebar' | undefined;
    homeOrder?: string[] | undefined;
    notificationPrefs?: Record<string, boolean> | undefined;
    photoFileId?: string | null | undefined;
    emailSignature?: string | null | undefined;
    language?: 'en' | 'am' | undefined;
    calendar?: 'both' | 'gregorian' | 'ethiopian' | undefined;
  },
) =>
  withCtx(ctx, async (trx) => {
    const values: any = { updated_at: trx.fn.now() };
    if (body.theme) values.theme = body.theme;
    if (body.fontSize) values.font_size = body.fontSize;
    if (body.layout) values.layout = body.layout;
    if (body.homeOrder) values.home_order = JSON.stringify(body.homeOrder);
    if (body.notificationPrefs) values.notification_prefs = JSON.stringify(body.notificationPrefs);
    if (body.photoFileId !== undefined) values.photo_file_id = body.photoFileId;
    if (body.emailSignature !== undefined) values.email_signature = body.emailSignature;
    if (body.language) values.language = body.language;
    if (body.calendar) values.calendar = body.calendar;
    const [r] = await trx('user_settings')
      .insert({ user_id: user.id, ...values })
      .onConflict('user_id')
      .merge(values)
      .returning('*');
    return r;
  });

/** Database work for PATCH /me/profile. */
export const updateProfile = (ctx: Ctx, user: AuthUser, body: { fullName?: string | undefined; phone?: string | null | undefined }) =>
  withCtx(ctx, (trx) =>
    trx('users')
      .where('id', user.id)
      .update({ ...(body.fullName ? { full_name: body.fullName } : {}), ...(body.phone !== undefined ? { phone: body.phone } : {}), updated_at: trx.fn.now() }),
  );

/** Database work for POST /me/devices. */
export const devices = (ctx: Ctx, user: AuthUser, body: { platform: 'android' | 'ios' | 'web'; pushToken: string }) =>
  withCtx(ctx, (trx) =>
    trx('device_tokens')
      .insert({ user_id: user.id, platform: body.platform, push_token: body.pushToken })
      .onConflict('push_token')
      .merge({ user_id: user.id, platform: body.platform, last_seen_at: trx.fn.now() }),
  );

/** Database work for POST /me/devices/remove. */
export const devicesRemove = (ctx: Ctx, user: AuthUser, body: { pushToken: string }) =>
  withCtx(ctx, (trx) => trx('device_tokens').where({ user_id: user.id, push_token: body.pushToken }).del());

/** Database work for GET /me/devices. */
export const getDevices = (ctx: Ctx, user: AuthUser) =>
  withCtx(ctx, (trx) => trx('device_tokens').where('user_id', user.id).orderBy('last_seen_at', 'desc').select('id', 'platform', 'last_seen_at', 'created_at'));

/** Database work for GET /me/branches. */
export const getBranches = (ctx: Ctx, user: AuthUser) =>
  withCtx(ctx, (trx) => branchUnits(trx, { id: user.id, bankId: user.bankId, role: user.role, unitId: user.unitId }));
