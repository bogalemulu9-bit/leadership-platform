// Model: data access for download-public (queries, columns, types). No HTTP here.
import type { DownloadClaims } from '../../lib/downloads';
import { withCtx, type Ctx } from '../../db/knex';
import { fileFor } from '../approvals/approvals.model';
import { registerXlsx } from '../assets/assets.model';
import { reportXlsx as casesXlsxOf } from '../complaints/complaints.model';
import { fileFor as documentFileFor } from '../documents/documents.model';
import { overviewXlsx, receiptFor } from '../budget/budget.model';
import { attachmentFor } from '../mail/mail.model';
import { buildOnboardingTemplate } from '../onboarding/onboarding.view';
import { buildTemplate, Kind } from './uploads.model';

/** The active user a download link was made for. */
export const activeUserForLink = (ctx: Ctx, c: DownloadClaims) =>
  withCtx(ctx, (trx) => trx('users').where({ id: c.sub, status: 'active' }).first('id', 'bank_id', 'role_key', 'org_unit_id'));

/** The weekly KPI or watchlist Excel template, filled with the person’s branches. */
export const uploadTemplate = (ctx: Ctx, user: any, c: DownloadClaims) =>
  withCtx(ctx, (trx) => buildTemplate(trx, { id: user.id, bankId: user.bankId, role: user.roleKey, unitId: user.orgUnitId }, c.arg as Kind));

/** The onboarding Excel template. */
export const onboardingTemplate = (ctx: Ctx, user: any) => withCtx(ctx, (trx) => buildOnboardingTemplate(trx, user.bankId));

/** A file the person owns. */
export const ownFile = (ctx: Ctx, c: DownloadClaims, user: any) =>
  withCtx(ctx, (trx) => trx('files').where({ id: c.arg, owner_id: user.id }).first('storage_key', 'file_name', 'mime_type'));

/** A file attached to an approval request the person can see. */
export const approvalFile = (ctx: Ctx, user: any, c: DownloadClaims) =>
  withCtx(ctx, (trx) => fileFor(trx, { id: user.id, bankId: user.bankId, role: user.roleKey, unitId: user.orgUnitId } as any, c.arg!));

const meOf = (user: any) => ({ id: user.id, bankId: user.bankId, role: user.roleKey, unitId: user.orgUnitId }) as any;
/** A receipt of an expense the person can see. */
export const expenseReceipt = (ctx: Ctx, user: any, c: DownloadClaims) => withCtx(ctx, (trx) => receiptFor(trx, meOf(user), c.arg!));
/** Complaints and incidents of an office over a period, as Excel. */
export const casesXlsx = (ctx: Ctx, user: any, c: DownloadClaims) => casesXlsxOf(ctx, meOf(user), c.arg ?? '');
/** A version of a document the person may see. */
export const documentFile = (ctx: Ctx, user: any, c: DownloadClaims) => withCtx(ctx, (trx) => documentFileFor(trx, meOf(user), c.arg!));
/** The asset register of an office as Excel. */
export const assetsXlsx = (ctx: Ctx, user: any, c: DownloadClaims) => registerXlsx(ctx, meOf(user), c.arg ?? '');
/** The budget page as Excel. */
export const budgetXlsx = (ctx: Ctx, user: any, c: DownloadClaims) => overviewXlsx(ctx, meOf(user), c.arg ?? '');

/** An attachment from the person’s mailbox. */
export const mailAttachment = (ctx: Ctx, user: any, c: DownloadClaims) => withCtx(ctx, (trx) => attachmentFor(trx, user.id, c.arg!));
