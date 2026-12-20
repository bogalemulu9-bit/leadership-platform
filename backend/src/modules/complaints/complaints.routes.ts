import { Router } from 'express';
import { forbidden } from '../../lib/errors';
import { registerSchedule } from '../../lib/jobs';
import { requireAuth, requirePasswordChanged, requirePermission } from '../../middleware/auth';
import { requireModule } from '../../middleware/module';
import * as ctrl from './complaints.controller';
import { escalateOverdue } from './complaints.model';

// Complaints and incidents: customer complaints and internal incidents per office.
export const complaintsRouter = Router();
complaintsRouter.use(requireAuth, requirePasswordChanged, requireModule('complaints'), (req, _res, next) => {
  if (!req.user?.bankId) throw forbidden();
  next();
});
const ADMIN = requirePermission('admin.settings.manage');
complaintsRouter.get('/setup', ADMIN, ctrl.setup);
complaintsRouter.put('/setup/settings', ADMIN, ctrl.saveSettings);
complaintsRouter.put('/setup/categories', ADMIN, ctrl.saveCategories);
complaintsRouter.get('/', ctrl.list);
complaintsRouter.get('/categories', ctrl.categories);
complaintsRouter.get('/people', ctrl.people);
complaintsRouter.get('/report', ctrl.report);
complaintsRouter.post('/export-link', ctrl.exportLink);
complaintsRouter.post('/', ctrl.create);
complaintsRouter.get('/:id', ctrl.get);
complaintsRouter.post('/:id/actions', ctrl.act);

// Overdue cases are escalated to the manager above, checked every hour by the worker.
registerSchedule('case-escalation', 60 * 60_000, () => escalateOverdue());
