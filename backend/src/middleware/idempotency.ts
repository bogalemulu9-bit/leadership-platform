import type { NextFunction, Request, Response } from 'express';
import { systemCtx, withCtx } from '../db/knex';
import { registerSchedule } from '../lib/jobs';
import { verifyAccess } from '../lib/tokens';

// A change sent with an Idempotency-Key header is made once. If the phone sends it again (it went offline
// before the answer arrived), it gets the first answer back instead of a second task or note.
// The answer is saved before it is sent, so a repeat always finds it. Server errors (5xx) are not kept,
// so the phone can try again.
const KEY = /^[A-Za-z0-9_-]{8,80}$/;

export async function idempotency(req: Request, res: Response, next: NextFunction) {
  const key = req.get('idempotency-key');
  if (!key || req.method === 'GET' || req.method === 'HEAD') return next();
  if (!KEY.test(key))
    return res.status(422).json({ error: { code: 'VALIDATION_ERROR', message: 'Idempotency-Key must be 8 to 80 letters, numbers or dashes' } });
  const header = req.get('authorization') ?? '';
  let claims: ReturnType<typeof verifyAccess>;
  try {
    claims = verifyAccess(header.startsWith('Bearer ') ? header.slice(7) : '');
  } catch {
    return next(); // not signed in: the route answers 401 and nothing is kept
  }
  const id = { user_id: claims.sub, key };
  const inserted = await withCtx(systemCtx, (trx) =>
    trx('idempotency_keys')
      .insert({ ...id, bank_id: claims.bankId, method: req.method, path: req.originalUrl.slice(0, 300) })
      .onConflict(['user_id', 'key'])
      .ignore()
      .returning('key'),
  );
  if (!inserted.length) {
    const prev = await withCtx(systemCtx, (trx) => trx('idempotency_keys').where(id).first());
    if (prev && (prev.method !== req.method || prev.path !== req.originalUrl.slice(0, 300))) {
      return res.status(422).json({ error: { code: 'VALIDATION_ERROR', message: 'This Idempotency-Key was used for another change' } });
    }
    if (!prev || prev.status == null)
      return res.status(409).json({ error: { code: 'CONFLICT', message: 'This change is still being saved. Try again in a moment.' } });
    res.setHeader('Idempotent-Replay', 'true');
    return res.status(prev.status).json(prev.body);
  }
  const send = res.json.bind(res);
  res.json = ((body: unknown) => {
    const status = res.statusCode;
    const save =
      status >= 500
        ? withCtx(systemCtx, (trx) => trx('idempotency_keys').where(id).delete())
        : withCtx(systemCtx, (trx) =>
            trx('idempotency_keys')
              .where(id)
              .update({ status, body: JSON.stringify(body ?? null) }),
          );
    void save.catch(() => null).finally(() => send(body));
    return res;
  }) as any;
  next();
}

/** Forget keys after two days. */
export async function cleanIdempotencyKeys() {
  await withCtx(systemCtx, (trx) => trx('idempotency_keys').whereRaw(`created_at < now() - interval '2 days'`).delete());
}
registerSchedule('idempotency-cleanup', 6 * 3600_000, cleanIdempotencyKeys);
