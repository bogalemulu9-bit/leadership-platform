// Model: data access for letters: queries, columns, types and data rules. Controllers call these; the request is passed only for the audit trail.
import { formatMemoNumber, memoPeriod, toEthiopian } from '@blp/shared';
import type { Request } from 'express';
import crypto from 'node:crypto';
import { withCtx, type Ctx, type Trx } from '../../db/knex';
import { audit } from '../../lib/audit';
import { bankTimezone } from '../../lib/bank';
import { snake } from '../../lib/case';
import { randomToken, sha256 } from '../../lib/crypto';
import { todayIn } from '../../lib/dates';
import { AppError, forbidden, notFound } from '../../lib/errors';
import { storage } from '../../lib/storage';
import type { AuthUser } from '../../middleware/auth';
import { notify } from '../notifications/notifications.model';
import { allowedSigners, buildLetterPdf, getProfile, imageColumn, loadLetter, memoFormatOf, newVerifyCode, publicUrl, signerIdentity } from './letters.service';
import { profileDto } from './letters.view';

export const UNSIGNED = ['draft', 'submitted', 'changes_requested'];

export async function ensureProfile(trx: Trx, userId: string, bankId: string) {
  await trx('signer_profiles').insert({ user_id: userId, bank_id: bankId }).onConflict('user_id').ignore();
}

export const nameOf = async (trx: Trx, id: string) => (await trx('users').where('id', id).first('full_name'))?.fullName ?? '';

/** The person’s letter profile: name and title on letters, signature, stamp, letterhead. */
export const letterProfile = (ctx: Ctx, user: AuthUser) => withCtx(ctx, (trx) => profileDto(trx, user.id));

/** Database work for GET /images/:kind. */
export const getImages = (ctx: Ctx, user: AuthUser, kind: 'signature' | 'stamp' | 'letterhead') =>
  withCtx(ctx, async (trx) => {
    const p = await getProfile(trx, user.id);
    const fileId = p?.[`${kind}FileId`];
    return fileId ? trx('files').where({ id: fileId, owner_id: user.id }).first('storage_key', 'mime_type') : null;
  });

/** Database work for GET /letters/signers. */
export const getSigners = (ctx: Ctx, user: AuthUser) => withCtx(ctx, (trx) => allowedSigners(trx, user));

/** Letters in a box (to sign, drafts, signed…) for this person. */
export const list = (ctx: Ctx, me: string, q: { box: 'all' | 'signed' | 'waiting' | 'drafts' }) =>
  withCtx(ctx, async (trx) => {
    const qb = trx('letters as l')
      .join('users as s', 's.id', 'l.signer_id')
      .join('users as d', 'd.id', 'l.drafter_id')
      .whereNull('l.deleted_at')
      .where((w) => w.where('l.signer_id', me).orWhere('l.drafter_id', me))
      .select(
        'l.id',
        'l.subject',
        'l.recipient_name',
        'l.status',
        'l.language',
        'l.memo_number',
        'l.signer_id',
        'l.drafter_id',
        's.full_name as signer_name_now',
        'd.full_name as drafter_name',
        'l.updated_at',
        'l.signed_at',
        'l.submitted_at',
      );
    if (q.box === 'waiting') {
      qb.where((w) =>
        w
          .where((a) => a.where('l.signer_id', me).where('l.status', 'submitted'))
          .orWhere((b) => b.where('l.drafter_id', me).whereNot('l.signer_id', me).where('l.status', 'changes_requested')),
      );
      qb.orderBy('l.updated_at', 'asc');
    } else if (q.box === 'drafts') {
      qb.whereIn('l.status', UNSIGNED).orderBy('l.updated_at', 'desc');
    } else if (q.box === 'signed') {
      qb.whereIn('l.status', ['signed', 'withdrawn']).orderBy('l.signed_at', 'desc');
    } else qb.orderBy('l.updated_at', 'desc');
    return qb.limit(200);
  });

/** Database work for GET /letters/:id. */
export const get = (ctx: Ctx, id: string, me: string) =>
  withCtx(ctx, async (trx) => {
    const l = await loadLetter(trx, id, me);
    const events = await trx('letter_events as e')
      .join('users as u', 'u.id', 'e.author_id')
      .where('e.letter_id', id)
      .orderBy('e.created_at')
      .select('e.id', 'e.kind', 'e.body', 'e.created_at', 'e.author_id', 'u.full_name as author_name');
    const isSigner = l.signerId === me;
    const isDrafter = l.drafterId === me;
    const unsigned = UNSIGNED.includes(l.status);
    const profile = isSigner ? await getProfile(trx, me) : null;
    const shares =
      l.status === 'signed'
        ? await trx('letter_shares')
            .where('letter_id', id)
            .whereNull('revoked_at')
            .orderBy('created_at', 'desc')
            .select('id', 'expires_at', 'view_count', 'last_viewed_at', 'created_at')
        : [];
    return {
      ...l,
      signerNameNow: await nameOf(trx, l.signerId),
      drafterName: await nameOf(trx, l.drafterId),
      events,
      shares: shares.map((s: any) => ({ ...s, expired: s.expiresAt ? new Date(s.expiresAt) < new Date() : false })),
      can: {
        edit: unsigned && (isSigner || (isDrafter && l.status !== 'submitted')),
        submit: isDrafter && !isSigner && ['draft', 'changes_requested'].includes(l.status),
        sign: isSigner && unsigned,
        requestChanges: isSigner && !isDrafter && l.status === 'submitted',
        withdraw: isSigner && l.status === 'signed',
        share: l.status === 'signed',
        delete: unsigned,
      },
      signerReady: isSigner ? !!profile?.signatureFileId : null,
    };
  });

/** Database work for POST /letters/:id/submit. */
export const submit = (ctx: Ctx, user: AuthUser, id: string, me: string, body: { note?: string | null | undefined }) =>
  withCtx(ctx, async (trx) => {
    const l = await loadLetter(trx, id, me, true);
    if (l.drafterId !== me || l.signerId === me) throw forbidden('Only the writer sends a letter for signature');
    if (!['draft', 'changes_requested'].includes(l.status)) throw new AppError('CONFLICT', 'This letter was already sent');
    await trx('letters').where('id', id).update({ status: 'submitted', submitted_at: trx.fn.now(), updated_at: trx.fn.now() });
    await trx('letter_events').insert({ bank_id: l.bankId, letter_id: id, author_id: me, kind: 'submitted', body: body.note ?? null });
    await notify(trx, l.bankId, l.signerId, {
      event: 'letter.submitted',
      title: `Letter to sign: ${l.subject}`,
      body: `From ${user.fullName}`,
      link: `/letters/${id}`,
    });
  });

/** Database work for POST /letters/:id/request-changes. */
export const requestChanges = (ctx: Ctx, id: string, me: string, body: { comment: string }) =>
  withCtx(ctx, async (trx) => {
    const l = await loadLetter(trx, id, me, true);
    if (l.signerId !== me) throw forbidden('Only the signer can ask for changes');
    if (l.status !== 'submitted') throw new AppError('CONFLICT', 'This letter is not waiting for your signature');
    await trx('letters').where('id', id).update({ status: 'changes_requested', updated_at: trx.fn.now() });
    await trx('letter_events').insert({ bank_id: l.bankId, letter_id: id, author_id: me, kind: 'changes_requested', body: body.comment });
    await notify(trx, l.bankId, l.drafterId, {
      event: 'letter.changes',
      title: `Changes asked: ${l.subject}`,
      body: body.comment.slice(0, 140),
      link: `/letters/${id}`,
    });
  });

/** Database work for POST /letters/:id/comments. */
export const comments = (ctx: Ctx, id: string, me: string, body: { body: string }) =>
  withCtx(ctx, async (trx) => {
    const l = await loadLetter(trx, id, me);
    const [e] = await trx('letter_events').insert({ bank_id: l.bankId, letter_id: id, author_id: me, kind: 'comment', body: body.body }).returning('*');
    const other = me === l.signerId ? l.drafterId : l.signerId;
    if (other !== me)
      await notify(trx, l.bankId, other, {
        event: 'letter.comment',
        title: `Comment on letter: ${l.subject}`,
        body: body.body.slice(0, 140),
        link: `/letters/${id}`,
      });
    return e;
  });

/** Database work for POST /letters/:id/copy. */
export const copy = (ctx: Ctx, user: AuthUser, id: string) =>
  withCtx(ctx, async (trx) => {
    const l = await loadLetter(trx, id, user.id);
    const signers = await allowedSigners(trx, user);
    if (!signers.length) throw forbidden();
    const signerId = signers.some((s) => s.id === l.signerId) ? l.signerId : signers[0].id;
    const signer = await trx('users').where('id', signerId).first('org_unit_id');
    const [c] = await trx('letters')
      .insert({
        bank_id: l.bankId,
        signer_id: signerId,
        drafter_id: user.id,
        org_unit_id: signer.orgUnitId,
        language: l.language,
        recipient_name: l.recipientName,
        recipient_title: l.recipientTitle,
        recipient_org: l.recipientOrg,
        recipient_address: l.recipientAddress,
        subject: l.subject,
        body: l.body,
        cc: l.cc,
        their_ref: null,
        enclosures: l.enclosures,
      })
      .returning('*');
    return c;
  });

/** Database work for POST /letters/:id/pdf-link. */
export const pdfLink = (ctx: Ctx, user: AuthUser, id: string) => withCtx(ctx, (trx) => loadLetter(trx, id, user.id));

/** Database work for PUT /. */
export const replace = (
  ctx: Ctx,
  user: AuthUser,
  req: Request,
  body: {
    nameOnLetter?: string | null | undefined;
    titleOnLetter?: string | null | undefined;
    titleOnLetterAm?: string | null | undefined;
    memoPrefix?: string | undefined;
    memoFormat?: string | undefined;
    closingEn?: string | undefined;
    closingAm?: string | undefined;
    letterheadTop?: number | undefined;
    nextNumber?: number | undefined;
  },
) =>
  withCtx(ctx, async (trx) => {
    await ensureProfile(trx, user.id, user.bankId!);
    const { nextNumber, ...fields } = body;
    const patch: Record<string, unknown> = { updated_at: trx.fn.now() };
    for (const [k, v] of Object.entries(fields)) if (v !== undefined) patch[k.replace(/[A-Z]/g, (c) => '_' + c.toLowerCase())] = v === '' ? null : v;
    if (patch.memo_prefix === null) patch.memo_prefix = '';
    await trx('signer_profiles').where('user_id', user.id).update(patch);
    if (nextNumber) {
      // Continue the numbering from a paper register: the next signed letter gets this number.
      const p = await getProfile(trx, user.id);
      const today = todayIn(await bankTimezone(trx, user.bankId));
      const period = memoPeriod(memoFormatOf(p), Number(today.slice(0, 4)), toEthiopian(today).year);
      await trx('memo_counters')
        .insert({ bank_id: user.bankId, user_id: user.id, period, last_seq: nextNumber - 1 })
        .onConflict(['user_id', 'period'])
        .merge({ last_seq: nextNumber - 1 });
    }
    await audit(trx, ctx, 'update', 'signer_profile', user.id, { after: body, req });
    return profileDto(trx, user.id);
  });

/** Database work for POST /images/:kind. */
export const images = (
  ctx: Ctx,
  user: AuthUser,
  req: Request,
  id: `${string}-${string}-${string}-${string}-${string}`,
  key: string,
  kind: 'signature' | 'stamp' | 'letterhead',
  mime: string,
  out: Buffer<ArrayBufferLike>,
) =>
  withCtx(ctx, async (trx) => {
    await ensureProfile(trx, user.id, user.bankId!);
    await trx('files').insert({
      id,
      bank_id: user.bankId,
      owner_id: user.id,
      is_private: true,
      storage_key: key,
      file_name: `${kind}.${mime === 'image/png' ? 'png' : 'jpg'}`,
      mime_type: mime,
      size_bytes: out.length,
      sha256: sha256(out),
    });
    await trx('signer_profiles')
      .where('user_id', user.id)
      .update({ [imageColumn(kind)]: id, updated_at: trx.fn.now() });
    await audit(trx, ctx, 'upload', `letter_${kind}`, id, { req });
    return profileDto(trx, user.id);
  });

/** Database work for DELETE /images/:kind. */
export const removeImages = (ctx: Ctx, user: AuthUser, req: Request, kind: 'signature' | 'stamp' | 'letterhead') =>
  withCtx(ctx, async (trx) => {
    await trx('signer_profiles')
      .where('user_id', user.id)
      .update({ [imageColumn(kind)]: null, updated_at: trx.fn.now() });
    await audit(trx, ctx, 'remove', `letter_${kind}`, user.id, { req });
    return profileDto(trx, user.id);
  });

/** Database work for POST /letters/:id/withdraw. */
export const withdraw = (ctx: Ctx, req: Request, id: string, me: string, body: { stepUpToken?: string | undefined; reason?: string | null | undefined }) =>
  withCtx(ctx, async (trx) => {
    const l = await loadLetter(trx, id, me, true);
    if (l.signerId !== me) throw forbidden('Only the signer can withdraw a letter');
    if (l.status !== 'signed') throw new AppError('CONFLICT', 'Only a signed letter can be withdrawn');
    await trx('letters')
      .where('id', id)
      .update({ status: 'withdrawn', withdrawn_at: trx.fn.now(), withdraw_reason: body.reason ?? null, updated_at: trx.fn.now() });
    await trx('letter_shares').where('letter_id', id).whereNull('revoked_at').update({ revoked_at: trx.fn.now() });
    await trx('letter_events').insert({ bank_id: l.bankId, letter_id: id, author_id: me, kind: 'withdrawn', body: body.reason ?? null });
    await audit(trx, ctx, 'withdraw', 'letter', id, { req });
  });

/** Database work for DELETE /letters/:id. */
export const remove = (ctx: Ctx, user: AuthUser, req: Request, id: string) =>
  withCtx(ctx, async (trx) => {
    const l = await loadLetter(trx, id, user.id, true);
    if (!UNSIGNED.includes(l.status)) throw new AppError('CONFLICT', 'A signed letter is kept on record. Withdraw it instead.');
    await trx('letters').where('id', id).update({ deleted_at: trx.fn.now() });
    await audit(trx, ctx, 'delete', 'letter', id, { req });
  });

/** Database work for POST /letters/:id/shares. */
export const shares = (ctx: Ctx, user: AuthUser, req: Request, id: string, body: { days: 0 | 30 | 7 | 90 }) =>
  withCtx(ctx, async (trx) => {
    const l = await loadLetter(trx, id, user.id);
    if (l.status !== 'signed') throw new AppError('CONFLICT', 'Only a signed letter can be shared');
    const token = randomToken(24);
    const expiresAt = body.days ? new Date(Date.now() + body.days * 86400_000) : null;
    const [s] = await trx('letter_shares')
      .insert({ bank_id: l.bankId, letter_id: id, token_hash: sha256(token), created_by: user.id, expires_at: expiresAt })
      .returning(['id', 'expires_at', 'created_at']);
    await trx('letter_events').insert({
      bank_id: l.bankId,
      letter_id: id,
      author_id: user.id,
      kind: 'shared',
      body: body.days ? `${body.days} days` : 'no end date',
    });
    await audit(trx, ctx, 'share', 'letter', id, { after: { shareId: s.id, days: body.days }, req });
    return { ...s, url: publicUrl(`/l/${token}`), subject: l.subject, memoNumber: l.memoNumber };
  });

/** Database work for DELETE /letters/:id/shares/:shareId. */
export const removeShares = (ctx: Ctx, user: AuthUser, req: Request, id: string, shareId: string) =>
  withCtx(ctx, async (trx) => {
    await loadLetter(trx, id, user.id);
    const n = await trx('letter_shares').where({ id: shareId, letter_id: id }).whereNull('revoked_at').update({ revoked_at: trx.fn.now() });
    if (!n) throw notFound('Link');
    await audit(trx, ctx, 'unshare', 'letter', id, { after: { shareId }, req });
  });

/** Database work for POST /letters. */
export const create = (
  ctx: Ctx,
  user: AuthUser,
  req: Request,
  body: {
    language: 'en' | 'am';
    recipientName: string;
    subject: string;
    body: string;
    signerId?: string | undefined;
    recipientTitle?: string | null | undefined;
    recipientOrg?: string | null | undefined;
    recipientAddress?: string | null | undefined;
    cc?: string | null | undefined;
    theirRef?: string | null | undefined;
    enclosures?: string | null | undefined;
  },
) =>
  withCtx(ctx, async (trx) => {
    const signers = await allowedSigners(trx, user);
    if (!signers.length) throw new AppError('FORBIDDEN', 'You are not linked to anyone who signs letters. Ask your Bank Admin.');
    const signerId = body.signerId ?? signers[0].id;
    if (!signers.some((s) => s.id === signerId))
      throw new AppError('VALIDATION_ERROR', 'You cannot prepare letters for this person', { signerId: 'Not allowed' });
    const signer = await trx('users').where('id', signerId).first('org_unit_id');
    const { signerId: _s, ...fields } = body;
    const [l] = await trx('letters')
      .insert({ ...snake(fields), bank_id: user.bankId, signer_id: signerId, drafter_id: user.id, org_unit_id: signer.orgUnitId })
      .returning('*');
    await audit(trx, ctx, 'create', 'letter', l.id, { req });
    return l;
  });

/** Database work for PATCH /letters/:id. */
export const update = (
  ctx: Ctx,
  user: AuthUser,
  req: Request,
  id: string,
  me: string,
  body: {
    signerId?: string | undefined;
    language?: 'en' | 'am' | undefined;
    recipientName?: string | undefined;
    subject?: string | undefined;
    body?: string | undefined;
    recipientTitle?: string | null | undefined;
    recipientOrg?: string | null | undefined;
    recipientAddress?: string | null | undefined;
    cc?: string | null | undefined;
    theirRef?: string | null | undefined;
    enclosures?: string | null | undefined;
  },
) =>
  withCtx(ctx, async (trx) => {
    const l = await loadLetter(trx, id, me, true);
    const isSigner = l.signerId === me;
    if (!UNSIGNED.includes(l.status)) throw new AppError('CONFLICT', 'A signed letter cannot be changed. Make a copy instead.');
    if (!isSigner && l.status === 'submitted')
      throw new AppError('CONFLICT', 'This letter is waiting for signature. It can be changed after the signer returns it.');
    const { signerId, ...fields } = body;
    const patch: Record<string, unknown> = { ...snake(fields), updated_at: trx.fn.now() };
    if (signerId && signerId !== l.signerId) {
      if (l.drafterId !== me || l.status === 'submitted') throw new AppError('FORBIDDEN', 'Only the writer can choose another signer before sending');
      const signers = await allowedSigners(trx, user);
      if (!signers.some((s) => s.id === signerId))
        throw new AppError('VALIDATION_ERROR', 'You cannot prepare letters for this person', { signerId: 'Not allowed' });
      patch.signer_id = signerId;
      patch.org_unit_id = (await trx('users').where('id', signerId).first('org_unit_id')).orgUnitId;
      patch.status = 'draft';
    }
    const [after] = await trx('letters').where('id', id).update(patch).returning('*');
    if (isSigner && l.drafterId !== me) {
      await trx('letter_events').insert({ bank_id: l.bankId, letter_id: id, author_id: me, kind: 'edited' });
    }
    await audit(trx, ctx, 'update', 'letter', id, { before: { subject: l.subject }, after: { subject: after.subject }, req });
    return after;
  });

/** Database work for POST /letters/:id/sign: next memo number, final PDF with signature and stamp, stored and recorded.
 *  If anything fails, the stored PDF is removed again. */
export const signLetter = (ctx: Ctx, user: AuthUser, req: Request, id: string) => {
  const me = user.id;
  let storedKey: string | null = null;
  return withCtx(ctx, async (trx) => {
    const l = await loadLetter(trx, id, me, true);
    if (l.signerId !== me) throw forbidden('Only the signer can sign this letter');
    if (!UNSIGNED.includes(l.status)) throw new AppError('CONFLICT', 'This letter is already signed');
    const p = await getProfile(trx, me);
    if (!p?.signatureFileId) throw new AppError('VALIDATION_ERROR', 'Add your signature in Letter settings first', { signature: 'Missing' });

    const today = todayIn(await bankTimezone(trx, l.bankId));
    const g = Number(today.slice(0, 4));
    const e = toEthiopian(today).year;
    const format = memoFormatOf(p);
    const period = memoPeriod(format, g, e);
    const counter = await trx.raw(
      `INSERT INTO memo_counters (bank_id, user_id, period, last_seq) VALUES (?, ?, ?, 1)
       ON CONFLICT (user_id, period) DO UPDATE SET last_seq = memo_counters.last_seq + 1 RETURNING last_seq`,
      [l.bankId, me, period],
    );
    const seq = counter.rows[0].lastSeq as number;
    const memo = formatMemoNumber(format, { prefix: p.memoPrefix ?? '', seq, year: g, eyear: e });
    const clash = await trx('letters').where({ signer_id: me, memo_number: memo }).first('id');
    if (clash) throw new AppError('CONFLICT', `Memo number ${memo} is already used. Change the next number in Letter settings.`);

    const who = await signerIdentity(trx, me, l.language);
    const verifyCode = newVerifyCode();
    const pdf = await buildLetterPdf(trx, l, { draft: false, memoNumber: memo, letterDate: today, verifyCode, signerName: who.name, signerTitle: who.title });

    const fileId = crypto.randomUUID();
    storedKey = `${l.bankId}/letters/${today.slice(0, 7)}/${fileId}.pdf`;
    await storage.put(storedKey, pdf);
    const safeName = `${memo.replace(/[^\p{L}\p{N}]+/gu, '-')}.pdf`;
    await trx('files').insert({
      id: fileId,
      bank_id: l.bankId,
      owner_id: me,
      is_private: true,
      storage_key: storedKey,
      file_name: safeName,
      mime_type: 'application/pdf',
      size_bytes: pdf.length,
      sha256: sha256(pdf),
    });
    const [after] = await trx('letters')
      .where('id', id)
      .update({
        status: 'signed',
        memo_number: memo,
        letter_date: today,
        signer_name: who.name,
        signer_title: who.title,
        verify_code: verifyCode,
        pdf_file_id: fileId,
        pdf_sha256: sha256(pdf),
        signed_at: trx.fn.now(),
        updated_at: trx.fn.now(),
      })
      .returning('*');
    await trx('letter_events').insert({ bank_id: l.bankId, letter_id: id, author_id: me, kind: 'signed', body: memo });
    if (l.drafterId !== me)
      await notify(trx, l.bankId, l.drafterId, { event: 'letter.signed', title: `Signed: ${l.subject}`, body: `Memo ${memo}`, link: `/letters/${id}` });
    await audit(trx, ctx, 'sign', 'letter', id, { after: { memo, sha256: after.pdfSha256 }, req });
    return after;
  }).catch(async (err) => {
    if (storedKey) await storage.remove(storedKey);
    throw err;
  });
};
