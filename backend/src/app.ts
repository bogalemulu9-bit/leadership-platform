import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import crypto from 'node:crypto';
import path from 'node:path';
import pinoHttp from 'pino-http';
import { config, isTest } from './config';
import { db } from './db/knex';
import { AppError } from './lib/errors';
import { errorHandler } from './middleware/error';
import { idempotency } from './middleware/idempotency';
import { adminRouter } from './modules/admin/admin.routes';
import { aiRouter } from './modules/ai/ai.routes';
import { appointmentsRouter } from './modules/appointments/appointments.routes';
import { authRouter } from './modules/auth/auth.routes';
import { branchSettingsRouter } from './modules/branches/settings.routes';
import './modules/broadcasts/broadcasts.jobs';
import { broadcastsRouter } from './modules/broadcasts/broadcasts.routes';
import { vipsRouter } from './modules/broadcasts/vips.routes';
import { connectionsRouter } from './modules/connections/connections.routes';
import { contactsRouter } from './modules/contacts/contacts.routes';
import { customersRouter } from './modules/customers/customers.routes';
import { dashboardRouter } from './modules/dashboard/dashboard.routes';
import { directivesRouter } from './modules/directives/directives.routes';
import { feedbackRouter } from './modules/feedback/feedback.routes';
import { guideImagesRouter, guideRouter } from './modules/guide/guide.routes';
import { knowledgeRouter } from './modules/knowledge/knowledge.routes';
import { complaintsRouter } from './modules/complaints/complaints.routes';
import { documentsRouter } from './modules/documents/documents.routes';
import { assetsRouter } from './modules/assets/assets.routes';
import { budgetRouter } from './modules/budget/budget.routes';
import { approvalsRouter } from './modules/approvals/approvals.routes';
import { filesRouter } from './modules/files/files.routes';
import { publicRouter } from './modules/files/public.routes';
import { findingsRouter } from './modules/findings/findings.routes';
import { hubRouter } from './modules/hub/hub.routes';
import { telegramHookRouter } from './modules/hub/telegram-hook.routes';
import { letterFileRouter, shareRouter, verifyRouter } from './modules/letters/letters-public.routes';
import { lettersRouter } from './modules/letters/letters.routes';
import { mailRouter } from './modules/mail/mail.routes';
import { microsoftConnectionRouter, microsoftHookRouter, microsoftMailRouter } from './modules/mail/microsoft.routes';
import { meRouter } from './modules/me/me.routes';
import { notesRouter } from './modules/notes/notes.routes';
import { notificationsRouter } from './modules/notifications/notifications.routes';
import { onboardingRouter } from './modules/onboarding/onboarding.routes';
import { platformRouter } from './modules/platform/platform.routes';
import { reportsRouter } from './modules/reports/reports.routes';
import { staffRouter } from './modules/staff/staff.routes';
import { tasksRouter } from './modules/tasks/tasks.routes';
import { todayRouter } from './modules/today/today.routes';
import { downloadRouter } from './modules/uploads/download-public.routes';
import { uploadsRouter } from './modules/uploads/uploads.routes';
import { visitsRouter } from './modules/visits/visits.routes';
import { visitorsRouter } from './modules/visitors/visitors.routes';
import { peopleRouter } from './modules/people/people.routes';
import { performanceRouter } from './modules/performance/performance.routes';
import { projectsRouter } from './modules/projects/projects.routes';
import './modules/visitors/visitors.jobs';
import { watchlistRouter } from './modules/watchlist/watchlist.routes';

export function createApp() {
  const app = express();
  if (config.NODE_ENV === 'production') app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          'img-src': ["'self'", 'data:', 'blob:'],
          'connect-src': ["'self'", 'blob:', 'data:'],
          // unsafe-inline is only needed when serving the web SPA bundle (WEB_DIR); pure API mode omits it.
          'script-src': process.env.WEB_DIR ? ["'self'", "'unsafe-inline'"] : ["'self'"],
        },
      },
      // Allow images and other assets to be loaded by the frontend even when it runs on a different
      // origin (e.g. Expo dev server on :8081 while API runs on :4000).
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    }),
  );
  const origins = config.CORS_ORIGINS.split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (origins.length) app.use(cors({ origin: origins }));
  app.use(express.json({ limit: '1mb' }));
  if (!isTest)
    app.use(
      pinoHttp({
        genReqId: (req) => (req.headers['x-request-id'] as string) ?? crypto.randomUUID(),
        redact: ['req.headers.authorization', 'req.body.password', 'req.body.pin', 'req.body.refreshToken'],
        customSuccessMessage: (_req, res) => `${res.statusCode}`,
      }),
    );

  // Health for monitors and the smoke test: database reachable, latest migration, queued jobs.
  app.get('/api/health', async (_req, res) => {
    try {
      const r = await db.raw(
        `select (select max(name) from knex_migrations) as migration,
                (select count(*) from jobs where status = 'queued') as queued,
                (select count(*) from jobs where status = 'failed' and done_at > now() - interval '1 day') as failed_today,
                (select max(done_at) from jobs where status = 'done') as worker_last_seen`,
      );
      const row = r.rows[0];
      const workerLastSeen: Date | null = row.workerLastSeen ?? row.worker_last_seen ?? null;
      const workerStale = workerLastSeen ? Date.now() - new Date(workerLastSeen).getTime() > 10 * 60_000 : false;
      res.json({
        ok: true,
        version: '3.2',
        migration: row.migration,
        jobs: { queued: Number(row.queued), failedToday: Number(row.failedToday ?? row.failed_today ?? 0) },
        worker: { lastSeenAt: workerLastSeen, stale: workerStale },
      });
    } catch {
      res.status(503).json({ ok: false, error: 'database not reachable' });
    }
  });

  const v1 = express.Router();
  v1.use(idempotency);
  v1.use('/auth', authRouter);
  v1.use('/me', meRouter);
  v1.use('/platform', platformRouter);
  v1.use('/admin', adminRouter);
  v1.use('/files', filesRouter);
  v1.use('/public', publicRouter);
  v1.use('/public', letterFileRouter);
  v1.use('/public', downloadRouter);
  v1.use('/notifications', notificationsRouter);
  v1.use('/today', todayRouter);
  v1.use('/tasks', tasksRouter);
  v1.use('/appointments', appointmentsRouter);
  v1.use('/visitors', visitorsRouter);
  v1.use('/people', peopleRouter);
  v1.use('/performance', performanceRouter);
  v1.use('/projects', projectsRouter);
  v1.use('/approvals', approvalsRouter);
  v1.use('/budget', budgetRouter);
  v1.use('/assets', assetsRouter);
  v1.use('/documents', documentsRouter);
  v1.use('/complaints', complaintsRouter);
  v1.use('/knowledge', knowledgeRouter);
  v1.use('/guide', guideRouter);
  v1.use('/notes', notesRouter);
  v1.use('/directives', directivesRouter);
  v1.use('/reports', reportsRouter);
  v1.use('/contacts', contactsRouter);
  v1.use('/letters', lettersRouter);
  v1.use('/uploads', uploadsRouter);
  v1.use('/branch-settings', branchSettingsRouter);
  v1.use('/dashboard', dashboardRouter);
  v1.use('/watchlist', watchlistRouter);
  v1.use('/visits', visitsRouter);
  v1.use('/findings', findingsRouter);
  v1.use('/customers', customersRouter);
  v1.use('/staff', staffRouter);
  v1.use('/connections', connectionsRouter);
  v1.use('/vips', vipsRouter);
  v1.use('/broadcasts', broadcastsRouter);
  v1.use('/hub', hubRouter);
  v1.use('/hooks', telegramHookRouter);
  v1.use('/hooks', microsoftHookRouter);
  v1.use('/mail/microsoft', microsoftMailRouter);
  v1.use('/connections/microsoft', microsoftConnectionRouter);
  v1.use('/mail', mailRouter);
  v1.use('/onboarding', onboardingRouter);
  v1.use('/feedback', feedbackRouter);
  v1.use('/ai', aiRouter);
  v1.use((_req, _res) => {
    throw new AppError('NOT_FOUND', 'This address does not exist');
  });
  app.use('/api/v1', v1);
  // Pictures of the user guide (see modules/guide).
  app.use('/guide-images', guideImagesRouter);

  // Public letter pages: /l/<token> for people a letter was shared with, /v/<code> to check a letter is genuine.
  app.use('/l', shareRouter);
  app.use('/v', verifyRouter);

  // Optional: serve the web build of the app from the same server (WEB_DIR=../mobile/dist).
  if (process.env.WEB_DIR) {
    const dir = path.resolve(process.env.WEB_DIR);
    app.use(express.static(dir, { index: false, maxAge: '1h' }));
    app.get(/^(?!\/api\/).*/, (_req, res) => res.sendFile(path.join(dir, 'index.html')));
  }

  app.use(errorHandler);
  return app;
}
