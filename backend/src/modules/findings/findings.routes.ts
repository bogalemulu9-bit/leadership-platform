import { Router } from 'express';
import { requireAuth, requirePasswordChanged, requirePermission } from '../../middleware/auth';
import { requireModule } from '../../middleware/module';
import * as ctrl from './findings.controller';

// Audit findings from internal audit, the regulator or own visits, tracked to closure with evidence.
export const findingsRouter = Router();
findingsRouter.use(requireAuth, requirePasswordChanged, requireModule('findings'), requirePermission('findings.use'));
findingsRouter.get('/', ctrl.list);
findingsRouter.post('/', ctrl.create);
findingsRouter.get('/:id', ctrl.get);
findingsRouter.patch('/:id', ctrl.update);
/** Open -> In progress -> Closed. Closing needs a note on what was done; evidence is optional. */
findingsRouter.post('/:id/status', ctrl.status);
findingsRouter.post('/:id/tasks', ctrl.tasks);
findingsRouter.delete('/:id', ctrl.remove);
