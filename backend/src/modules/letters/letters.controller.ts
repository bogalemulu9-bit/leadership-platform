// Controller: handles each letters request, using the model and the view.
import * as model from './letters.model';
import type { Request, Response } from 'express';
import crypto from 'node:crypto';
import { z } from 'zod';
import { AppError, notFound } from '../../lib/errors';
import { decodeImage, downscale, encodePng, removePaper } from '../../lib/images';
import { storage } from '../../lib/storage';
import { verifyStepUp } from '../../lib/tokens';
import { parse, uuid } from '../../lib/validate';
import { createSchema, kindSchema, opt, updateSchema } from './letters.schema';
import { publicUrl, signFileLink, type ImageKind } from './letters.service';

// ---------------- Letters ----------------

/** GET / */
export const getLetterProfile = async (req: Request, res: Response) => {
  res.json({ data: await model.letterProfile(req.ctx!, req.user!) });
};

/** PUT / */
export const replace = async (req: Request, res: Response) => {
  const body = parse(
    z.object({
      nameOnLetter: opt(120),
      titleOnLetter: opt(160),
      titleOnLetterAm: opt(160),
      memoPrefix: z
        .string()
        .trim()
        .max(40)
        .regex(/^[\p{L}\p{N}\/\-. ]*$/u, 'Use letters, numbers, / - and . only')
        .optional(),
      memoFormat: z
        .string()
        .trim()
        .max(60)
        .refine((s) => s.includes('{SEQ}'), 'The format must include {SEQ}')
        .optional(),
      closingEn: z.string().trim().min(1).max(80).optional(),
      closingAm: z.string().trim().min(1).max(80).optional(),
      letterheadTop: z.number().int().min(60).max(300).optional(),
      nextNumber: z.number().int().min(1).max(99999).optional(),
    }),
    req.body,
  );
  const data = await model.replace(req.ctx!, req.user!, req, body);
  res.json({ data });
};

/** POST /images/:kind: Upload a signature, stamp or letterhead. Photos of ink on paper are cleaned: paper made transparent, cropped to the ink. */
export const images = async (req: Request, res: Response) => {
  const kind: ImageKind = parse(kindSchema, req.params.kind);
  const q = parse(z.object({ clean: z.enum(['true', 'false']).default('true') }), req.query);
  const file = req.file;
  if (!file) throw new AppError('VALIDATION_ERROR', 'Choose a picture', { file: 'Required' });
  if (!/^image\/(png|jpeg)$/.test(file.mimetype)) throw new AppError('VALIDATION_ERROR', 'Use a PNG or JPG picture', { file: 'PNG or JPG only' });

  let out: Buffer;
  let mime = file.mimetype;
  if (kind === 'letterhead') {
    // Full A4 page picture; kept as it is (PNG or JPG), but must be readable.
    decodeImage(file.buffer, file.mimetype);
    out = file.buffer;
  } else {
    const img = downscale(decodeImage(file.buffer, file.mimetype), kind === 'stamp' ? 700 : 1000);
    out = encodePng(q.clean === 'true' ? removePaper(img) : img);
    mime = 'image/png';
  }

  const id = crypto.randomUUID();
  const key = `${req.user!.bankId}/signers/${req.user!.id}/${kind}-${id}.${mime === 'image/png' ? 'png' : 'jpg'}`;
  await storage.put(key, out);
  const data = await model.images(req.ctx!, req.user!, req, id, key, kind, mime, out).catch(async (err) => {
    await storage.remove(key);
    throw err;
  });
  res.status(201).json({ data });
};

/** DELETE /images/:kind */
export const removeImages = async (req: Request, res: Response) => {
  const kind: ImageKind = parse(kindSchema, req.params.kind);
  const data = await model.removeImages(req.ctx!, req.user!, req, kind);
  res.json({ data });
};

/** GET /images/:kind: Only the owner can see their own signature and stamp. */
export const getImages = async (req: Request, res: Response) => {
  const kind: ImageKind = parse(kindSchema, req.params.kind);
  const f = await model.getImages(req.ctx!, req.user!, kind);
  if (!f) throw notFound('Picture');
  res.setHeader('Content-Type', f.mimeType);
  res.setHeader('Cache-Control', 'private, no-store');
  res.send(await storage.get(f.storageKey));
};

/** POST /sample-link: A sample letter with the real signature and stamp, marked SAMPLE, to check placement. */
export const sampleLink = async (req: Request, res: Response) => {
  const token = signFileLink({ sub: req.user!.id, bid: req.user!.bankId!, sample: true });
  res.json({ data: { url: publicUrl(`/api/v1/public/letter-file/${token}`) } });
};

/** GET /letters/signers */
export const getSigners = async (req: Request, res: Response) => {
  const items = await model.getSigners(req.ctx!, req.user!);
  res.json({ items });
};

/** GET /letters */
export const list = async (req: Request, res: Response) => {
  const q = parse(z.object({ box: z.enum(['waiting', 'drafts', 'signed', 'all']).default('waiting') }), req.query);
  const me = req.user!.id;
  const items = await model.list(req.ctx!, me, q);
  res.json({ items });
};

/** POST /letters */
export const create = async (req: Request, res: Response) => {
  const body = parse(createSchema, req.body);
  const row = await model.create(req.ctx!, req.user!, req, body);
  res.status(201).json({ data: row });
};

/** GET /letters/:id */
export const get = async (req: Request, res: Response) => {
  const id = parse(uuid, req.params.id);
  const me = req.user!.id;
  const data = await model.get(req.ctx!, id, me);
  res.json({ data });
};

/** PATCH /letters/:id */
export const update = async (req: Request, res: Response) => {
  const id = parse(uuid, req.params.id);
  const body = parse(updateSchema, req.body);
  const me = req.user!.id;
  const row = await model.update(req.ctx!, req.user!, req, id, me, body);
  res.json({ data: row });
};

/** POST /letters/:id/submit */
export const submit = async (req: Request, res: Response) => {
  const id = parse(uuid, req.params.id);
  const body = parse(z.object({ note: opt(2000) }), req.body ?? {});
  const me = req.user!.id;
  await model.submit(req.ctx!, req.user!, id, me, body);
  res.json({ data: { ok: true } });
};

/** POST /letters/:id/request-changes */
export const requestChanges = async (req: Request, res: Response) => {
  const id = parse(uuid, req.params.id);
  const body = parse(z.object({ comment: z.string().trim().min(2, 'Say what to change').max(4000) }), req.body);
  const me = req.user!.id;
  await model.requestChanges(req.ctx!, id, me, body);
  res.json({ data: { ok: true } });
};

/** POST /letters/:id/comments */
export const comments = async (req: Request, res: Response) => {
  const id = parse(uuid, req.params.id);
  const body = parse(z.object({ body: z.string().trim().min(1, 'Write a comment').max(4000) }), req.body);
  const me = req.user!.id;
  const row = await model.comments(req.ctx!, id, me, body);
  res.status(201).json({ data: row });
};

/** POST /letters/:id/sign: Sign: PIN-confirmed. Gives the next memo number, adds signature and stamp, stores the final PDF. */
export const sign = async (req: Request, res: Response) => {
  const id = parse(uuid, req.params.id);
  const body = parse(z.object({ stepUpToken: z.string().optional() }), req.body ?? {});
  verifyStepUp(body.stepUpToken ?? req.get('x-step-up') ?? undefined, req.user!.id);
  const data = await model.signLetter(req.ctx!, req.user!, req, id);
  res.json({ data });
};

/** POST /letters/:id/withdraw */
export const withdraw = async (req: Request, res: Response) => {
  const id = parse(uuid, req.params.id);
  const body = parse(z.object({ stepUpToken: z.string().optional(), reason: opt(500) }), req.body ?? {});
  verifyStepUp(body.stepUpToken ?? req.get('x-step-up') ?? undefined, req.user!.id);
  const me = req.user!.id;
  await model.withdraw(req.ctx!, req, id, me, body);
  res.json({ data: { ok: true } });
};

/** DELETE /letters/:id */
export const remove = async (req: Request, res: Response) => {
  const id = parse(uuid, req.params.id);
  await model.remove(req.ctx!, req.user!, req, id);
  res.status(204).end();
};

/** POST /letters/:id/copy: Start a new draft from any letter (e.g. same letter to another branch). */
export const copy = async (req: Request, res: Response) => {
  const id = parse(uuid, req.params.id);
  const row = await model.copy(req.ctx!, req.user!, id);
  res.status(201).json({ data: row });
};

/** POST /letters/:id/pdf-link: A 5-minute link to open the PDF in the phone's viewer. Unsigned letters open as a DRAFT preview. */
export const pdfLink = async (req: Request, res: Response) => {
  const id = parse(uuid, req.params.id);
  await model.pdfLink(req.ctx!, req.user!, id);
  const token = signFileLink({ sub: req.user!.id, bid: req.user!.bankId!, lid: id });
  res.json({ data: { url: publicUrl(`/api/v1/public/letter-file/${token}`) } });
};

// ---------------- Share links ----------------
/** POST /letters/:id/shares */
export const shares = async (req: Request, res: Response) => {
  const id = parse(uuid, req.params.id);
  const body = parse(z.object({ days: z.union([z.literal(7), z.literal(30), z.literal(90), z.literal(0)]).default(30) }), req.body ?? {});
  const data = await model.shares(req.ctx!, req.user!, req, id, body);
  res.status(201).json({ data });
};

/** DELETE /letters/:id/shares/:shareId */
export const removeShares = async (req: Request, res: Response) => {
  const id = parse(uuid, req.params.id);
  const shareId = parse(uuid, req.params.shareId);
  await model.removeShares(req.ctx!, req.user!, req, id, shareId);
  res.status(204).end();
};
