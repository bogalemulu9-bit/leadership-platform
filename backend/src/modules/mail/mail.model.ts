// Model: data access for mail: queries, columns, types and data rules. Controllers call these; the request is passed only for the audit trail.
import type { Request } from 'express';
import { withCtx, type Ctx, type Trx } from '../../db/knex';
import { audit } from '../../lib/audit';
import { AppError, forbidden, notFound } from '../../lib/errors';
import { encryptJson } from '../../lib/secrets';
import { storage } from '../../lib/storage';
import type { AuthUser } from '../../middleware/auth';
import { notify } from '../notifications/notifications.model';
import { mailAccess, microsoftConfig } from './mail-auth.service';
import { fetchHeaders, fetchMessage, sendMail, withImap, type MailSettings } from './mail-client.service';
import { accountDto } from './mail.view';

export async function myAccount(trx: Trx, userId: string) {
  return trx('mail_accounts').where('user_id', userId).orderBy('created_at').first();
}

// ---------------- Reading ----------------

export const FOLDERS = ['inbox', 'sent'] as const;

export async function loadMessage(trx: Trx, userId: string, id: string) {
  const m = await trx('mail_messages as m').join('mail_accounts as a', 'a.id', 'm.account_id').where({ 'm.id': id, 'a.user_id': userId }).first('m.*');
  if (!m) throw notFound('Message');
  const a = await trx('mail_accounts').where('id', m.accountId).first();
  return { m, a };
}

/** Used by the public download route. */
export async function attachmentFor(trx: Trx, userId: string, arg: string) {
  const [id, idx] = arg.split(':');
  const { m, a } = await loadMessage(trx, userId, id);
  const { settings, password } = await mailAccess(a);
  const parsed = await withImap(settings, password, (c) => fetchMessage(c, m.folder, Number(m.uid), false));
  const att = parsed?.attachments.filter((x) => x.contentDisposition !== 'inline' || x.filename)[Number(idx)];
  if (!att) throw notFound('Attachment');
  return { filename: att.filename ?? 'attachment', contentType: att.contentType, content: att.content as Buffer };
}

/** Which mailbox a draft goes from: your own, or (assistant) the person you assist. */
export async function accountForDraft(trx: Trx, user: any, accountId?: string) {
  if (!accountId) {
    const a = await myAccount(trx, user.id);
    if (!a) throw new AppError('VALIDATION_ERROR', 'Connect your mailbox first');
    return a;
  }
  const a = await trx('mail_accounts').where('id', accountId).first();
  if (!a) throw notFound('Mailbox');
  if (a.userId === user.id) return a;
  const link = await trx('assistant_links').where({ assistant_id: user.id, principal_id: a.userId }).first();
  if (!link) throw forbidden('You can write drafts only for the person you assist');
  return a;
}

export const draftQuery = (trx: Trx) =>
  trx('mail_drafts as d')
    .join('mail_accounts as a', 'a.id', 'd.account_id')
    .join('users as au', 'au.id', 'd.author_id')
    .join('users as ou', 'ou.id', 'd.owner_id')
    .select('d.*', 'a.email_address', 'au.full_name as author_name', 'ou.full_name as owner_name');

export async function loadDraft(trx: Trx, userId: string, id: string) {
  const d = await draftQuery(trx)
    .where('d.id', id)
    .where((w) => w.where('d.owner_id', userId).orWhere('d.author_id', userId))
    .first();
  if (!d) throw notFound('Draft');
  return d;
}

export async function checkAttachments(trx: Trx, ids: string[], userIds: string[]) {
  if (!ids.length) return;
  const files = await trx('files').whereIn('id', ids).whereIn('owner_id', userIds).select('id', 'size_bytes');
  if (files.length !== new Set(ids).size) throw new AppError('VALIDATION_ERROR', 'An attachment was not found', { attachmentIds: 'Not found' });
  if (files.reduce((s: number, f: any) => s + Number(f.sizeBytes), 0) > 20 * 1024 * 1024)
    throw new AppError('VALIDATION_ERROR', 'Attachments are over 20 MB in total', { attachmentIds: 'Too large' });
}

/** Database work for GET /mail/account. */
export const getAccount = (ctx: Ctx, user: AuthUser) =>
  withCtx(ctx, async (trx) => {
    const a = await myAccount(trx, user.id);
    // Assistants: the mailboxes of the people they assist (address only), to draft for.
    const draftFor = await trx('assistant_links as l')
      .join('mail_accounts as a', 'a.user_id', 'l.principal_id')
      .join('users as u', 'u.id', 'l.principal_id')
      .where('l.assistant_id', user.id)
      .select('a.id', 'a.email_address', 'u.full_name as owner_name');
    return { account: a ? accountDto(a) : null, draftFor, microsoft: !!(await microsoftConfig(user.bankId!)) };
  });

/** Messages in a folder of the person’s mailbox. */
export const listMessages = (ctx: Ctx, user: AuthUser, q: { folder: 'inbox' | 'sent'; refresh: '0' | '1'; q?: string | undefined }) =>
  withCtx(ctx, async (trx) => {
    const a = await myAccount(trx, user.id);
    if (!a) return { items: [], folder: q.folder, unread: 0, error: null, noAccount: true };
    const { settings, password } = await mailAccess(a);
    const folder = q.folder === 'inbox' ? 'INBOX' : settings.sentFolder;
    if (!folder) return { items: [], folder: q.folder, error: 'No Sent folder found on the server' };
    let error: string | null = null;
    if (q.refresh === '1') {
      try {
        const headers = await withImap(settings, password, (c) => fetchHeaders(c, folder));
        for (const h of headers) {
          await trx('mail_messages')
            .insert({
              bank_id: a.bankId,
              account_id: a.id,
              folder,
              uid: h.uid,
              message_id: h.messageId,
              from_addr: h.fromAddr,
              from_name: h.fromName,
              to_addrs: h.to,
              cc_addrs: h.cc,
              subject: h.subject,
              received_at: h.receivedAt,
              is_read: h.isRead,
              has_attachments: h.hasAttachments,
            })
            .onConflict(['account_id', 'folder', 'uid'])
            .merge(['is_read']);
        }
        await trx('mail_accounts').where('id', a.id).update({ last_sync_at: trx.fn.now(), status: 'active', last_error: null });
      } catch (e: any) {
        error = e.message;
        await trx('mail_accounts')
          .where('id', a.id)
          .update({ last_error: String(e.message).slice(0, 300) });
      }
    }
    const qb = trx('mail_messages')
      .where({ account_id: a.id, folder })
      .orderBy('received_at', 'desc')
      .limit(100)
      .select('id', 'from_addr', 'from_name', 'to_addrs', 'cc_addrs', 'subject', 'received_at', 'is_read', 'has_attachments');
    if (q.q) qb.where((w) => w.whereILike('subject', `%${q.q}%`).orWhereILike('from_addr', `%${q.q}%`).orWhereILike('from_name', `%${q.q}%`));
    const unread = await trx('mail_messages').where({ account_id: a.id, folder: 'INBOX', is_read: false }).count('* as n').first();
    return { items: await qb, folder: q.folder, unread: Number(unread?.n ?? 0), error };
  });

/** One message with its attachments. */
export const getMessage = (ctx: Ctx, user: AuthUser, id: string) =>
  withCtx(ctx, async (trx) => {
    const { m, a } = await loadMessage(trx, user.id, id);
    const { settings, password } = await mailAccess(a);
    const parsed = await withImap(settings, password, (c) => fetchMessage(c, m.folder, Number(m.uid)));
    if (!parsed) throw notFound('Message (it may have been moved or deleted in Outlook)');
    await trx('mail_messages').where('id', id).update({ is_read: true });
    const list = (v: any) =>
      (Array.isArray(v) ? v : v ? [v] : []).flatMap((x: any) => x.value ?? []).map((x: any) => ({ name: x.name || null, address: x.address }));
    return {
      id,
      subject: parsed.subject ?? m.subject,
      date: parsed.date ?? m.receivedAt,
      from: list(parsed.from)[0] ?? { name: m.fromName, address: m.fromAddr },
      to: list(parsed.to),
      cc: list(parsed.cc),
      messageId: parsed.messageId ?? m.messageId,
      text: (parsed.text ?? '').trim() || '(This message has no text. Open it in Outlook to see it.)',
      attachments: (parsed.attachments ?? [])
        .filter((x) => x.contentDisposition !== 'inline' || x.filename)
        .map((x, index) => ({ index, filename: x.filename ?? `attachment-${index + 1}`, contentType: x.contentType, size: x.size })),
    };
  });

/** Database work for POST /mail/messages/:id/attachments/:index/link. */
export const messagesAttachmentsLink = (ctx: Ctx, user: AuthUser, id: string) => withCtx(ctx, (trx) => loadMessage(trx, user.id, id));

/** Database work for GET /mail/drafts. */
export const getDrafts = (ctx: Ctx, user: AuthUser) =>
  withCtx(ctx, (trx) =>
    draftQuery(trx)
      .where((w) => w.where('d.owner_id', user.id).orWhere('d.author_id', user.id))
      .whereIn('d.status', ['draft', 'submitted', 'failed'])
      .orderBy('d.updated_at', 'desc'),
  );

/** Database work for POST /mail/drafts. */
export const drafts = (
  ctx: Ctx,
  user: AuthUser,
  body: {
    to: string[];
    cc: string[];
    bcc: string[];
    subject: string;
    body: string;
    attachmentIds: string[];
    accountId?: string | undefined;
    inReplyTo?: string | null | undefined;
  },
) =>
  withCtx(ctx, async (trx) => {
    const a = await accountForDraft(trx, user, body.accountId);
    await checkAttachments(trx, body.attachmentIds, [user.id]);
    const [d] = await trx('mail_drafts')
      .insert({
        bank_id: a.bankId,
        account_id: a.id,
        owner_id: a.userId,
        author_id: user.id,
        to_addrs: body.to,
        cc_addrs: body.cc,
        bcc_addrs: body.bcc,
        subject: body.subject,
        body_text: body.body,
        attachment_ids: body.attachmentIds,
        in_reply_to: body.inReplyTo ?? null,
      })
      .returning('id');
    return loadDraft(trx, user.id, d.id);
  });

/** Database work for PATCH /mail/drafts/:id. */
export const updateDrafts = (
  ctx: Ctx,
  user: AuthUser,
  id: string,
  body: {
    to?: string[] | undefined;
    cc?: string[] | undefined;
    bcc?: string[] | undefined;
    subject?: string | undefined;
    body?: string | undefined;
    attachmentIds?: string[] | undefined;
  },
) =>
  withCtx(ctx, async (trx) => {
    const d = await loadDraft(trx, user.id, id);
    if (d.status === 'sent') throw new AppError('CONFLICT', 'This email was already sent');
    if (d.authorId === user.id && d.ownerId !== user.id && d.status === 'submitted') throw new AppError('CONFLICT', 'Waiting for the sender to review it');
    if (body.attachmentIds) await checkAttachments(trx, body.attachmentIds, [d.authorId, d.ownerId]);
    const patch: Record<string, unknown> = { updated_at: trx.fn.now() };
    if (body.to) patch.to_addrs = body.to;
    if (body.cc) patch.cc_addrs = body.cc;
    if (body.bcc) patch.bcc_addrs = body.bcc;
    if (body.subject !== undefined) patch.subject = body.subject;
    if (body.body !== undefined) patch.body_text = body.body;
    if (body.attachmentIds) patch.attachment_ids = body.attachmentIds;
    await trx('mail_drafts').where('id', id).update(patch);
    return loadDraft(trx, user.id, id);
  });

/** Database work for POST /mail/drafts/:id/submit. */
export const draftsSubmit = (ctx: Ctx, user: AuthUser, id: string) =>
  withCtx(ctx, async (trx) => {
    const d = await loadDraft(trx, user.id, id);
    if (d.ownerId === user.id) throw new AppError('CONFLICT', 'This is your own draft: send it directly');
    if (d.status !== 'draft') throw new AppError('CONFLICT', 'Already sent for review');
    await trx('mail_drafts').where('id', id).update({ status: 'submitted', updated_at: trx.fn.now() });
    await notify(trx, d.bankId, d.ownerId, {
      event: 'mail.draft',
      title: `Email to review: ${d.subject || '(no subject)'}`,
      body: `Drafted by ${user.fullName}`,
      link: `/mail/drafts/${id}`,
    });
  });

/** Database work for DELETE /mail/drafts/:id. */
export const removeDrafts = (ctx: Ctx, user: AuthUser, id: string) =>
  withCtx(ctx, async (trx) => {
    const d = await loadDraft(trx, user.id, id);
    if (d.status === 'sent') throw new AppError('CONFLICT', 'A sent email is kept');
    await trx('mail_drafts').where('id', id).del();
  });

/** Database work for PUT /mail/account. */
export const setAccount = (
  ctx: Ctx,
  user: AuthUser,
  req: Request,
  body: {
    emailAddress: string;
    password: string;
    imapHost: string;
    imapPort: number;
    imapSecure: boolean;
    smtpHost: string;
    smtpPort: number;
    smtpSecure: boolean;
    allowSelfSigned: boolean;
    displayName?: string | null | undefined;
    username?: string | undefined;
  },
  settings: MailSettings,
) =>
  withCtx(ctx, async (trx) => {
    await trx('mail_accounts').where('user_id', user.id).whereNot('email_address', body.emailAddress).del();
    const [a] = await trx('mail_accounts')
      .insert({
        bank_id: user.bankId,
        user_id: user.id,
        provider: 'imap',
        email_address: body.emailAddress,
        display_name: body.displayName ?? user.fullName,
        credentials_enc: encryptJson({ password: body.password }),
        settings: JSON.stringify(settings),
        status: 'active',
        last_error: null,
      })
      .onConflict(['user_id', 'email_address'])
      .merge(['display_name', 'credentials_enc', 'settings', 'status', 'last_error'])
      .returning('*');
    await audit(trx, ctx, 'connect', 'mailbox', a.id, { after: { email: a.emailAddress, imap: settings.imapHost }, req });
    return a;
  });

/** Database work for DELETE /mail/account. */
export const removeAccount = (ctx: Ctx, user: AuthUser, req: Request) =>
  withCtx(ctx, async (trx) => {
    const a = await myAccount(trx, user.id);
    if (!a) throw notFound('Mailbox');
    await trx('mail_accounts').where('id', a.id).del();
    await audit(trx, ctx, 'disconnect', 'mailbox', a.id, { req });
  });

/** Database work for POST /mail/drafts/:id/send. */
export const draftsSend = (ctx: Ctx, user: AuthUser, req: Request, id: string) =>
  withCtx(ctx, async (trx) => {
    const d = await loadDraft(trx, user.id, id);
    if (d.ownerId !== user.id) throw forbidden('Only the mailbox owner can send');
    if (d.status === 'sent') throw new AppError('CONFLICT', 'Already sent');
    if (!d.toAddrs.length && !d.ccAddrs.length && !d.bccAddrs.length) throw new AppError('VALIDATION_ERROR', 'Add at least one recipient', { to: 'Required' });
    if (!d.subject.trim()) throw new AppError('VALIDATION_ERROR', 'Write a subject', { subject: 'Required' });
    const a = await trx('mail_accounts').where('id', d.accountId).first();
    const files = d.attachmentIds.length ? await trx('files').whereIn('id', d.attachmentIds).select('storage_key', 'file_name', 'mime_type') : [];
    const attachments = await Promise.all(
      files.map(async (f: any) => ({ filename: f.fileName, contentType: f.mimeType, content: await storage.get(f.storageKey) })),
    );
    const { settings, password } = await mailAccess(a);
    try {
      const r = await sendMail(settings, password, {
        from: { name: a.displayName, address: a.emailAddress },
        to: d.toAddrs,
        cc: d.ccAddrs,
        bcc: d.bccAddrs,
        subject: d.subject,
        text: d.bodyText,
        attachments,
        inReplyTo: d.inReplyTo,
      });
      await trx('mail_drafts').where('id', id).update({ status: 'sent', sent_at: trx.fn.now(), error: null, updated_at: trx.fn.now() });
      if (d.authorId !== d.ownerId)
        await notify(trx, d.bankId, d.authorId, { event: 'mail.sent', title: `Sent: ${d.subject}`, body: `${user.fullName} sent your draft` });
      await audit(trx, ctx, 'send', 'email', id, {
        after: { to: d.toAddrs.length, cc: d.ccAddrs.length, bcc: d.bccAddrs.length, attachments: attachments.length },
        req,
      });
      return { ok: true, savedToSent: r.savedToSent, error: null as string | null };
    } catch (e: any) {
      const msg = String(e?.response || e?.message || e).slice(0, 300);
      await trx('mail_drafts').where('id', id).update({ status: 'failed', error: msg, updated_at: trx.fn.now() });
      return { ok: false, savedToSent: false, error: msg };
    }
  });
