import { hasPermission, type Permission } from '@blp/shared';
import { Router, type NextFunction, type Request, type Response } from 'express';
import { forbidden } from '../../lib/errors';
import { requireAuth, requirePasswordChanged, requirePermission } from '../../middleware/auth';
import { requireModule } from '../../middleware/module';
import * as ctrl from './visitors.controller';

// Visitors and reception: the gate registers who came, the assistant queues them, the leader sees them on Today.
export const visitorsRouter = Router();

/** Any one of these permissions is enough. */
const anyOf =
  (...perms: Permission[]) =>
  (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user || !perms.some((p) => hasPermission(req.user!.role, p))) throw forbidden();
    next();
  };

const GATE_OR_QUEUE = anyOf('visitors.gate', 'visitors.queue', 'visitors.receive');
const QUEUE = anyOf('visitors.queue', 'visitors.receive');

visitorsRouter.use(requireAuth, requirePasswordChanged, requireModule('visitors'));
visitorsRouter.get('/settings', requirePermission('admin.settings.manage'), ctrl.getSettings);
visitorsRouter.put('/settings', requirePermission('admin.settings.manage'), ctrl.saveSettings);
visitorsRouter.get('/report', anyOf('visitors.receive', 'visitors.queue', 'dashboard.view', 'admin.settings.manage'), ctrl.report);

visitorsRouter.get('/meta', GATE_OR_QUEUE, ctrl.meta);
visitorsRouter.get('/hosts', GATE_OR_QUEUE, ctrl.hosts);
visitorsRouter.get('/gate', requirePermission('visitors.gate'), ctrl.gate);
visitorsRouter.post('/', GATE_OR_QUEUE, ctrl.register);
visitorsRouter.post('/appointments', GATE_OR_QUEUE, ctrl.book);
visitorsRouter.post('/:id/left', GATE_OR_QUEUE, ctrl.left);

visitorsRouter.get('/queue', QUEUE, ctrl.queue);
visitorsRouter.get('/history', QUEUE, ctrl.history);
visitorsRouter.post('/:id/accept', QUEUE, ctrl.accept);
visitorsRouter.post('/:id/call', QUEUE, ctrl.call);
visitorsRouter.post('/:id/start', QUEUE, ctrl.start);
visitorsRouter.post('/:id/done', QUEUE, ctrl.done);
visitorsRouter.post('/:id/decline', QUEUE, ctrl.decline);
visitorsRouter.post('/:id/redirect', QUEUE, ctrl.redirect);
visitorsRouter.post('/:id/reschedule', QUEUE, ctrl.reschedule);
visitorsRouter.patch('/:id/note', requirePermission('visitors.receive'), ctrl.note);
