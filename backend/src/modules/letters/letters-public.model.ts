import type { Request } from 'express';
import { systemCtx, withCtx, type Ctx } from '../../db/knex';
import { bankTimezone } from '../../lib/bank';
import { todayIn } from '../../lib/dates';
import { storage } from '../../lib/storage';
import type { FileClaims } from './letters.service';
import { buildLetterPdf } from './letters.service';

// Model: data access for letters-public (queries, columns, types). No HTTP here.
import { sha256 } from '../../lib/crypto';

export async function findShare(token: string) {
  return withCtx(systemCtx, async (trx) => {
    const s = await trx('letter_shares').where('token_hash', sha256(token)).first();
    if (!s) return null;
    const l = await trx('letters').where('id', s.letterId).first();
    const bank = await trx('banks').where('id', s.bankId).first('id', 'name', 'primary_color', 'accent_color', 'logo_file_id');
    const active = !s.revokedAt && (!s.expiresAt || new Date(s.expiresAt) > new Date()) && l && !l.deletedAt && l.status === 'signed';
    return { s, l, bank, active };
  });
}

/** Counts a view of a share link and returns the signed PDF file. */
export const countViewAndGetPdf = (ctx: Ctx, s: any, l: any) =>
  withCtx(ctx, async (trx) => {
    await trx('letter_shares')
      .where('id', s.id)
      .update({ view_count: trx.raw('view_count + 1'), last_viewed_at: trx.fn.now() });
    return trx('files').where('id', l.pdfFileId).first('storage_key', 'file_name');
  });

/** A letter and its bank by the code printed on it. */
export const findByVerifyCode = (ctx: Ctx, pretty: string) =>
  withCtx(ctx, async (trx) => {
    const l = await trx('letters').where('verify_code', pretty).whereNull('deleted_at').first();
    if (!l) return null;
    const bank = await trx('banks').where('id', l.bankId).first('id', 'name', 'primary_color', 'accent_color', 'logo_file_id');
    return { l, bank };
  });

/** The active user a file link was made for. */
export const activeUserForLink = (ctx: Ctx, c: FileClaims) =>
  withCtx(ctx, (trx) => trx('users').where({ id: c.sub, status: 'active' }).first('id', 'bank_id', 'role_key', 'org_unit_id'));

/** The PDF of a letter the person signs or drafted (signed copy, or a draft preview). */
export const letterPdfFor = (ctx: Ctx, c: FileClaims, user: any) =>
  withCtx(ctx, async (trx) => {
    const l = await trx('letters')
      .where('id', c.lid)
      .whereNull('deleted_at')
      .where((w) => w.where('signer_id', user.id).orWhere('drafter_id', user.id))
      .first();
    if (!l) return null;
    if (['signed', 'withdrawn'].includes(l.status) && l.pdfFileId) {
      const f = await trx('files').where('id', l.pdfFileId).first('storage_key', 'file_name');
      return { pdf: await storage.get(f.storageKey), name: f.fileName };
    }
    const today = todayIn(await bankTimezone(trx, l.bankId));
    return { pdf: await buildLetterPdf(trx, l, { draft: true, letterDate: today }), name: 'draft-letter.pdf' };
  });

/** A sample letter PDF with the person’s own letterhead, signature and stamp. */
export const samplePdf = (ctx: Ctx, req: Request, user: any) =>
  withCtx(ctx, async (trx) => {
    const today = todayIn(await bankTimezone(trx, user.bankId));
    const fake = {
      bankId: user.bankId,
      signerId: user.id,
      language: req.query.lang === 'am' ? 'am' : 'en',
      recipientName: req.query.lang === 'am' ? 'አቶ ናሙና ተቀባይ' : 'Mr Sample Recipient',
      recipientTitle: req.query.lang === 'am' ? 'ዳይሬክተር' : 'Director',
      recipientOrg: 'Head Office',
      recipientAddress: null,
      subject: req.query.lang === 'am' ? 'የናሙና ደብዳቤ' : 'Sample letter',
      body:
        req.query.lang === 'am'
          ? 'ይህ ፊርማዎ፣ ማኅተምዎና የደብዳቤ ራስጌዎ በደብዳቤ ላይ እንዴት እንደሚታዩ የሚያሳይ ናሙና ነው።'
          : 'This sample shows where your signature, stamp and letterhead appear on your letters. Check that they look right before you sign real letters.',
      cc: null,
      theirRef: null,
      enclosures: null,
    };
    return buildLetterPdf(trx, fake, { draft: false, mark: 'SAMPLE', memoNumber: 'SAMPLE/001', letterDate: today });
  });
