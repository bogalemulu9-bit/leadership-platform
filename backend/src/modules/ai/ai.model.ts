// Model: data access for ai: checks, the call to the organisation's AI services, the log.
// Cloud services only ever receive masked text; a service on the organisation's own server receives the text as it is.
import { hasPermission, type AiFeatureKey } from '@blp/shared';
import pino from 'pino';
import { withCtx, type Ctx, type Trx } from '../../db/knex';
import { complete, PROVIDER_LABELS } from '../../integrations/ai';
import { PermanentError } from '../../lib/jobs';
import { AppError, forbidden } from '../../lib/errors';
import type { AuthUser } from '../../middleware/auth';
import { connectionsOf, policyOf, type AiConnection } from './aiconfig.model';
import { buildMasker } from './mask.service';

const logger = pino({ name: 'ai' });

export const AI_FEATURES = ['ask', 'letters', 'email', 'briefing', 'translate'] as const;
export type Feature = AiFeatureKey;

/** The organisation's AI rules and services, or null when the AI is off or no service is connected. */
export async function settings(trx: Trx, bankId: string) {
  const policy = await policyOf(trx, bankId);
  const connections = await connectionsOf(trx, bankId);
  if (!policy.enabled || !connections.length) return null;
  return { ...policy, connections };
}

export interface Prompt {
  system: string;
  user: string;
  maxTokens?: number;
  /** Only an AI on the organisation's own server may receive this (for example personal appointments). */
  localOnly?: boolean;
  /** Text that may go to an AI on the organisation's own server, and the shorter text for a cloud AI (without local-only data). */
  userForCloud?: string;
}

async function usedToday(trx: Trx, userId: string) {
  const r = await trx('ai_requests').where('user_id', userId).whereRaw(`created_at > now() - interval '1 day'`).where('ok', true).count('* as n').first();
  return Number(r?.n ?? 0);
}

/**
 * Run one AI request for a feature: checks, masking, the call (trying the next service if one fails), the log.
 * build() may return a different text for a cloud service than for a local one.
 */
export async function run(req: { user: AuthUser; ctx: Ctx }, feature: Feature, build: (trx: Trx, s: NonNullable<Awaited<ReturnType<typeof settings>>>) => Promise<Prompt>) {
  return withCtx(req.ctx, async (trx) => {
    const s = await settings(trx, req.user.bankId ?? '');
    if (!s || !s.features[feature]) throw new AppError('FORBIDDEN', 'The AI assistant is not switched on for this. Ask your admin.');
    if (!allowed(req.user.role, feature)) throw forbidden();
    if ((await usedToday(trx, req.user.id)) >= s.dailyLimit)
      throw new AppError('RATE_LIMITED', `You have used today's ${s.dailyLimit} AI requests. Try again tomorrow.`);
    const p = await build(trx, s);
    const candidates = s.connections.filter((c) => c.isLocal || !p.localOnly);
    if (!candidates.length) throw new AppError('VALIDATION_ERROR', 'This needs an AI on your own server, and none is connected. Ask your admin.');
    const masker = await buildMasker(trx, req.user.bankId ?? '');
    const errors: string[] = [];
    for (const c of candidates) {
      // Names, emails and long numbers are hidden from cloud services; a local one gets the text as it is.
      const text = c.isLocal ? p.user : masker.mask(p.userForCloud ?? p.user);
      try {
        const r = await complete(c.cfg, c.isLocal ? p.system : masker.mask(p.system), text, p.maxTokens);
        await log(trx, req.user, feature, c, true, r);
        return { text: (c.isLocal ? r.text : masker.unmask(r.text)).trim(), masked: c.isLocal ? 0 : masker.count(), service: c.name, local: c.isLocal };
      } catch (e: any) {
        errors.push(`${c.name}: ${String(e.message).slice(0, 160)}`);
        logger.warn({ event: 'ai_provider_failed', provider: c.name, feature, bankId: req.user.bankId, err: e.message }, 'AI provider failed, trying next');
        await log(trx, req.user, feature, c, false).catch(() => null);
        if (e instanceof PermanentError && candidates.length === 1) break;
      }
    }
    throw new AppError('VALIDATION_ERROR', `The AI service did not answer. ${errors.join(' · ')}`);
  });
}

async function log(
  trx: Trx,
  user: AuthUser,
  feature: Feature,
  c: AiConnection,
  ok: boolean,
  r?: { model: string; inputTokens?: number | undefined; outputTokens?: number | undefined },
) {
  await trx('ai_requests').insert({
    bank_id: user.bankId,
    user_id: user.id,
    feature,
    provider: c.cfg.provider === 'compatible' ? c.name.slice(0, 60) : c.cfg.provider,
    model: r?.model ?? null,
    input_tokens: r?.inputTokens ?? null,
    output_tokens: r?.outputTokens ?? null,
    ok,
  });
}

export const allowed = (role: any, f: Feature) =>
  f === 'letters'
    ? hasPermission(role, 'letters.draft')
    : f === 'email'
      ? hasPermission(role, 'email.use')
      : f === 'translate'
        ? hasPermission(role, 'notes.use') || hasPermission(role, 'letters.draft') || role === 'bank_admin'
        : f === 'ask'
          ? hasPermission(role, 'calendar.use') || hasPermission(role, 'tasks.use')
          : hasPermission(role, 'tasks.use');

/** Database work for GET /ai/status. */
export const getStatus = (ctx: Ctx, user: AuthUser) =>
  withCtx(ctx, async (trx) => {
    const s = user.bankId ? await settings(trx, user.bankId) : null;
    if (!s) return { enabled: false };
    const first = s.connections[0]!;
    const me = await trx('users').where('id', user.id).first('ai_data_off');
    return {
      enabled: true,
      provider: first.cfg.provider === 'compatible' ? first.name : PROVIDER_LABELS[first.cfg.provider],
      services: s.connections.map((c) => ({ name: c.name, local: c.isLocal })),
      features: Object.fromEntries(AI_FEATURES.map((f) => [f, !!s.features[f] && allowed(user.role, f)])),
      remainingToday: Math.max(0, s.dailyLimit - (await usedToday(trx, user.id))),
      data: s.data,
      dataOff: me?.aiDataOff ?? [],
    };
  });

/** Database work for PUT /ai/my-data: the data areas this person does not want the AI to read. */
export const setMyDataOff = (ctx: Ctx, user: AuthUser, off: string[]) =>
  withCtx(ctx, async (trx) => {
    await trx('users').where('id', user.id).update({ ai_data_off: off });
    return { dataOff: off };
  });
