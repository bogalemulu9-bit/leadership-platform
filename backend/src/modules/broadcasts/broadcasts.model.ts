// Model: data access for broadcasts: queries, columns, types and data rules. Controllers call these; the request is passed only for the audit trail.
import { BANK_ROLE_KEYS, hasPermission, normalizePhone, smsSegments } from '@blp/shared';
import type { Request } from 'express';
import { z } from 'zod';
import { withCtx, type Ctx, type Trx } from '../../db/knex';
import { audit } from '../../lib/audit';
import { roleLabelMap } from '../../lib/bank';
import { scopeUnits } from '../../lib/branches';
import { AppError, notFound } from '../../lib/errors';
import { enqueue } from '../../lib/jobs';
import { visibleUnitIds } from '../../lib/scope';
import type { AuthUser } from '../../middleware/auth';
import { notify } from '../notifications/notifications.model';
import { sendSchema } from './broadcasts.schema';

export type Send = z.infer<typeof sendSchema>;

export interface Plan {
  label: string;
  users: { id: string; fullName: string; phone: string | null }[];
  vips: { id: string; name: string; phone: string }[];
  groups: { id: string; name: string; externalId: string }[];
  smsText: string;
  segments: number;
  encoding: string;
}

export async function plan(trx: Trx, req: any, b: Send): Promise<Plan> {
  const me = req.user;
  const scope = await scopeUnits(trx, me);
  const labels = await roleLabelMap(trx, me.bankId);
  const unitName = async (id: string) => (await trx('org_units').where('id', id).first('name'))?.name ?? '';
  const usersIn = (units: string[]) =>
    trx('users')
      .whereIn('org_unit_id', units)
      .where('status', 'active')
      .whereNot('role_key', 'bank_admin')
      .whereNot('id', me.id)
      .orderBy('full_name')
      .select('id', 'full_name', 'phone', 'role_key');
  let users: any[] = [];
  let vips: any[] = [];
  let label = '';
  const t = b.target;
  if (t.type === 'vip') {
    if (!hasPermission(me.role, 'vip.sms')) throw new AppError('FORBIDDEN', 'Only the regional director can send to the VIP list');
    if (b.channels.some((c) => c !== 'sms'))
      throw new AppError('VALIDATION_ERROR', 'VIPs receive SMS only. Choose SMS as the only channel.', { channels: 'SMS only' });
    const q = trx('contacts').where({ bank_id: me.bankId, kind: 'vip' }).whereNull('deleted_at');
    if (t.contactIds?.length) {
      const chosen = await q.clone().whereIn('id', t.contactIds);
      const bad = chosen.filter((c: any) => !c.consentAt || c.optedOutAt);
      if (bad.length || chosen.length !== t.contactIds.length)
        throw new AppError(
          'VALIDATION_ERROR',
          `${bad.map((c: any) => c.name).join(', ') || 'Some people'} cannot receive SMS: no recorded consent, or opted out.`,
          { target: 'No consent' },
        );
      vips = chosen;
    } else vips = await q.whereNotNull('consent_at').whereNull('opted_out_at').orderBy('name');
    label = t.contactIds?.length ? `${vips.length} VIP${vips.length === 1 ? '' : 's'}` : 'VIP list';
  } else if (t.type === 'role') {
    const unitId = t.unitId ?? me.unitId;
    if (!unitId || !scope.includes(unitId)) throw new AppError('VALIDATION_ERROR', 'Choose a unit in your area', { unitId: 'Not in your area' });
    users = (await usersIn(await visibleUnitIds(trx, unitId))).filter((u: any) => u.roleKey === t.roleKey);
    label = `All ${labels[t.roleKey as keyof typeof labels]}s · ${await unitName(unitId)}`;
  } else if (t.type === 'unit') {
    if (!scope.includes(t.unitId)) throw new AppError('VALIDATION_ERROR', 'Choose a unit in your area', { unitId: 'Not in your area' });
    users = await usersIn(await visibleUnitIds(trx, t.unitId));
    label = `Everyone in ${await unitName(t.unitId)}`;
  } else {
    users = await usersIn(scope).whereIn('id', t.userIds);
    if (users.length !== new Set(t.userIds.filter((x) => x !== me.id)).size)
      throw new AppError('VALIDATION_ERROR', 'Some people are outside your area', { target: 'Outside your area' });
    label = users.length === 1 ? users[0].fullName : `${users.length} people`;
  }
  let groups: any[] = [];
  if (b.channels.includes('telegram')) {
    if (!b.telegramChannelIds.length) throw new AppError('VALIDATION_ERROR', 'Choose the Telegram groups', { telegramChannelIds: 'Required' });
    groups = await trx('channels')
      .where({ kind: 'telegram', is_active: true })
      .whereNotNull('external_id')
      .whereIn('id', b.telegramChannelIds)
      .whereIn('org_unit_id', scope)
      .select('id', 'name', 'external_id');
    if (groups.length !== b.telegramChannelIds.length)
      throw new AppError('VALIDATION_ERROR', 'Some Telegram groups are not connected or not in your area', { telegramChannelIds: 'Not available' });
  }
  const smsText = `${b.message}\n- ${me.fullName}`;
  const seg = smsSegments(smsText);
  return {
    label,
    users: users.map((u: any) => ({ id: u.id, fullName: u.fullName, phone: normalizePhone(u.phone) })),
    vips: vips.map((v: any) => ({ id: v.id, name: v.name, phone: v.phone })),
    groups,
    smsText,
    segments: seg.segments,
    encoding: seg.encoding,
  };
}

export const stats = (trx: Trx) =>
  trx.raw(
    `(select json_object_agg(k, n) from (select channel || '.' || status as k, count(*) as n from broadcast_deliveries d where d.broadcast_id = b.id group by 1) x) as stats`,
  );

/** Database work for GET /broadcasts/options. */
export const getOptions = (ctx: Ctx, me: AuthUser) =>
  withCtx(ctx, async (trx) => {
    const scope = await scopeUnits(trx, me as any);
    const labels = await roleLabelMap(trx, me.bankId);
    const units = scope.length
      ? await trx('org_units').whereIn('id', scope).where('is_active', true).orderByRaw('nlevel(path), name').select('id', 'name', 'level', 'parent_id')
      : [];
    const roles = await trx('users').whereIn('org_unit_id', scope).where('status', 'active').whereNot('role_key', 'bank_admin').distinct('role_key');
    return {
      units,
      roles: BANK_ROLE_KEYS.filter((r) => roles.some((x: any) => x.roleKey === r)).map((r) => ({ key: r, label: labels[r] })),
      telegramGroups: await trx('channels')
        .where({ kind: 'telegram', is_active: true })
        .whereNotNull('external_id')
        .whereIn('org_unit_id', scope)
        .select('id', 'name'),
      smsConnected: !!(await trx('integrations').where({ bank_id: me.bankId, kind: 'sms', enabled: true }).first('id')),
      telegramConnected: !!(await trx('integrations').where({ bank_id: me.bankId, kind: 'telegram', enabled: true }).first('id')),
      canVip: hasPermission(me.role, 'vip.sms'),
      vipCount: hasPermission(me.role, 'vip.sms')
        ? Number(
            (
              await trx('contacts')
                .where({ bank_id: me.bankId, kind: 'vip' })
                .whereNull('deleted_at')
                .whereNotNull('consent_at')
                .whereNull('opted_out_at')
                .count('* as n')
                .first()
            )?.n ?? 0,
          )
        : 0,
    };
  });

/** Database work for GET /broadcasts. */
export const list = (ctx: Ctx, user: AuthUser) =>
  withCtx(ctx, (trx) =>
    trx('broadcasts as b')
      .where('b.sender_id', user.id)
      .orderBy('b.created_at', 'desc')
      .limit(100)
      .select('b.id', 'b.message', 'b.channels', 'b.target_label', 'b.recipient_count', 'b.sms_count', 'b.created_at', stats(trx)),
  );

/** Database work for GET /broadcasts/:id. */
export const get = (ctx: Ctx, user: AuthUser, id: string) =>
  withCtx(ctx, async (trx) => {
    const b = await trx('broadcasts as b').where({ 'b.id': id, 'b.sender_id': user.id }).first('b.*', stats(trx));
    if (!b) throw notFound('Broadcast');
    const deliveries = await trx('broadcast_deliveries')
      .where('broadcast_id', id)
      .orderBy(['channel', 'name'])
      .select('id', 'channel', 'name', 'address', 'status', 'error', 'updated_at');
    return { ...b, deliveries };
  });

export function summary(p: Plan, channels: string[]) {
  const people = p.users.length + p.vips.length;
  const smsTo = channels.includes('sms') ? p.users.filter((u) => u.phone).length + p.vips.length : 0;
  return {
    label: p.label,
    recipients: people,
    names: [...p.users.map((u) => u.fullName), ...p.vips.map((v) => v.name)].slice(0, 12),
    withoutPhone: channels.includes('sms') ? p.users.filter((u) => !u.phone).map((u) => u.fullName) : [],
    sms: { recipients: smsTo, segments: p.segments, encoding: p.encoding, total: smsTo * p.segments },
    telegramGroups: p.groups.map((g) => g.name),
  };
}

/** Database work for POST /broadcasts/preview. */
export const preview = (
  ctx: Ctx,
  req: Request,
  body: {
    message: string;
    target:
      | { type: 'role'; roleKey: string; unitId?: string | undefined }
      | { type: 'unit'; unitId: string }
      | { type: 'users'; userIds: string[] }
      | { type: 'vip'; contactIds?: string[] | undefined };
    channels: ('app' | 'sms' | 'telegram')[];
    telegramChannelIds: string[];
    stepUpToken?: string | undefined;
  },
) => withCtx(ctx, async (trx) => summary(await plan(trx, req, body), body.channels));

/** Database work for POST /broadcasts. */
export const create = (
  ctx: Ctx,
  req: Request,
  body: {
    message: string;
    target:
      | { type: 'role'; roleKey: string; unitId?: string | undefined }
      | { type: 'unit'; unitId: string }
      | { type: 'users'; userIds: string[] }
      | { type: 'vip'; contactIds?: string[] | undefined };
    channels: ('app' | 'sms' | 'telegram')[];
    telegramChannelIds: string[];
    stepUpToken?: string | undefined;
  },
  me: AuthUser,
) =>
  withCtx(ctx, async (trx) => {
    const p = await plan(trx, req, body);
    const s = summary(p, body.channels);
    if (!s.recipients && !p.groups.length) throw new AppError('VALIDATION_ERROR', 'Nobody to send to. Choose other people or a group.');
    if (body.channels.includes('sms') && !(await trx('integrations').where({ bank_id: me.bankId, kind: 'sms', enabled: true }).first('id'))) {
      throw new AppError('VALIDATION_ERROR', 'SMS is not connected yet. Ask your Bank Admin to connect an SMS provider, or send by app only.', {
        channels: 'SMS not connected',
      });
    }
    const [b] = await trx('broadcasts')
      .insert({
        bank_id: me.bankId,
        sender_id: me.id,
        message: body.message,
        channels: body.channels,
        target: JSON.stringify(body.target),
        target_label: p.label,
        recipient_count: s.recipients,
        sms_count: s.sms.total,
      })
      .returning('*');
    const rows: any[] = [];
    if (body.channels.includes('app')) {
      await Promise.all(
        p.users.map((u) =>
          notify(trx, me.bankId!, u.id, {
            event: 'broadcast',
            title: `Message from ${me.fullName}`,
            body: body.message.slice(0, 300),
            link: `/broadcasts/${b.id}`,
          }),
        ),
      );
      for (const u of p.users) rows.push({ channel: 'app', user_id: u.id, name: u.fullName, status: 'sent' });
    }
    if (body.channels.includes('sms')) {
      for (const u of p.users)
        rows.push(
          u.phone
            ? { channel: 'sms', user_id: u.id, name: u.fullName, address: u.phone, status: 'queued' }
            : { channel: 'sms', user_id: u.id, name: u.fullName, status: 'skipped', error: 'No phone number in the profile' },
        );
      for (const v of p.vips) rows.push({ channel: 'sms', contact_id: v.id, name: v.name, address: v.phone, status: 'queued' });
    }
    for (const g of p.groups) {
      rows.push({ channel: 'telegram', channel_id: g.id, name: g.name, address: g.externalId, status: 'queued' });
      await trx('messages').insert({ bank_id: me.bankId, channel_id: g.id, sender_user_id: me.id, body: body.message });
    }
    if (rows.length) {
      const inserted = await trx('broadcast_deliveries')
        .insert(rows.map((r) => ({ ...r, bank_id: me.bankId, broadcast_id: b.id })))
        .returning(['id', 'channel', 'status']);
      for (const d of inserted.filter((x: any) => x.status === 'queued')) {
        await enqueue(trx, d.channel === 'sms' ? 'sms.delivery' : 'telegram.delivery', { deliveryId: d.id, broadcastId: b.id }, { bankId: me.bankId });
      }
    }
    await audit(trx, ctx, 'send', 'broadcast', b.id, { after: { label: p.label, channels: body.channels, recipients: s.recipients, sms: s.sms.total }, req });
    return { id: b.id, ...s };
  });
