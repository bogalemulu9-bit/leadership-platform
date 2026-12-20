import pino from 'pino';
import { createApp } from './app';
import { config } from './config';
import { db } from './db/knex';
import { migrateLatest } from './db/migrate';
import { startWorker, stopWorker } from './lib/jobs';

const log = pino({ name: 'server' });

async function main() {
  // Row-level security does not apply to superusers or roles with BYPASSRLS: refuse to run that way in production.
  const role = await db.raw('select rolsuper, rolbypassrls from pg_roles where rolname = current_user');
  const r = role.rows[0];
  if (r && (r.rolsuper || r.rolbypassrls)) {
    const msg = 'The database user is a superuser or bypasses row-level security. Use the limited app user (see docs/DEPLOY.md).';
    if (config.NODE_ENV === 'production') throw new Error(msg);
    log.warn({ event: 'rls_bypass_warning' }, msg);
  }
  const applied = await migrateLatest();
  if (applied.length) log.info({ event: 'migrations_applied', migrations: applied }, `Migrations applied: ${applied.join(', ')}`);
  // Background deliveries (SMS, Telegram). WORKER=off to run them in another process instead.
  if (config.WORKER === 'on') startWorker();
  const server = createApp().listen(config.PORT, () => log.info({ event: 'server_started', port: config.PORT }, `API listening on port ${config.PORT}`));
  const stop = () => (stopWorker(), server.close(() => db.destroy().then(() => process.exit(0))));
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
}

main().catch((err) => {
  log.error({ event: 'startup_fatal', err }, 'Fatal startup error');
  process.exit(1);
});
