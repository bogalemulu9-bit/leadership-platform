import pino from 'pino';
import { db, systemCtx, withCtx, type Trx } from '../db/knex';

const log = pino({ name: 'jobs' });

// A small job queue in PostgreSQL (no Redis needed). Jobs are claimed with FOR UPDATE SKIP LOCKED,
// so several API processes can run the worker safely. Failed jobs retry with back-off.
export type JobHandler = (payload: any, job: { id: string; attempts: number; maxAttempts: number; bankId: string | null }) => Promise<void>;
export type FailHandler = (payload: any, error: string) => Promise<void>;

const handlers = new Map<string, { run: JobHandler; onFail?: FailHandler }>();

export function registerJob(kind: string, run: JobHandler, onFail?: FailHandler) {
  handlers.set(kind, { run, onFail });
}

export async function enqueue(trx: Trx, kind: string, payload: unknown, opts: { bankId?: string | null; delaySeconds?: number; maxAttempts?: number } = {}) {
  await trx('jobs').insert({
    kind,
    payload: JSON.stringify(payload),
    bank_id: opts.bankId ?? null,
    max_attempts: opts.maxAttempts ?? 5,
    run_at: opts.delaySeconds ? trx.raw(`now() + (? || ' seconds')::interval`, [String(opts.delaySeconds)]) : trx.fn.now(),
  });
}

/** Run every due job once. Returns how many ran. Used by the worker loop and by tests. */
export async function runJobsOnce(limit = 20): Promise<number> {
  const claimed: any[] = await withCtx(systemCtx, async (trx) => {
    // Jobs stuck in "running" for 5 minutes (process died) go back to the queue.
    await trx('jobs').where('status', 'running').where('locked_at', '<', trx.raw(`now() - interval '5 minutes'`)).update({ status: 'queued' });
    const r = await trx.raw(
      `UPDATE jobs SET status = 'running', locked_at = now(), attempts = attempts + 1
       WHERE id IN (SELECT id FROM jobs WHERE status = 'queued' AND run_at <= now() ORDER BY id FOR UPDATE SKIP LOCKED LIMIT ?)
       RETURNING *`,
      [limit],
    );
    return r.rows;
  });
  for (const job of claimed) {
    const h = handlers.get(job.kind);
    try {
      if (!h) throw new Error(`No handler for job ${job.kind}`);
      await h.run(job.payload, { id: String(job.id), attempts: job.attempts, maxAttempts: job.maxAttempts, bankId: job.bankId });
      await withCtx(systemCtx, (trx) => trx('jobs').where('id', job.id).update({ status: 'done', done_at: trx.fn.now(), last_error: null }));
    } catch (err: any) {
      const msg = String(err?.message ?? err).slice(0, 500);
      const final = job.attempts >= job.maxAttempts || err?.permanent;
      await withCtx(systemCtx, (trx) =>
        trx('jobs')
          .where('id', job.id)
          .update(
            final
              ? { status: 'failed', last_error: msg, done_at: trx.fn.now() }
              : { status: 'queued', last_error: msg, run_at: trx.raw(`now() + (? || ' seconds')::interval`, [String(30 * 2 ** (job.attempts - 1))]) },
          ),
      );
      if (final && h?.onFail) await h.onFail(job.payload, msg).catch(() => null);
    }
  }
  return claimed.length;
}

/** Error that should not be retried (bad number, provider refused the key). */
export class PermanentError extends Error {
  permanent = true;
}

// Recurring work (reminders, morning summary): each runs at most once per interval, in the worker loop.
const schedules: { name: string; everyMs: number; last: number; run: () => Promise<void> }[] = [];
export function registerSchedule(name: string, everyMs: number, run: () => Promise<void>) {
  if (!schedules.some((s) => s.name === name)) schedules.push({ name, everyMs, last: 0, run });
}
/** Run every schedule now (tests), or only the due ones (worker). */
export async function runSchedulesOnce(force = true) {
  for (const s of schedules) {
    if (!force && Date.now() - s.last < s.everyMs) continue;
    s.last = Date.now();
    try {
      await s.run();
    } catch (e) {
      log.error({ event: 'schedule_failed', scheduleName: s.name, err: e }, 'Schedule failed');
    }
  }
}

let timer: NodeJS.Timeout | null = null;
export function startWorker(intervalMs = 2000) {
  if (timer) return;
  let busy = false;
  timer = setInterval(async () => {
    if (busy) return;
    busy = true;
    try {
      await runSchedulesOnce(false);
      while ((await runJobsOnce()) > 0);
    } catch (e) {
      log.error({ event: 'worker_error', err: e }, 'Job worker error');
    } finally {
      busy = false;
    }
  }, intervalMs);
  timer.unref();
}
export function stopWorker() {
  if (timer) clearInterval(timer);
  timer = null;
}
export { db };
