// Controller: handles each microsoft request, using the model and the view.
import * as model from './microsoft.model';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { config } from '../../config';
import { systemCtx } from '../../db/knex';
import { authorizeUrl, exchangeCode, pkce, type MicrosoftConfig } from '../../integrations/microsoft';
import { AppError, forbidden } from '../../lib/errors';
import { decryptJson } from '../../lib/secrets';
import { parse } from '../../lib/validate';
import { microsoftConfig } from './mail-auth.service';
import { esc, page } from './microsoft.view';

// "Sign in with Microsoft" for Outlook / Microsoft 365 mailboxes: no mailbox password is typed or stored.
// The person signs in on Microsoft's own page (with the bank's MFA); the app keeps only an encrypted refresh token.
export const redirectUri = () => `${config.PUBLIC_BASE_URL.replace(/\/$/, '')}/api/v1/hooks/microsoft/callback`;

export const mask = (v?: string) => (v ? `••••${v.slice(-4)}` : null);

/** POST /mail/microsoft/start */
export const start = async (req: Request, res: Response) => {
  if (req.user!.role === 'assistant') throw forbidden('Assistants write drafts; the person they assist connects the mailbox');
  const cfg = await microsoftConfig(req.user!.bankId!);
  if (!cfg) throw new AppError('VALIDATION_ERROR', 'Microsoft 365 sign-in is not set up for your bank. Ask your Bank Admin, or connect with a password.');
  const { verifier, challenge, state } = pkce();
  await model.start(req.ctx!, req.user!, state, verifier);
  res.json({ data: { url: authorizeUrl(cfg, { state, challenge, redirectUri: redirectUri(), loginHint: req.user!.email }) } });
};

/** GET /hooks/microsoft/callback */
export const getMicrosoftCallback = async (req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  const state = String(req.query.state ?? '');
  const code = String(req.query.code ?? '');
  // One use only: the attempt is deleted whatever happens next.
  const attempt = state ? await model.takeSignInAttempt(systemCtx, state) : null;
  if (!attempt) {
    const { html, nonce } = page(false, 'Sign-in expired', 'Go back to the app and press “Sign in with Microsoft” again.');
    res.setHeader('Content-Security-Policy', `default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'`);
    return res.status(400).send(html);
  }
  if (req.query.error || !code) {
    const why = String(req.query.error_description ?? req.query.error ?? 'No answer from Microsoft')
      .split('\n')[0]
      .slice(0, 200);
    const { html, nonce } = page(false, 'Not connected', `Microsoft said: ${esc(why)}. If your bank's IT has not approved the app yet, ask them first.`);
    res.setHeader('Content-Security-Policy', `default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'`);
    return res.status(400).send(html);
  }
  try {
    const cfg = await microsoftConfig(attempt.bankId);
    if (!cfg) throw new Error('Microsoft 365 sign-in is switched off for your bank');
    const tokens = await exchangeCode(cfg, code, attempt.verifier, redirectUri());
    if (!tokens.email) throw new Error('Microsoft did not say which mailbox this is');
    const ctx = { userId: attempt.userId, bankId: attempt.bankId, role: 'system' as any, unitId: null, platform: false };
    await model.saveMicrosoftMailbox(systemCtx, attempt, tokens, ctx);
    const { html, nonce } = page(true, 'Mailbox connected', `${esc(tokens.email)} is now in the app. You can close this page.`);
    res.setHeader('Content-Security-Policy', `default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'`);
    res.send(html);
  } catch (e) {
    const { html, nonce } = page(false, 'Not connected', esc((e as Error).message));
    res.setHeader('Content-Security-Policy', `default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'`);
    res.status(400).send(html);
  }
};

/** GET /connections/microsoft */
export const list = async (req: Request, res: Response) => {
  const row = await model.list(req.ctx!, req.user!);
  const cfg = row ? decryptJson<MicrosoftConfig>(row.configEnc) : null;
  res.json({
    data: {
      redirectUri: redirectUri(),
      enabled: !!row?.enabled,
      tenantId: cfg?.tenantId ?? null,
      clientId: cfg?.clientId ?? null,
      clientSecret: mask(cfg?.clientSecret),
    },
  });
};

/** PUT /connections/microsoft */
export const replace = async (req: Request, res: Response) => {
  const id = z
    .string()
    .trim()
    .regex(/^[0-9a-fA-F-]{36}$|^[a-z0-9.-]+\.[a-z]{2,}$/i, 'Paste the ID from Microsoft Entra (36 characters)');
  const body = parse(
    z.object({
      tenantId: id,
      clientId: z
        .string()
        .trim()
        .regex(/^[0-9a-fA-F-]{36}$/, 'Paste the Application (client) ID: 36 characters'),
      clientSecret: z.string().trim().max(200).optional(),
      enabled: z.boolean().default(true),
    }),
    req.body,
  );
  await model.replace(req.ctx!, req.user!, req, body);
  res.json({ data: { ok: true } });
};
