// Model: the knowledge base. Questions and answers, how-to guides and lessons learned, written by staff and read by
// everyone in the organisation. When the organisation wants it, a staff member's article is checked by a head above
// them or the admin before it is published. Readers say whether an article helped.
import { DEFAULT_KB_SETTINGS, DEFAULT_KB_TOPICS, type KbKind, type KbSettings, type KbStatus } from '@blp/shared';
import type { Request } from 'express';
import { withCtx, type Ctx, type Trx } from '../../db/knex';
import { removeItem } from '../../lib/listItems';
import { audit } from '../../lib/audit';
import { AppError, forbidden, notFound } from '../../lib/errors';
import { type Unit, unitsOf, visibleUnits } from '../../lib/orgUnits';
import type { AuthUser } from '../../middleware/auth';
import { notify } from '../notifications/notifications.model';
import { HEADS } from '../people/people.model';

type Me = AuthUser;

/* ---------------- settings and topics ---------------- */

export async function settingsOf(trx: Trx, bankId: string): Promise<KbSettings> {
  const r = await trx('kb_settings').where('bank_id', bankId).first();
  return r ? { writeBy: r.writeBy, reviewRequired: r.reviewRequired } : { ...DEFAULT_KB_SETTINGS };
}

export async function topicsOf(trx: Trx, bankId: string) {
  let rows = await trx('kb_topics').where('bank_id', bankId).orderBy(['sort_order', 'name']);
  if (!rows.length) {
    await trx('kb_topics').insert(DEFAULT_KB_TOPICS.map((t, i) => ({ bank_id: bankId, name: t.name, description: t.description || null, sort_order: i })));
    rows = await trx('kb_topics').where('bank_id', bankId).orderBy(['sort_order', 'name']);
  }
  return rows
    .filter((r: any) => !r.archivedAt)
    .map((r: any) => ({ id: r.id as string, name: r.name as string, description: (r.description ?? null) as string | null, active: r.active as boolean }));
}

export const getSetup = (ctx: Ctx, bankId: string) =>
  withCtx(ctx, async (trx) => ({ settings: await settingsOf(trx, bankId), topics: await topicsOf(trx, bankId) }));

export const saveSettings = (ctx: Ctx, bankId: string, b: KbSettings, req?: Request) =>
  withCtx(ctx, async (trx) => {
    const before = await settingsOf(trx, bankId);
    const row = { write_by: b.writeBy, review_required: b.reviewRequired, updated_at: trx.fn.now() };
    await trx('kb_settings')
      .insert({ bank_id: bankId, ...row })
      .onConflict('bank_id')
      .merge(row);
    await audit(trx, ctx, 'update', 'kb_settings', bankId, { before, after: b, req, bankId });
    return settingsOf(trx, bankId);
  });

export const saveTopics = (
  ctx: Ctx,
  bankId: string,
  all: { id?: string | undefined; name: string; description?: string | null | undefined; active: boolean; remove?: boolean | undefined }[],
  req?: Request,
) =>
  withCtx(ctx, async (trx) => {
    await topicsOf(trx, bankId);
    for (const t of all.filter((t) => t.id && t.remove)) await removeItem(trx, 'kb_topics', bankId, t.id!, [['kb_articles', 'topic_id']]);
    const items = all.filter((t) => !t.remove);
    const names = items.map((i) => i.name.trim().toLowerCase());
    if (new Set(names).size !== names.length) throw new AppError('VALIDATION_ERROR', 'Two topics have the same name', { items: 'Duplicate' });
    for (const [i, t] of items.entries()) {
      const row = { name: t.name.trim(), description: t.description ?? null, active: t.active, sort_order: i };
      if (t.id) {
        const n = await trx('kb_topics').where({ id: t.id, bank_id: bankId }).whereNull('archived_at').update(row);
        if (!n) throw notFound('Topic');
      } else await trx('kb_topics').insert({ bank_id: bankId, ...row });
    }
    await audit(trx, ctx, 'update', 'kb_topics', bankId, { after: { count: items.length }, req, bankId });
    return topicsOf(trx, bankId);
  });

/* ---------------- who writes and who reviews ---------------- */

const isHead = (me: Me) => HEADS.includes(me.role as any);
function canWrite(me: Me, s: KbSettings) {
  if (me.role === 'bank_admin') return true;
  if (s.writeBy === 'admin') return false;
  return s.writeBy === 'everyone' || isHead(me);
}
/** Reviewers of an article: the admin, and heads whose part of the structure includes the author's office. */
function canReview(me: Me, a: any, units: Unit[]) {
  if (a.authorId === me.id && me.role !== 'bank_admin') return false;
  if (me.role === 'bank_admin') return true;
  return !!a.orgUnitId && visibleUnits(me, units).some((u) => u.id === a.orgUnitId);
}
/** Does this person's article go straight to published? */
const publishesDirectly = (me: Me, s: KbSettings) => !s.reviewRequired || me.role === 'bank_admin' || isHead(me);

/* ---------------- articles ---------------- */

const base = (trx: Trx) =>
  trx('kb_articles as a')
    .join('kb_topics as t', 't.id', 'a.topic_id')
    .join('users as u', 'u.id', 'a.author_id')
    .select('a.*', 't.name as topic_name', 'u.full_name as author_name');

const summaryOut = (a: any) => ({
  id: a.id,
  title: a.title,
  kind: a.kind as KbKind,
  topic: a.topicName,
  topicId: a.topicId,
  status: a.status as KbStatus,
  author: a.authorName,
  excerpt: String(a.body).replace(/\s+/g, ' ').slice(0, 140),
  tags: a.tags ?? [],
  views: a.views,
  helpful: a.helpful,
  notHelpful: a.notHelpful,
  updatedAt: a.updatedAt,
  publishedAt: a.publishedAt,
});

export interface ListQuery {
  box?: 'library' | 'mine' | 'review' | undefined;
  topicId?: string | undefined;
  kind?: KbKind | undefined;
  q?: string | undefined;
  sort?: 'new' | 'helpful' | undefined;
}

/** Database work for GET /knowledge: published articles, my own, or those waiting for my review. */
export const list = (ctx: Ctx, me: Me, q: ListQuery) =>
  withCtx(ctx, async (trx) => {
    const s = await settingsOf(trx, me.bankId!);
    const units = await unitsOf(trx, me.bankId!);
    const box = q.box ?? 'library';
    const x = base(trx).where('a.bank_id', me.bankId).limit(300);
    if (box === 'library') x.where('a.status', 'published');
    if (box === 'mine') x.where('a.author_id', me.id).whereNot('a.status', 'archived');
    if (box === 'review') x.where('a.status', 'review');
    if (q.topicId) x.where('a.topic_id', q.topicId);
    if (q.kind) x.where('a.kind', q.kind);
    if (q.q?.trim()) {
      // Every word must be found in the title, text or tags.
      for (const w of q.q.trim().toLowerCase().split(/\s+/).slice(0, 6)) {
        const t = `%${w}%`;
        x.where((w2) =>
          w2
            .whereRaw('lower(a.title) LIKE ?', [t])
            .orWhereRaw('lower(a.body) LIKE ?', [t])
            .orWhereRaw('EXISTS (SELECT 1 FROM unnest(a.tags) g WHERE lower(g) LIKE ?)', [t]),
        );
      }
    }
    if (q.sort === 'helpful') x.orderByRaw('(a.helpful - a.not_helpful) DESC, a.views DESC');
    else
      x.orderBy([
        { column: 'a.published_at', order: 'desc', nulls: 'last' },
        { column: 'a.updated_at', order: 'desc' },
      ]);
    let rows = await x;
    if (box === 'review') rows = rows.filter((a: any) => canReview(me, a, units));
    return { items: rows.map(summaryOut), canWrite: canWrite(me, s), canReview: me.role === 'bank_admin' || visibleUnits(me, units).length > 0 };
  });

/** For Today: articles waiting for my review. */
export async function toReview(trx: Trx, me: Me) {
  const units = await unitsOf(trx, me.bankId!);
  if (me.role !== 'bank_admin' && !visibleUnits(me, units).length) return null;
  const rows = (await base(trx).where({ 'a.bank_id': me.bankId, 'a.status': 'review' }).orderBy('a.updated_at')).filter((a: any) => canReview(me, a, units));
  return rows.length ? { count: rows.length, items: rows.slice(0, 5).map(summaryOut) } : null;
}

/** Database work for GET /knowledge/:id. A reader's first visit counts as a view. */
export const get = (ctx: Ctx, me: Me, id: string) =>
  withCtx(ctx, async (trx) => {
    const a = await base(trx).where({ 'a.id': id, 'a.bank_id': me.bankId }).first();
    if (!a) throw notFound('Article');
    const units = await unitsOf(trx, me.bankId!);
    const reviewer = canReview(me, a, units);
    const mine = a.authorId === me.id;
    if (a.status !== 'published' && !mine && !reviewer && !(a.status === 'archived' && me.role === 'bank_admin')) throw notFound('Article');
    if (a.status === 'published' && !mine) {
      const r = await trx('kb_views')
        .insert({ bank_id: me.bankId, article_id: id, user_id: me.id })
        .onConflict(['article_id', 'user_id'])
        .ignore()
        .returning('article_id');
      if (r.length) await trx('kb_articles').where('id', id).increment('views', 1);
    }
    const fb = await trx('kb_feedback').where({ article_id: id, user_id: me.id }).first('helpful');
    const rev = a.reviewedBy ? await trx('users').where('id', a.reviewedBy).first('full_name') : null;
    const related =
      a.status === 'published'
        ? await base(trx)
            .where({ 'a.bank_id': me.bankId, 'a.status': 'published', 'a.topic_id': a.topicId })
            .whereNot('a.id', id)
            .orderByRaw('(a.helpful - a.not_helpful) DESC')
            .limit(4)
        : [];
    return {
      ...summaryOut(a),
      body: a.body,
      reviewedBy: rev?.fullName ?? null,
      reviewComment: mine || reviewer ? a.reviewComment : null,
      myFeedback: fb ? (fb.helpful as boolean) : null,
      related: related.map(summaryOut),
      can: {
        edit: (mine && a.status !== 'review') || me.role === 'bank_admin',
        submit: mine && a.status === 'draft',
        review: reviewer && a.status === 'review',
        archive: (mine || me.role === 'bank_admin' || reviewer) && a.status === 'published',
        restore: (mine || me.role === 'bank_admin') && a.status === 'archived',
        delete: (mine && a.status === 'draft') || me.role === 'bank_admin',
        feedback: a.status === 'published' && !mine,
      },
    };
  });

export interface ArticleInput {
  topicId: string;
  title: string;
  body: string;
  kind?: KbKind | undefined;
  tags?: string[] | undefined;
}

/** Send to review, or publish when this person publishes directly. Reviewers are told. */
async function submitIn(trx: Trx, me: Me, a: { id: string; title: string; orgUnitId: string | null; authorId: string }, s: KbSettings) {
  if (publishesDirectly(me, s)) {
    await trx('kb_articles').where('id', a.id).update({ status: 'published', published_at: trx.fn.now(), updated_at: trx.fn.now() });
    return 'published' as const;
  }
  await trx('kb_articles').where('id', a.id).update({ status: 'review', review_comment: null, updated_at: trx.fn.now() });
  // The nearest head above the author (their own office first), or the admin.
  const units = await unitsOf(trx, me.bankId!);
  let u = units.find((x) => x.id === a.orgUnitId);
  let to: string | null = null;
  while (u && !to) {
    const h = await trx('users').where({ org_unit_id: u.id, status: 'active' }).whereIn('role_key', HEADS).whereNot('id', me.id).first('id');
    to = h?.id ?? null;
    u = units.find((x) => x.id === u!.parentId);
  }
  to ??= (await trx('users').where({ bank_id: me.bankId, role_key: 'bank_admin', status: 'active' }).first('id'))?.id ?? null;
  if (to)
    await notify(trx, me.bankId!, to, {
      event: 'kb.review',
      title: `Article to review: ${a.title}`,
      body: 'Publish it or send it back',
      link: `/knowledge/${a.id}`,
    });
  return 'review' as const;
}

/** Database work for POST /knowledge: a draft, or sent on at once with publish: true. */
export const create = (ctx: Ctx, me: Me, b: ArticleInput & { send?: boolean | undefined }, req?: Request) =>
  withCtx(ctx, async (trx) => {
    const s = await settingsOf(trx, me.bankId!);
    if (!canWrite(me, s)) throw forbidden();
    const t = await trx('kb_topics').where({ id: b.topicId, bank_id: me.bankId, active: true }).whereNull('archived_at').first('id');
    if (!t) throw new AppError('VALIDATION_ERROR', 'Choose a topic', { topicId: 'Not found' });
    const [a] = await trx('kb_articles')
      .insert({
        bank_id: me.bankId,
        topic_id: b.topicId,
        kind: b.kind ?? 'answer',
        title: b.title,
        body: b.body,
        tags: (b.tags ?? []).map((x) => x.trim()).filter(Boolean),
        org_unit_id: me.unitId ?? null,
        author_id: me.id,
      })
      .returning('*');
    const status: KbStatus = b.send ? await submitIn(trx, me, a, s) : 'draft';
    await audit(trx, ctx, 'create', 'kb_articles', a.id, { after: { title: b.title, status }, req });
    return { id: a.id as string, status };
  });

/** Database work for PATCH /knowledge/:id. A published article changed by its author goes back to review when reviews are needed. */
export const update = (ctx: Ctx, me: Me, id: string, b: Partial<ArticleInput>, req?: Request) =>
  withCtx(ctx, async (trx) => {
    const a = await trx('kb_articles').where({ id, bank_id: me.bankId }).first();
    if (!a) throw notFound('Article');
    if (!((a.authorId === me.id && a.status !== 'review') || me.role === 'bank_admin')) throw forbidden();
    const patch: Record<string, unknown> = {};
    if (b.topicId !== undefined) {
      const t = await trx('kb_topics').where({ id: b.topicId, bank_id: me.bankId }).whereNull('archived_at').first('id');
      if (!t) throw new AppError('VALIDATION_ERROR', 'Choose a topic', { topicId: 'Not found' });
      patch.topic_id = b.topicId;
    }
    if (b.title !== undefined) patch.title = b.title;
    if (b.body !== undefined) patch.body = b.body;
    if (b.kind !== undefined) patch.kind = b.kind;
    if (b.tags !== undefined) patch.tags = b.tags.map((x) => x.trim()).filter(Boolean);
    await trx('kb_articles')
      .where('id', id)
      .update({ ...patch, updated_at: trx.fn.now() });
    let status: KbStatus = a.status;
    const s = await settingsOf(trx, me.bankId!);
    if (a.status === 'published' && (b.body !== undefined || b.title !== undefined) && !publishesDirectly(me, s))
      status = await submitIn(trx, me, { ...a, title: b.title ?? a.title }, s);
    await audit(trx, ctx, 'update', 'kb_articles', id, { after: { fields: Object.keys(patch), status }, req });
    return { status };
  });

/** Database work for POST /knowledge/:id/submit. */
export const submit = (ctx: Ctx, me: Me, id: string, req?: Request) =>
  withCtx(ctx, async (trx) => {
    const a = await trx('kb_articles').where({ id, bank_id: me.bankId }).first();
    if (!a || a.authorId !== me.id) throw notFound('Article');
    if (a.status !== 'draft') throw new AppError('CONFLICT', 'Only a draft can be sent');
    const status = await submitIn(trx, me, a, await settingsOf(trx, me.bankId!));
    await audit(trx, ctx, 'submit', 'kb_articles', id, { after: { status }, req });
    return { status };
  });

/** Database work for POST /knowledge/:id/review: publish it, or send it back with what to change. */
export const review = (ctx: Ctx, me: Me, id: string, b: { decision: 'publish' | 'return'; comment?: string | null | undefined }, req?: Request) =>
  withCtx(ctx, async (trx) => {
    const a = await trx('kb_articles').where({ id, bank_id: me.bankId }).first();
    if (!a) throw notFound('Article');
    if (!canReview(me, a, await unitsOf(trx, me.bankId!))) throw notFound('Article');
    if (a.status !== 'review') throw new AppError('CONFLICT', 'This article is not waiting for review');
    if (b.decision === 'return' && !b.comment?.trim()) throw new AppError('VALIDATION_ERROR', 'Say what needs to change', { comment: 'Required' });
    const publish = b.decision === 'publish';
    await trx('kb_articles')
      .where('id', id)
      .update({
        status: publish ? 'published' : 'draft',
        reviewed_by: me.id,
        review_comment: b.comment?.trim() || null,
        ...(publish ? { published_at: a.publishedAt ?? trx.fn.now() } : {}),
        updated_at: trx.fn.now(),
      });
    await notify(trx, me.bankId!, a.authorId, {
      event: `kb.${b.decision}`,
      title: publish ? `Published: ${a.title}` : `Sent back: ${a.title}`,
      body: b.comment?.trim() || undefined,
      link: `/knowledge/${id}`,
    });
    await audit(trx, ctx, b.decision, 'kb_articles', id, { req });
    return { status: publish ? 'published' : 'draft' };
  });

/** Database work for POST /knowledge/:id/feedback: did it help? One answer per person, can be changed. */
export const feedback = (ctx: Ctx, me: Me, id: string, helpful: boolean) =>
  withCtx(ctx, async (trx) => {
    const a = await trx('kb_articles').where({ id, bank_id: me.bankId, status: 'published' }).first('id', 'author_id');
    if (!a || a.authorId === me.id) throw notFound('Article');
    await trx('kb_feedback').insert({ bank_id: me.bankId, article_id: id, user_id: me.id, helpful }).onConflict(['article_id', 'user_id']).merge({ helpful });
    const c = await trx('kb_feedback')
      .where('article_id', id)
      .select(trx.raw('count(*) FILTER (WHERE helpful) AS yes'), trx.raw('count(*) FILTER (WHERE NOT helpful) AS no'))
      .first();
    await trx('kb_articles')
      .where('id', id)
      .update({ helpful: Number(c.yes), not_helpful: Number(c.no) });
    return { helpful: Number(c.yes), notHelpful: Number(c.no) };
  });

/** Database work for POST /knowledge/:id/status: archive or restore. */
export const setStatus = (ctx: Ctx, me: Me, id: string, to: 'archived' | 'published', req?: Request) =>
  withCtx(ctx, async (trx) => {
    const a = await trx('kb_articles').where({ id, bank_id: me.bankId }).first();
    if (!a) throw notFound('Article');
    const units = await unitsOf(trx, me.bankId!);
    const allowed = a.authorId === me.id || me.role === 'bank_admin' || (to === 'archived' && canReview(me, a, units));
    if (!allowed) throw forbidden();
    if (to === 'archived' && a.status !== 'published') throw new AppError('CONFLICT', 'Only a published article can be archived');
    if (to === 'published' && a.status !== 'archived') throw new AppError('CONFLICT', 'Only an archived article can be restored');
    await trx('kb_articles').where('id', id).update({ status: to, updated_at: trx.fn.now() });
    await audit(trx, ctx, to === 'archived' ? 'archive' : 'restore', 'kb_articles', id, { req });
    return { status: to };
  });

/** Database work for DELETE /knowledge/:id: the author's draft, or any article by the admin. */
export const remove = (ctx: Ctx, me: Me, id: string, req?: Request) =>
  withCtx(ctx, async (trx) => {
    const a = await trx('kb_articles').where({ id, bank_id: me.bankId }).first();
    if (!a) throw notFound('Article');
    if (!((a.authorId === me.id && a.status === 'draft') || me.role === 'bank_admin')) throw forbidden();
    await trx('kb_articles').where('id', id).del();
    await audit(trx, ctx, 'delete', 'kb_articles', id, { before: { title: a.title }, req });
    return { ok: true };
  });

/** Topics with how many published articles each has (for the library's first screen). */
export const topicCounts = (ctx: Ctx, me: Me) =>
  withCtx(ctx, async (trx) => {
    const topics = (await topicsOf(trx, me.bankId!)).filter((t) => t.active);
    const counts = await trx('kb_articles').where({ bank_id: me.bankId, status: 'published' }).groupBy('topic_id').select('topic_id').count('* as n');
    return topics.map((t) => ({ ...t, articles: Number(counts.find((c: any) => c.topicId === t.id)?.n ?? 0) }));
  });
