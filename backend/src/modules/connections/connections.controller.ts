// Controller: handles each connections request, using the model and the view.
import * as model from './connections.model';
import { normalizePhone } from '@blp/shared';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { DEFAULT_MODELS } from '../../integrations/ai';
import * as ai from '../ai/aiconfig.model';
import { modelsSchema, policySchema, serviceSchema } from '../ai/aiconfig.schema';
import { smsProvider } from '../../integrations/sms';
import { tg } from '../../integrations/telegram';
import { AppError } from '../../lib/errors';
import { decryptJson, mask } from '../../lib/secrets';
import { parse, uuid } from '../../lib/validate';
import { smsSchema } from './connections.schema';

/** GET /connections */
export const list = async (req: Request, res: Response) => {
  const data = await model.list(req.ctx!, req.user!);
  res.json({ data });
};

/** PUT /connections/sms */
export const setSms = async (req: Request, res: Response) => {
  const body = parse(smsSchema, req.body);
  await model.setSms(req.ctx!, req.user!, req, body);
  res.json({ data: { ok: true } });
};

/** POST /connections/sms/test: Send one SMS now, to check the connection. */
export const smsTest = async (req: Request, res: Response) => {
  const body = parse(z.object({ to: z.string().max(30) }), req.body);
  const to = normalizePhone(body.to);
  if (!to) throw new AppError('VALIDATION_ERROR', 'Enter a phone number like 0911 23 45 67', { to: 'Not a phone number' });
  const sms = await model.smsTest(req.ctx!, req.user!);
  if (!sms) throw new AppError('VALIDATION_ERROR', 'Save an SMS connection first');
  try {
    const r = await smsProvider(sms.config).send(to, 'Bank Leadership Platform: test message. Your SMS connection works.');
    res.json({ data: { ok: true, note: r.note ?? null } });
  } catch (e: any) {
    throw new AppError('VALIDATION_ERROR', `The SMS was not sent. ${e.message}`);
  }
};

/** DELETE /connections/sms */
export const removeSms = async (req: Request, res: Response) => {
  await model.removeSms(req.ctx!, req.user!, req);
  res.status(204).end();
};

/** PUT /connections/telegram: Connect the bank's Telegram bot (made with @BotFather). Sets the webhook so group messages reach the app. */
export const setTelegram = async (req: Request, res: Response) => {
  const body = parse(
    z.object({
      botToken: z
        .string()
        .trim()
        .regex(/^\d+:[\w-]{30,}$/, 'Paste the token from @BotFather, like 123456:ABC-…'),
    }),
    req.body,
  );
  let me: any;
  try {
    me = await tg(body.botToken, 'getMe');
  } catch (e: any) {
    throw new AppError('VALIDATION_ERROR', `Telegram did not accept this token. ${e.message}`, { botToken: 'Not accepted' });
  }
  const data = await model.setTelegram(req.ctx!, req.user!, req, body, me);
  res.json({ data });
};

/** DELETE /connections/telegram */
export const removeTelegram = async (req: Request, res: Response) => {
  await model.removeTelegram(req.ctx!, req.user!, req);
  res.status(204).end();
};

// ---------------- AI assistant ----------------
// Several AI services per organisation, in order of preference (the next is tried when one fails or is busy),
// and the rules for what the AI may do and read. The Super Admin uses the same functions for an organisation.

/** GET /connections/ai: the first service and the rules (the older single-service form), plus every service. */
export const getAi = async (req: Request, res: Response) => {
  const s = await ai.getSetup(req.ctx!, req.user!.bankId!);
  const first = s.connections[0];
  res.json({
    data: first
      ? {
          provider: first.provider,
          providerLabel: first.provider === 'compatible' ? first.name : first.providerLabel,
          model: first.model || DEFAULT_MODELS[first.provider] || null,
          apiKey: first.apiKey,
          enabled: s.policy.enabled,
          features: s.policy.features,
          dailyLimit: s.policy.dailyLimit,
          ...s,
        }
      : { ...s, enabled: false },
  });
};

/** PUT /connections/ai: the older single-service form: sets the rules and the first service. */
export const setAi = async (req: Request, res: Response) => {
  const body = parse(
    z.object({
      provider: z.enum(['test', 'openai', 'gemini', 'anthropic']),
      apiKey: z.string().trim().max(300).optional(),
      model: z.string().trim().max(80).nullable().optional(),
      features: z.object({ letters: z.boolean(), email: z.boolean(), briefing: z.boolean() }),
      dailyLimit: z.number().int().min(1).max(500).default(30),
      enabled: z.boolean().default(true),
    }),
    req.body,
  );
  const bankId = req.user!.bankId!;
  await ai.savePolicy(req.ctx!, bankId, { enabled: body.enabled, features: body.features, dailyLimit: body.dailyLimit }, req);
  const s = await ai.getSetup(req.ctx!, bankId);
  const first = s.connections[0];
  const name = { test: 'Test mode', openai: 'ChatGPT', gemini: 'Gemini', anthropic: 'Claude' }[body.provider];
  if (first)
    await ai.updateConnection(
      req.ctx!,
      bankId,
      first.id,
      { name, provider: body.provider, apiKey: body.apiKey, model: body.model ?? null, enabled: true },
      req,
    );
  else await ai.addConnection(req.ctx!, bankId, { name, provider: body.provider, apiKey: body.apiKey, model: body.model ?? null, priority: 1 }, req);
  res.json({ data: { ok: true } });
};

/** POST /connections/ai/test: test the first service. */
export const aiTest = async (req: Request, res: Response) => {
  const s = await ai.getSetup(req.ctx!, req.user!.bankId!);
  if (!s.connections[0]) throw new AppError('VALIDATION_ERROR', 'Save the AI connection first');
  res.json({ data: await ai.testConnection(req.ctx!, req.user!.bankId!, s.connections[0].id) });
};

/** PUT /connections/ai/policy: what the AI may do and read. */
export const aiPolicy = async (req: Request, res: Response) => {
  const body = parse(policySchema, req.body);
  res.json({ data: await ai.savePolicy(req.ctx!, req.user!.bankId!, body, req) });
};
/** POST /connections/ai/services: add a service (paste the key). */
export const aiAdd = async (req: Request, res: Response) => {
  const body = parse(serviceSchema, req.body);
  res.status(201).json({ data: await ai.addConnection(req.ctx!, req.user!.bankId!, body, req) });
};
/** PATCH /connections/ai/services/:id */
export const aiUpdate = async (req: Request, res: Response) => {
  const body = parse(serviceSchema.partial(), req.body);
  res.json({ data: await ai.updateConnection(req.ctx!, req.user!.bankId!, parse(uuid, req.params.id), body, req) });
};
/** DELETE /connections/ai/services/:id */
export const aiRemove = async (req: Request, res: Response) =>
  res.json({ data: await ai.removeConnection(req.ctx!, req.user!.bankId!, parse(uuid, req.params.id), req) });
/** POST /connections/ai/services/:id/test */
export const aiTestOne = async (req: Request, res: Response) =>
  res.json({ data: await ai.testConnection(req.ctx!, req.user!.bankId!, parse(uuid, req.params.id)) });
/** POST /connections/ai/models: the models a service offers. */
export const aiModels = async (req: Request, res: Response) => {
  const body = parse(modelsSchema, req.body);
  res.json({ items: await ai.models(req.ctx!, req.user!.bankId!, body) });
};
/** GET /connections/ai/setup */
export const aiSetup = async (req: Request, res: Response) => res.json({ data: await ai.getSetup(req.ctx!, req.user!.bankId!) });

/** GET /connections/ai/usage */
export const getAiUsage = async (req: Request, res: Response) => {
  const items = await model.getAiUsage(req.ctx!, req.user!);
  res.json({
    items: items.map((i: any) => ({ ...i, requests: Number(i.requests), inputTokens: Number(i.inputTokens ?? 0), outputTokens: Number(i.outputTokens ?? 0) })),
  });
};
