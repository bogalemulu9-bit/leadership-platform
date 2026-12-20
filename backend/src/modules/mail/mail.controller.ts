// Controller: handles each mail request, using the model and the view.
import * as model from './mail.model';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { signDownload } from '../../lib/downloads';
import { AppError, forbidden } from '../../lib/errors';
import { parse, uuid } from '../../lib/validate';
import { publicUrl } from '../letters/letters.service';
import { findSentFolder, verifySmtp, withImap, type MailSettings } from './mail-client.service';
import { FOLDERS } from './mail.model';
import { accountSchema, draftPatchSchema, draftSchema } from './mail.schema';
import { accountDto, draftDto } from './mail.view';

export const notAssistant = (req: any) => {
  if (req.user.role === 'assistant') throw forbidden('Assistants write drafts; the person they assist sends them');
};
/** GET /mail/account */
export const getAccount = async (req: Request, res: Response) => {
  const data = await model.getAccount(req.ctx!, req.user!);
  res.json({ data });
};

/** PUT /mail/account: Connect: both IMAP and SMTP are tried before anything is saved. */
export const setAccount = async (req: Request, res: Response) => {
  notAssistant(req);
  const body = parse(accountSchema, req.body);
  const settings: MailSettings = {
    imapHost: body.imapHost,
    imapPort: body.imapPort,
    imapSecure: body.imapSecure,
    smtpHost: body.smtpHost,
    smtpPort: body.smtpPort,
    smtpSecure: body.smtpSecure,
    username: body.username || body.emailAddress,
    allowSelfSigned: body.allowSelfSigned,
  };
  settings.sentFolder = await withImap(settings, body.password, (c) => findSentFolder(c));
  await verifySmtp(settings, body.password);
  const row = await model.setAccount(req.ctx!, req.user!, req, body, settings);
  res.json({ data: accountDto(row) });
};

/** DELETE /mail/account */
export const removeAccount = async (req: Request, res: Response) => {
  await model.removeAccount(req.ctx!, req.user!, req);
  res.status(204).end();
};

/** GET /mail/messages: GET /mail/messages */
export const listMessages = async (req: Request, res: Response) => {
  notAssistant(req);
  const q = parse(
    z.object({ folder: z.enum(FOLDERS).default('inbox'), refresh: z.enum(['0', '1']).default('0'), q: z.string().trim().max(100).optional() }),
    req.query,
  );
  const data = await model.listMessages(req.ctx!, req.user!, q);
  res.json({ data });
};

/** GET /mail/messages/:id */
export const getMessage = async (req: Request, res: Response) => {
  notAssistant(req);
  const id = parse(uuid, req.params.id);
  const data = await model.getMessage(req.ctx!, req.user!, id);
  res.json({ data });
};

/** POST /mail/messages/:id/attachments/:index/link: A five-minute link to open one attachment in the browser or phone viewer. */
export const messagesAttachmentsLink = async (req: Request, res: Response) => {
  notAssistant(req);
  const id = parse(uuid, req.params.id);
  const index = parse(z.coerce.number().int().min(0).max(200), req.params.index);
  await model.messagesAttachmentsLink(req.ctx!, req.user!, id);
  const token = signDownload({ sub: req.user!.id, bid: req.user!.bankId!, what: 'mail-attachment', arg: `${id}:${index}` });
  res.json({ data: { url: publicUrl(`/api/v1/public/download/${token}`) } });
};

/** GET /mail/drafts */
export const getDrafts = async (req: Request, res: Response) => {
  const items = await model.getDrafts(req.ctx!, req.user!);
  res.json({ items: items.map(draftDto) });
};

/** POST /mail/drafts */
export const drafts = async (req: Request, res: Response) => {
  const body = parse(draftSchema, req.body);
  const row = await model.drafts(req.ctx!, req.user!, body);
  res.status(201).json({ data: draftDto(row) });
};

/** PATCH /mail/drafts/:id */
export const updateDrafts = async (req: Request, res: Response) => {
  const id = parse(uuid, req.params.id);
  const body = parse(draftPatchSchema, req.body);
  const row = await model.updateDrafts(req.ctx!, req.user!, id, body);
  res.json({ data: draftDto(row) });
};

/** POST /mail/drafts/:id/submit: Assistant: send the draft to the mailbox owner for review. */
export const draftsSubmit = async (req: Request, res: Response) => {
  const id = parse(uuid, req.params.id);
  await model.draftsSubmit(req.ctx!, req.user!, id);
  res.json({ data: { ok: true } });
};

/** POST /mail/drafts/:id/send: Owner only: send over SMTP and save to Sent. */
export const draftsSend = async (req: Request, res: Response) => {
  notAssistant(req);
  const id = parse(uuid, req.params.id);
  const result = await model.draftsSend(req.ctx!, req.user!, req, id);
  if (!result.ok) throw new AppError('VALIDATION_ERROR', `The email was not sent: ${result.error}. It is kept in your drafts.`);
  res.json({ data: result });
};

/** DELETE /mail/drafts/:id */
export const removeDrafts = async (req: Request, res: Response) => {
  const id = parse(uuid, req.params.id);
  await model.removeDrafts(req.ctx!, req.user!, id);
  res.status(204).end();
};
