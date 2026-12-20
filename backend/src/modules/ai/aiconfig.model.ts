// Model: the AI services of one organisation (several, in order of preference) and its AI rules:
// which features are on, the daily limit per person, and which data the AI may read.
// Used by the organisation admin (Connections) and by the Super Admin (for an organisation, on its request).
import { AI_DATA_AREAS, AI_FEATURE_KEYS, AI_PRESETS, DEFAULT_AI_DATA, type AiDataArea, type AiDataLevel, type AiFeatureKey } from '@blp/shared';
import type { Request } from 'express';
import { withCtx, type Ctx, type Trx } from '../../db/knex';
import { complete, listModels, PROVIDER_LABELS, type AiConfig, type AiProvider } from '../../integrations/ai';
import { audit } from '../../lib/audit';
import { AppError, notFound } from '../../lib/errors';
import { decryptJson, encryptJson, mask } from '../../lib/secrets';

export interface AiPolicy {
  enabled: boolean;
  features: Record<AiFeatureKey, boolean>;
  dailyLimit: number;
  data: Record<AiDataArea, AiDataLevel>;
}

export interface AiConnection {
  id: string;
  name: string;
  cfg: AiConfig;
  isLocal: boolean;
  priority: number;
}

const DEFAULT_FEATURES: Record<AiFeatureKey, boolean> = { ask: true, letters: true, email: true, briefing: true, translate: true };

export async function policyOf(trx: Trx, bankId: string): Promise<AiPolicy> {
  const r = await trx('ai_policy').where('bank_id', bankId).first();
  const features = { ...DEFAULT_FEATURES, ...(r?.features ?? {}) } as Record<AiFeatureKey, boolean>;
  const data = { ...DEFAULT_AI_DATA, ...(r?.data ?? {}) } as Record<AiDataArea, AiDataLevel>;
  return { enabled: r?.enabled ?? true, features, dailyLimit: r?.dailyLimit ?? 30, data };
}

/** The organisation's AI services that are switched on, in order of preference. A key saved with another server key is skipped. */
export async function connectionsOf(trx: Trx, bankId: string): Promise<AiConnection[]> {
  const rows = await trx('ai_connections')
    .where({ bank_id: bankId, enabled: true })
    .orderBy([{ column: 'priority' }, { column: 'created_at' }]);
  const out: AiConnection[] = [];
  for (const r of rows as any[]) {
    try {
      out.push({ id: r.id, name: r.name, cfg: decryptJson<AiConfig>(r.configEnc), isLocal: r.isLocal, priority: r.priority });
    } catch {
      /* saved with another SECRETS_KEY: treated as not connected until it is entered again */
    }
  }
  return out;
}

function connectionDto(r: any) {
  let cfg: AiConfig | null = null;
  try {
    cfg = decryptJson<AiConfig>(r.configEnc);
  } catch {
    cfg = null;
  }
  return {
    id: r.id,
    name: r.name,
    provider: r.provider as AiProvider,
    providerLabel: PROVIDER_LABELS[r.provider as AiProvider] ?? r.provider,
    baseUrl: cfg?.baseUrl ?? null,
    model: cfg?.model ?? null,
    apiKey: cfg ? mask(cfg.apiKey) : null,
    unreadable: !cfg,
    isLocal: r.isLocal,
    priority: r.priority,
    enabled: r.enabled,
    status: r.status,
  };
}

/** Database work for GET /connections/ai/setup: rules, services and the ready-made choices. Keys are never sent back. */
export const getSetup = (ctx: Ctx, bankId: string) =>
  withCtx(ctx, async (trx) => {
    const rows = await trx('ai_connections')
      .where('bank_id', bankId)
      .orderBy([{ column: 'priority' }, { column: 'created_at' }]);
    return { policy: await policyOf(trx, bankId), connections: rows.map(connectionDto), presets: AI_PRESETS };
  });

export interface PolicyInput {
  enabled?: boolean | undefined;
  features?: Partial<Record<AiFeatureKey, boolean>> | undefined;
  dailyLimit?: number | undefined;
  data?: Partial<Record<AiDataArea, AiDataLevel>> | undefined;
}

export async function writePolicy(trx: Trx, ctx: Ctx, bankId: string, b: PolicyInput, req?: Request) {
  const before = await policyOf(trx, bankId);
  const after: AiPolicy = {
    enabled: b.enabled ?? before.enabled,
    features: { ...before.features, ...(b.features ?? {}) },
    dailyLimit: b.dailyLimit ?? before.dailyLimit,
    data: { ...before.data, ...(b.data ?? {}) },
  };
  for (const k of Object.keys(after.features)) if (!(AI_FEATURE_KEYS as readonly string[]).includes(k)) delete (after.features as any)[k];
  for (const k of Object.keys(after.data)) if (!(AI_DATA_AREAS as readonly string[]).includes(k)) delete (after.data as any)[k];
  await trx('ai_policy')
    .insert({
      bank_id: bankId,
      enabled: after.enabled,
      features: JSON.stringify(after.features),
      daily_limit: after.dailyLimit,
      data: JSON.stringify(after.data),
    })
    .onConflict('bank_id')
    .merge({
      enabled: after.enabled,
      features: JSON.stringify(after.features),
      daily_limit: after.dailyLimit,
      data: JSON.stringify(after.data),
      updated_at: trx.fn.now(),
    });
  await audit(trx, ctx, 'update', 'ai_policy', bankId, { before, after, req, bankId });
  return after;
}

/** Database work for PUT /connections/ai/policy. */
export const savePolicy = (ctx: Ctx, bankId: string, b: PolicyInput, req?: Request) => withCtx(ctx, (trx) => writePolicy(trx, ctx, bankId, b, req));

export interface ConnectionInput {
  name?: string | undefined;
  provider?: AiProvider | undefined;
  baseUrl?: string | null | undefined;
  apiKey?: string | undefined;
  model?: string | null | undefined;
  isLocal?: boolean | undefined;
  priority?: number | undefined;
  enabled?: boolean | undefined;
}

const looksLocal = (u?: string | null) => !!u && /^https?:\/\/(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|\[?::1)/.test(u);

function checkCfg(cfg: AiConfig) {
  if (cfg.provider === 'compatible') {
    if (!cfg.baseUrl) throw new AppError('VALIDATION_ERROR', 'Enter the service address', { baseUrl: 'Required' });
    if (!/^https?:\/\//.test(cfg.baseUrl))
      throw new AppError('VALIDATION_ERROR', 'The address starts with https:// (or http:// on your own network)', { baseUrl: 'Check the address' });
    if (cfg.baseUrl.startsWith('http://') && !looksLocal(cfg.baseUrl))
      throw new AppError('VALIDATION_ERROR', 'Use https:// for a service on the internet, so the key and data are encrypted on the way', {
        baseUrl: 'Use https://',
      });
    if (!cfg.model) throw new AppError('VALIDATION_ERROR', 'Choose or type the model name', { model: 'Required' });
  } else if (cfg.provider !== 'test' && !cfg.apiKey) throw new AppError('VALIDATION_ERROR', 'Paste the API key', { apiKey: 'Required' });
}

/** Database work for POST /connections/ai/services: add an AI service (paste the key). */
export const addConnection = (ctx: Ctx, bankId: string, b: ConnectionInput & { name: string; provider: AiProvider }, req?: Request) =>
  withCtx(ctx, async (trx) => {
    const cfg: AiConfig = { provider: b.provider, apiKey: b.apiKey || undefined, model: b.model || null, baseUrl: b.baseUrl?.replace(/\/+$/, '') || null };
    checkCfg(cfg);
    const last = await trx('ai_connections').where('bank_id', bankId).max('priority as p').first();
    const [r] = await trx('ai_connections')
      .insert({
        bank_id: bankId,
        name: b.name,
        provider: b.provider,
        config_enc: encryptJson(cfg),
        is_local: b.isLocal ?? looksLocal(cfg.baseUrl),
        priority: b.priority ?? Number(last?.p ?? 0) + 1,
        enabled: b.enabled ?? true,
      })
      .returning('*');
    await audit(trx, ctx, 'create', 'ai_connection', r.id, {
      after: { name: b.name, provider: b.provider, baseUrl: cfg.baseUrl, model: cfg.model, isLocal: r.isLocal },
      req,
      bankId,
    });
    return connectionDto(r);
  });

/** Database work for PATCH /connections/ai/services/:id. An empty key keeps the saved one. */
export const updateConnection = (ctx: Ctx, bankId: string, id: string, b: ConnectionInput, req?: Request) =>
  withCtx(ctx, async (trx) => {
    const r = await trx('ai_connections').where({ id, bank_id: bankId }).first();
    if (!r) throw notFound('AI service');
    let prev: AiConfig | null = null;
    try {
      prev = decryptJson<AiConfig>(r.configEnc);
    } catch {
      prev = null;
    }
    const provider = b.provider ?? r.provider;
    const cfg: AiConfig = {
      provider,
      apiKey: b.apiKey || (provider === prev?.provider ? prev?.apiKey : undefined),
      model: b.model !== undefined ? b.model || null : (prev?.model ?? null),
      baseUrl: b.baseUrl !== undefined ? b.baseUrl?.replace(/\/+$/, '') || null : (prev?.baseUrl ?? null),
    };
    checkCfg(cfg);
    const [row] = await trx('ai_connections')
      .where('id', id)
      .update({
        ...(b.name ? { name: b.name } : {}),
        provider,
        config_enc: encryptJson(cfg),
        ...(b.isLocal !== undefined ? { is_local: b.isLocal } : {}),
        ...(b.enabled !== undefined ? { enabled: b.enabled } : {}),
        updated_at: trx.fn.now(),
      })
      .returning('*');
    if (b.priority !== undefined) {
      // Put this service at the chosen place and number the others after it.
      const order = (
        await trx('ai_connections')
          .where('bank_id', bankId)
          .whereNot('id', id)
          .orderBy([{ column: 'priority' }, { column: 'created_at' }])
          .select('id')
      ).map((x: any) => x.id);
      order.splice(Math.max(0, Math.min(order.length, b.priority - 1)), 0, id);
      for (const [i, cid] of order.entries())
        await trx('ai_connections')
          .where('id', cid)
          .update({ priority: i + 1 });
      row.priority = order.indexOf(id) + 1;
    }
    await audit(trx, ctx, 'update', 'ai_connection', id, {
      after: { name: row.name, provider, baseUrl: cfg.baseUrl, model: cfg.model, enabled: row.enabled, keyChanged: !!b.apiKey },
      req,
      bankId,
    });
    return connectionDto(row);
  });

/** Database work for DELETE /connections/ai/services/:id. */
export const removeConnection = (ctx: Ctx, bankId: string, id: string, req?: Request) =>
  withCtx(ctx, async (trx) => {
    const n = await trx('ai_connections').where({ id, bank_id: bankId }).del();
    if (!n) throw notFound('AI service');
    await audit(trx, ctx, 'delete', 'ai_connection', id, { req, bankId });
    return { ok: true };
  });

async function savedCfg(trx: Trx, bankId: string, id: string): Promise<AiConfig> {
  const r = await trx('ai_connections').where({ id, bank_id: bankId }).first();
  if (!r) throw notFound('AI service');
  try {
    return decryptJson<AiConfig>(r.configEnc);
  } catch {
    throw new AppError('VALIDATION_ERROR', 'This saved key can no longer be read. Paste the key again.');
  }
}

/** Database work for POST /connections/ai/services/:id/test: one short question, to check the key and model. */
export const testConnection = (ctx: Ctx, bankId: string, id: string) =>
  withCtx(ctx, async (trx) => {
    const cfg = await savedCfg(trx, bankId, id);
    try {
      const r = await complete(cfg, 'Answer with one short sentence.', 'Say that the connection works.', 60);
      await trx('ai_connections').where('id', id).update({ status: 'ok' });
      return { ok: true, answer: r.text.slice(0, 200), model: r.model };
    } catch (e: any) {
      await trx('ai_connections')
        .where('id', id)
        .update({ status: String(e.message).slice(0, 200) });
      throw new AppError('VALIDATION_ERROR', `The AI service did not answer. ${String(e.message).slice(0, 200)}`);
    }
  });

/** Database work for POST /connections/ai/models: the models a service offers, for a saved service or for what is being typed. */
export const models = (
  ctx: Ctx,
  bankId: string,
  b: { id?: string | undefined; provider?: AiProvider | undefined; baseUrl?: string | null | undefined; apiKey?: string | undefined },
) =>
  withCtx(ctx, async (trx) => {
    let cfg: AiConfig;
    if (b.id) {
      cfg = await savedCfg(trx, bankId, b.id);
      if (b.baseUrl) cfg.baseUrl = b.baseUrl;
      if (b.apiKey) cfg.apiKey = b.apiKey;
    } else cfg = { provider: b.provider ?? 'compatible', baseUrl: b.baseUrl ?? null, apiKey: b.apiKey };
    try {
      return await listModels(cfg);
    } catch (e: any) {
      throw new AppError('VALIDATION_ERROR', `Could not load the models. ${String(e.message).slice(0, 200)} You can also type the model name.`);
    }
  });
