// Model: data access for hub: queries, columns, types and data rules. Controllers call these; the request is passed only for the audit trail.
import type { Request } from 'express';
import crypto from 'node:crypto';
import { withCtx, type Ctx, type Trx } from '../../db/knex';
import { audit } from '../../lib/audit';
import { scopeUnits } from '../../lib/branches';
import { AppError, forbidden, notFound } from '../../lib/errors';
import { enqueue } from '../../lib/jobs';
import type { AuthUser } from '../../middleware/auth';

/** One team group per active unit. Safe to call often. */
export async function ensureTeamChannels(trx: Trx, bankId: string) {
  await trx.raw(
    `INSERT INTO channels (bank_id, kind, name, org_unit_id)
     SELECT o.bank_id, 'team', o.name, o.id FROM org_units o
     WHERE o.bank_id = ? AND o.is_active AND NOT EXISTS (SELECT 1 FROM channels c WHERE c.kind = 'team' AND c.org_unit_id = o.id)`,
    [bankId],
  );
  await trx.raw(
    `UPDATE channels c SET name = o.name, is_active = o.is_active FROM org_units o WHERE c.kind = 'team' AND c.org_unit_id = o.id AND c.bank_id = ? AND (c.name <> o.name OR c.is_active <> o.is_active)`,
    [bankId],
  );
}

/** A group is yours when your unit is inside its unit: the region group holds everyone in the region. */
export async function myChannelIds(trx: Trx, user: { id: string; unitId: string | null }): Promise<string[]> {
  if (!user.unitId) return [];
  const rows = await trx('channels as c')
    .join('org_units as o', 'o.id', 'c.org_unit_id')
    .where('c.is_active', true)
    .whereRaw('(select path from org_units where id = ?) <@ o.path', [user.unitId])
    .where((w) => w.where('c.kind', 'team').orWhere((t) => t.where('c.kind', 'telegram').whereNotNull('c.external_id')))
    .select('c.id');
  return rows.map((r: any) => r.id);
}

export async function loadChannel(trx: Trx, req: any, id: string) {
  const ids = await myChannelIds(trx, req.user);
  if (!ids.includes(id)) throw notFound('Group');
  return trx('channels').where('id', id).first();
}

export async function unreadTotal(trx: Trx, user: { id: string; unitId: string | null; bankId: string | null }) {
  const ids = await myChannelIds(trx, user);
  if (!ids.length) return 0;
  const r = await trx('messages as m')
    .leftJoin('message_reads as r', (j) => j.on('r.channel_id', 'm.channel_id').andOn('r.user_id', trx.raw('?', [user.id])))
    .whereIn('m.channel_id', ids)
    .where((w) => w.whereNull('m.sender_user_id').orWhereNot('m.sender_user_id', user.id))
    .where((w) => w.whereNull('r.last_read_at').orWhereRaw('m.sent_at > r.last_read_at'))
    .count('* as n')
    .first();
  return Number(r?.n ?? 0);
}

/** Database work for GET /hub. */
export const list = (ctx: Ctx, me: AuthUser) =>
  withCtx(ctx, async (trx) => {
    await ensureTeamChannels(trx, me.bankId!);
    const ids = await myChannelIds(trx, me);
    if (!ids.length) return [];
    const rows = await trx('channels as c')
      .join('org_units as o', 'o.id', 'c.org_unit_id')
      .leftJoin('message_reads as r', (j) => j.on('r.channel_id', 'c.id').andOn('r.user_id', trx.raw('?', [me.id])))
      .whereIn('c.id', ids)
      .select('c.id', 'c.kind', 'c.name', 'o.level', 'c.org_unit_id')
      .select(
        trx.raw(
          `(select row_to_json(x) from (select m.body, m.sent_at, coalesce(u.full_name, m.sender_external) as sender from messages m left join users u on u.id = m.sender_user_id where m.channel_id = c.id order by m.sent_at desc limit 1) x) as last`,
        ),
      )
      .select(
        trx.raw(
          `(select count(*) from messages m where m.channel_id = c.id and (m.sender_user_id is null or m.sender_user_id <> ?) and (r.last_read_at is null or m.sent_at > r.last_read_at)) as unread`,
          [me.id],
        ),
      )
      .select(trx.raw(`(select count(*) from users u join org_units uo on uo.id = u.org_unit_id where u.status = 'active' and uo.path <@ o.path) as members`));
    return rows
      .map((r: any) => ({ ...r, unread: Number(r.unread), members: Number(r.members) }))
      .sort((a: any, b: any) => (b.last?.sent_at ?? '').localeCompare(a.last?.sent_at ?? '') || a.level - b.level);
  });

/** Database work for GET /hub/telegram/pending. */
export const getTelegramPending = (ctx: Ctx, user: AuthUser) =>
  withCtx(ctx, (trx) =>
    trx('channels').where({ kind: 'telegram', created_by: user.id }).whereNull('external_id').where('is_active', true).select('id', 'name', 'link_code'),
  );

/** Database work for GET /hub/:id/messages. */
export const getMessages = (ctx: Ctx, user: AuthUser, req: Request, id: string, q: { before?: string | undefined }) =>
  withCtx(ctx, async (trx) => {
    const c = await loadChannel(trx, req, id);
    const qb = trx('messages as m')
      .leftJoin('users as u', 'u.id', 'm.sender_user_id')
      .where('m.channel_id', id)
      .orderBy('m.sent_at', 'desc')
      .limit(50)
      .select('m.id', 'm.body', 'm.sent_at', 'm.sender_user_id', 'm.delivery', 'm.file_id', trx.raw('coalesce(u.full_name, m.sender_external) as sender_name'));
    if (q.before) qb.where('m.sent_at', '<', q.before);
    const messages = (await qb).reverse();
    if (!q.before) {
      await trx('message_reads')
        .insert({ channel_id: id, user_id: user.id, bank_id: c.bankId, last_read_at: trx.fn.now() })
        .onConflict(['channel_id', 'user_id'])
        .merge({ last_read_at: trx.fn.now() });
    }
    return { channel: { id: c.id, kind: c.kind, name: c.name }, messages };
  });

/** Database work for POST /hub/:id/messages. */
export const messages = (ctx: Ctx, user: AuthUser, req: Request, id: string, body: { body: string; fileId?: string | null | undefined }) =>
  withCtx(ctx, async (trx) => {
    const c = await loadChannel(trx, req, id);
    const [m] = await trx('messages')
      .insert({
        bank_id: c.bankId,
        channel_id: id,
        sender_user_id: user.id,
        body: body.body,
        file_id: body.fileId ?? null,
        delivery: c.kind === 'telegram' ? 'queued' : null,
      })
      .returning('*');
    if (c.kind === 'telegram') await enqueue(trx, 'telegram.message', { messageId: m.id }, { bankId: c.bankId });
    await trx('message_reads')
      .insert({ channel_id: id, user_id: user.id, bank_id: c.bankId, last_read_at: trx.fn.now() })
      .onConflict(['channel_id', 'user_id'])
      .merge({ last_read_at: trx.fn.now() });
    return { ...m, senderName: user.fullName };
  });

/** Database work for GET /hub/:id/members. */
export const getMembers = (ctx: Ctx, req: Request, id: string) =>
  withCtx(ctx, async (trx) => {
    const c = await loadChannel(trx, req, id);
    return trx('users as u')
      .join('org_units as uo', 'uo.id', 'u.org_unit_id')
      .where('u.status', 'active')
      .whereRaw('uo.path <@ (select path from org_units where id = ?)', [c.orgUnitId])
      .orderBy('u.full_name')
      .select('u.id', 'u.full_name', 'u.role_key', 'uo.name as unit_name');
  });

/** Database work for POST /hub/telegram. */
export const telegram = (ctx: Ctx, req: Request, me: AuthUser, body: { name: string; orgUnitId: string }) =>
  withCtx(ctx, async (trx) => {
    if (!(await scopeUnits(trx, me as any)).includes(body.orgUnitId))
      throw new AppError('VALIDATION_ERROR', 'Choose a unit in your area', { orgUnitId: 'Not in your area' });
    const bot = await trx('integrations').where({ bank_id: me.bankId, kind: 'telegram' }).first('public');
    if (!bot) throw new AppError('VALIDATION_ERROR', 'The bank has no Telegram bot yet. Ask your Bank Admin to connect one.');
    const code = crypto.randomBytes(4).toString('hex').toUpperCase();
    const [c] = await trx('channels')
      .insert({ bank_id: me.bankId, kind: 'telegram', name: body.name, org_unit_id: body.orgUnitId, link_code: code, created_by: me.id })
      .returning('*');
    await audit(trx, ctx, 'create', 'telegram_group', c.id, { req });
    return { id: c.id, code, botUsername: bot.public.botUsername };
  });

/** Database work for DELETE /hub/telegram/:id. */
export const removeTelegram = (ctx: Ctx, user: AuthUser, req: Request, id: string) =>
  withCtx(ctx, async (trx) => {
    const c = await trx('channels').where({ id, kind: 'telegram' }).first();
    if (!c) throw notFound('Group');
    const scope = await scopeUnits(trx, user as any);
    if (c.createdBy !== user.id && !(user.role === 'bank_admin' || scope.includes(c.orgUnitId))) throw forbidden();
    await trx('channels').where('id', id).update({ is_active: false, link_code: null });
    await audit(trx, ctx, 'disconnect', 'telegram_group', id, { req });
  });
