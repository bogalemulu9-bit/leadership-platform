import { Router } from 'express';
import { forbidden } from '../../lib/errors';
import { requireAuth, requirePasswordChanged, requirePermission } from '../../middleware/auth';
import { requireModule } from '../../middleware/module';
import * as ctrl from './approvals.controller';

// Approvals: requests that go through the approval steps of their type. Everyone in an organisation can send one;
// the organisation admin sets up the request types (the Super Admin does the same from the platform).
export const approvalsRouter = Router();
approvalsRouter.use(requireAuth, requirePasswordChanged, requireModule('approvals'), (req, _res, next) => {
  if (!req.user?.bankId) throw forbidden();
  next();
});
const ADMIN = requirePermission('admin.settings.manage');
approvalsRouter.get('/setup', ADMIN, ctrl.setup);
approvalsRouter.post('/setup/types', ADMIN, ctrl.addType);
approvalsRouter.patch('/setup/types/:id', ADMIN, ctrl.updateType);
approvalsRouter.delete('/setup/types/:id', ADMIN, ctrl.removeType);
approvalsRouter.get('/', ctrl.list);
approvalsRouter.get('/types', ctrl.types);
approvalsRouter.get('/preview', ctrl.preview);
approvalsRouter.post('/', ctrl.submit);
approvalsRouter.get('/:id', ctrl.get);
approvalsRouter.post('/:id/decide', ctrl.decide);
approvalsRouter.post('/:id/resubmit', ctrl.resubmit);
approvalsRouter.post('/:id/cancel', ctrl.cancel);
approvalsRouter.post('/:id/reassign', ctrl.reassign);
approvalsRouter.post('/:id/files', ctrl.addFile);
approvalsRouter.get('/:id/files/:fid/link', ctrl.fileLink);
