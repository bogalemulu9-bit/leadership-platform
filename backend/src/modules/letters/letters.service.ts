import { DEFAULT_MEMO_FORMAT, hasPermission, type LetterLanguage, type RoleKey } from '@blp/shared';
import jwt from 'jsonwebtoken';
import crypto from 'node:crypto';
import { config } from '../../config';
import type { Trx } from '../../db/knex';
import { titleOf } from '../../lib/bank';
import { AppError, notFound } from '../../lib/errors';
import { storage } from '../../lib/storage';
import { renderLetterPdf, type LetterPdfInput } from './letter-pdf.view';

export const IMAGE_KINDS = ['signature', 'stamp', 'letterhead'] as const;
export type ImageKind = (typeof IMAGE_KINDS)[number];
export const imageColumn = (k: ImageKind) => `${k}_file_id`;

export const publicUrl = (p: string) => `${config.PUBLIC_BASE_URL.replace(/\/$/, '')}${p}`;

/** 8 letters and digits without look-alikes (no 0/O, 1/I), shown as XXXX-XXXX. */
export function newVerifyCode() {
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(8);
  const s = Array.from(bytes, (b) => A[b % 32]).join('');
  return `${s.slice(0, 4)}-${s.slice(4)}`;
}

export async function getProfile(trx: Trx, userId: string) {
  return trx('signer_profiles').where('user_id', userId).first();
}

/** Name and title printed under the signature. Defaults: the user's name, their role and unit. */
export async function signerIdentity(trx: Trx, userId: string, language: LetterLanguage) {
  const u = await trx('users as u')
    .leftJoin('org_units as o', 'o.id', 'u.org_unit_id')
    .where('u.id', userId)
    .first('u.full_name', 'u.role_key', 'u.position_id', 'u.bank_id', 'o.name as unit_name');
  if (!u) throw notFound('Signer');
  const p = await getProfile(trx, userId);
  const title = await titleOf(trx, u.bankId);
  const defaultTitle = [title(u), u.unitName].filter(Boolean).join(', ');
  return {
    name: p?.nameOnLetter || u.fullName,
    title: (language === 'am' ? p?.titleOnLetterAm || p?.titleOnLetter : p?.titleOnLetter) || defaultTitle,
    defaultTitle,
    unitName: u.unitName as string | null,
    profile: p,
  };
}

/** Who this user may prepare letters for: themselves (if they can sign) and the people they assist. */
export async function allowedSigners(trx: Trx, user: { id: string; role: RoleKey }) {
  const out: { id: string; fullName: string; self: boolean }[] = [];
  if (hasPermission(user.role, 'letters.sign')) {
    const me = await trx('users').where('id', user.id).first('id', 'full_name');
    out.push({ id: me.id, fullName: me.fullName, self: true });
  }
  const principals = await trx('assistant_links as a')
    .join('users as u', 'u.id', 'a.principal_id')
    .where('a.assistant_id', user.id)
    .where('u.status', 'active')
    .orderBy('u.full_name')
    .select('u.id', 'u.full_name', 'u.role_key');
  for (const p of principals) if (hasPermission(p.roleKey, 'letters.sign')) out.push({ id: p.id, fullName: p.fullName, self: false });
  return out;
}

/** A letter is visible only to the person who drafted it and the person who signs it. */
export async function loadLetter(trx: Trx, id: string, userId: string, forUpdate = false) {
  const q = trx('letters')
    .where('id', id)
    .whereNull('deleted_at')
    .where((w) => w.where('signer_id', userId).orWhere('drafter_id', userId));
  const l = forUpdate ? await q.forUpdate().first() : await q.first();
  if (!l) throw notFound('Letter');
  return l;
}

async function fileBytes(trx: Trx, fileId: string | null | undefined): Promise<{ data: Buffer; mime: string } | null> {
  if (!fileId) return null;
  const f = await trx('files').where('id', fileId).first('storage_key', 'mime_type');
  if (!f) return null;
  try {
    return { data: await storage.get(f.storageKey), mime: f.mimeType };
  } catch {
    return null;
  }
}

const pdfImage = (f: { data: Buffer; mime: string } | null) => (f && /^image\/(png|jpeg)$/.test(f.mime) ? f.data : null);

/** Render a letter. Drafts carry no signature, stamp or number. */
export async function buildLetterPdf(
  trx: Trx,
  letter: any,
  opts: {
    draft: boolean;
    memoNumber?: string | null;
    letterDate: string;
    verifyCode?: string | null;
    signerName?: string;
    signerTitle?: string;
    mark?: 'SAMPLE';
  },
) {
  const bank = await trx('banks').where('id', letter.bankId).first('name', 'primary_color', 'accent_color', 'logo_file_id');
  const who = await signerIdentity(trx, letter.signerId, letter.language);
  const p = who.profile;
  const letterhead = pdfImage(await fileBytes(trx, p?.letterheadFileId));
  const input: LetterPdfInput = {
    draft: opts.draft,
    mark: opts.mark ?? null,
    language: letter.language,
    bank: { name: bank.name, primaryColor: bank.primaryColor, accentColor: bank.accentColor, logo: pdfImage(await fileBytes(trx, bank.logoFileId)) },
    unitName: who.unitName,
    letterhead: letterhead ? { image: letterhead, top: p.letterheadTop } : null,
    memoNumber: opts.memoNumber ?? null,
    letterDate: opts.letterDate,
    theirRef: letter.theirRef,
    recipientName: letter.recipientName,
    recipientTitle: letter.recipientTitle,
    recipientOrg: letter.recipientOrg,
    recipientAddress: letter.recipientAddress,
    subject: letter.subject,
    body: letter.body,
    cc: letter.cc,
    enclosures: letter.enclosures,
    closing: (letter.language === 'am' ? p?.closingAm : p?.closingEn) || (letter.language === 'am' ? 'ከሰላምታ ጋር' : 'Yours sincerely,'),
    signerName: opts.signerName ?? who.name,
    signerTitle: opts.signerTitle ?? who.title,
    signature: opts.draft ? null : pdfImage(await fileBytes(trx, p?.signatureFileId)),
    stamp: opts.draft ? null : pdfImage(await fileBytes(trx, p?.stampFileId)),
    verify: opts.verifyCode ? { code: opts.verifyCode, url: publicUrl(`/v/${opts.verifyCode}`) } : null,
  };
  return renderLetterPdf(input);
}

export const memoFormatOf = (p: any) => p?.memoFormat || DEFAULT_MEMO_FORMAT;

// ---- Short-lived links for opening a PDF in the phone's browser or viewer ----

export type FileClaims = { typ: 'letterfile'; sub: string; bid: string; lid?: string; sample?: boolean };

export const signFileLink = (c: Omit<FileClaims, 'typ'>) => jwt.sign({ ...c, typ: 'letterfile' }, config.JWT_ACCESS_SECRET, { expiresIn: '5m' });

export function verifyFileLink(token: string): FileClaims {
  try {
    const c = jwt.verify(token, config.JWT_ACCESS_SECRET) as any;
    if (c.typ !== 'letterfile') throw new Error('wrong');
    return c;
  } catch {
    throw new AppError('UNAUTHORIZED', 'This link has expired. Open the letter again from the app.');
  }
}
