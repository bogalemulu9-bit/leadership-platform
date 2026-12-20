// Model: the user guide. Pages with a screenshot and numbered steps that show people how the system works.
// Every organisation starts with the standard guide (guide.defaults.ts). The Super Admin, or the organisation admin,
// adds, changes, deletes and reorders pages, replaces pictures, and chooses which positions see each page.
// A person sees the active pages of the modules their organisation uses, for their position.
import { randomUUID } from 'node:crypto';
import type { Request } from 'express';
import { withCtx, type Ctx, type Trx } from '../../db/knex';
import { audit } from '../../lib/audit';
import { enabledModules } from '../../lib/bank';
import { AppError, notFound } from '../../lib/errors';
import { storage } from '../../lib/storage';
import type { AuthUser } from '../../middleware/auth';
import { publicUrl } from '../letters/letters.service';
import { STANDARD_GUIDE } from './guide.defaults';

/** Pictures are served at /guide-images/<name> (standard ones) or /guide-images/u/<bank>/<random>.<ext> (uploaded ones). */
export const imageUrl = (image: string | null) => {
  if (!image) return null;
  if (image.startsWith('std:')) return publicUrl(`/guide-images/${image.slice(4)}`);
  if (image.startsWith('file:')) return publicUrl(`/guide-images/u/${image.slice(5)}`);
  return null;
};

const out = (p: any) => ({
  id: p.id as string,
  stdKey: (p.stdKey ?? null) as string | null,
  moduleKey: (p.moduleKey ?? null) as string | null,
  title: p.title as string,
  description: (p.description ?? null) as string | null,
  steps: (p.steps ?? []) as string[],
  image: (p.image ?? null) as string | null,
  imageUrl: imageUrl(p.image),
  roleKeys: (p.roleKeys ?? []) as string[],
  active: p.active as boolean,
  sortOrder: p.sortOrder as number,
});

async function seed(trx: Trx, bankId: string) {
  await trx('guide_pages').insert(
    STANDARD_GUIDE.map((g, i) => ({
      bank_id: bankId,
      std_key: g.key,
      module_key: g.module,
      title: g.title,
      description: g.description,
      steps: g.steps,
      image: g.image ? `std:${g.image}` : null,
      role_keys: g.roles ?? [],
      sort_order: (i + 1) * 10,
    })),
  );
}

/** All pages of an organisation; the standard guide is added the first time. */
export async function pagesOf(trx: Trx, bankId: string) {
  const state = await trx('guide_state').where('bank_id', bankId).first();
  if (!state) {
    await trx('guide_state').insert({ bank_id: bankId }).onConflict('bank_id').ignore();
    if (!(await trx('guide_pages').where('bank_id', bankId).first('id'))) await seed(trx, bankId);
  }
  return (await trx('guide_pages').where('bank_id', bankId).orderBy(['sort_order', 'title'])).map(out);
}

/** Database work for GET /guide: the pages this person sees, grouped by module in the app. */
export const forMe = (ctx: Ctx, me: AuthUser) =>
  withCtx(ctx, async (trx) => {
    const modules = new Set<string>(await enabledModules(trx, me.bankId!));
    const pages = (await pagesOf(trx, me.bankId!)).filter(
      (p) => p.active && (!p.moduleKey || modules.has(p.moduleKey)) && (!p.roleKeys.length || p.roleKeys.includes(me.role)),
    );
    return pages.map(({ roleKeys: _r, active: _a, image: _i, ...p }) => p);
  });

/** Database work for the setup screen (Super Admin or organisation admin): every page, with who sees it. */
export const getSetup = (ctx: Ctx, bankId: string) =>
  withCtx(ctx, async (trx) => ({ pages: await pagesOf(trx, bankId), standardCount: STANDARD_GUIDE.length }));

export interface PageInput {
  moduleKey?: string | null | undefined;
  title: string;
  description?: string | null | undefined;
  steps?: string[] | undefined;
  image?: string | null | undefined;
  roleKeys?: string[] | undefined;
  active?: boolean | undefined;
}

function checkImage(bankId: string, image: string | null | undefined) {
  if (image === undefined || image === null) return;
  if (image.startsWith('std:') && STANDARD_GUIDE.some((g) => g.image === image.slice(4))) return;
  if (image.startsWith(`file:${bankId}/`)) return;
  throw new AppError('VALIDATION_ERROR', 'Upload the picture again', { image: 'Not found' });
}

export const addPage = (ctx: Ctx, bankId: string, b: PageInput, req?: Request) =>
  withCtx(ctx, async (trx) => {
    await pagesOf(trx, bankId);
    checkImage(bankId, b.image);
    const max = await trx('guide_pages').where('bank_id', bankId).max('sort_order as m').first();
    const [p] = await trx('guide_pages')
      .insert({
        bank_id: bankId,
        module_key: b.moduleKey ?? null,
        title: b.title,
        description: b.description ?? null,
        steps: (b.steps ?? []).map((s) => s.trim()).filter(Boolean),
        image: b.image ?? null,
        role_keys: b.roleKeys ?? [],
        active: b.active ?? true,
        sort_order: Number(max?.m ?? 0) + 10,
      })
      .returning('*');
    await audit(trx, ctx, 'create', 'guide_pages', p.id, { after: { title: b.title }, req, bankId });
    return out(p);
  });

export const updatePage = (ctx: Ctx, bankId: string, id: string, b: Partial<PageInput>, req?: Request) =>
  withCtx(ctx, async (trx) => {
    const p = await trx('guide_pages').where({ id, bank_id: bankId }).first();
    if (!p) throw notFound('Page');
    checkImage(bankId, b.image);
    const patch: Record<string, unknown> = {};
    if (b.moduleKey !== undefined) patch.module_key = b.moduleKey;
    if (b.title !== undefined) patch.title = b.title;
    if (b.description !== undefined) patch.description = b.description;
    if (b.steps !== undefined) patch.steps = b.steps.map((s) => s.trim()).filter(Boolean);
    if (b.image !== undefined) patch.image = b.image;
    if (b.roleKeys !== undefined) patch.role_keys = b.roleKeys;
    if (b.active !== undefined) patch.active = b.active;
    const [r] = await trx('guide_pages')
      .where('id', id)
      .update({ ...patch, updated_at: trx.fn.now() })
      .returning('*');
    await audit(trx, ctx, 'update', 'guide_pages', id, { after: { fields: Object.keys(patch) }, req, bankId });
    return out(r);
  });

export const removePage = (ctx: Ctx, bankId: string, id: string, req?: Request) =>
  withCtx(ctx, async (trx) => {
    const p = await trx('guide_pages').where({ id, bank_id: bankId }).first('title');
    if (!p) throw notFound('Page');
    await trx('guide_pages').where('id', id).del();
    await audit(trx, ctx, 'delete', 'guide_pages', id, { before: { title: p.title }, req, bankId });
    return { ok: true };
  });

/** Put the pages in this order. */
export const reorder = (ctx: Ctx, bankId: string, ids: string[]) =>
  withCtx(ctx, async (trx) => {
    for (const [i, id] of ids.entries())
      await trx('guide_pages')
        .where({ id, bank_id: bankId })
        .update({ sort_order: (i + 1) * 10 });
    return { ok: true };
  });

/** Back to the standard guide: every page is replaced by the standard ones. */
export const resetToStandard = (ctx: Ctx, bankId: string, req?: Request) =>
  withCtx(ctx, async (trx) => {
    await trx('guide_pages').where('bank_id', bankId).del();
    await trx('guide_state').insert({ bank_id: bankId }).onConflict('bank_id').ignore();
    await seed(trx, bankId);
    await audit(trx, ctx, 'reset', 'guide_pages', bankId, { req, bankId });
    return (await trx('guide_pages').where('bank_id', bankId).orderBy('sort_order')).map(out);
  });

/** Add the standard pages this organisation does not have (for example after an update that brings new ones). */
export const addMissingStandard = (ctx: Ctx, bankId: string, req?: Request) =>
  withCtx(ctx, async (trx) => {
    const have = new Set((await pagesOf(trx, bankId)).map((p) => p.stdKey).filter(Boolean));
    const missing = STANDARD_GUIDE.filter((g) => !have.has(g.key));
    if (missing.length) {
      const max = await trx('guide_pages').where('bank_id', bankId).max('sort_order as m').first();
      await trx('guide_pages').insert(
        missing.map((g, i) => ({
          bank_id: bankId,
          std_key: g.key,
          module_key: g.module,
          title: g.title,
          description: g.description,
          steps: g.steps,
          image: g.image ? `std:${g.image}` : null,
          role_keys: g.roles ?? [],
          sort_order: Number(max?.m ?? 0) + (i + 1) * 10,
        })),
      );
    }
    await audit(trx, ctx, 'update', 'guide_pages', bankId, { after: { added: missing.length }, req, bankId });
    return { added: missing.length };
  });

const IMAGE_TYPES: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };
/** Keep an uploaded picture for a page; returns the value to put in the page's image. */
export async function saveImage(bankId: string, file: { buffer: Buffer; mimetype: string } | undefined) {
  const ext = file ? IMAGE_TYPES[file.mimetype] : undefined;
  if (!file || !ext) throw new AppError('VALIDATION_ERROR', 'Choose a PNG, JPG or WEBP picture', { file: 'Not a picture' });
  if (file.buffer.length > 5 * 1024 * 1024) throw new AppError('VALIDATION_ERROR', 'The picture is larger than 5 MB', { file: 'Too large' });
  const key = `${bankId}/${randomUUID()}.${ext}`;
  await storage.put(`guide/${key}`, file.buffer);
  return { image: `file:${key}`, imageUrl: imageUrl(`file:${key}`) };
}
