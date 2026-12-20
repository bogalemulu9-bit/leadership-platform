import { Router } from 'express';
import { forbidden } from '../../lib/errors';
import { requireAuth, requirePasswordChanged, requirePermission } from '../../middleware/auth';
import { requireModule } from '../../middleware/module';
import * as ctrl from './documents.controller';

// The document library: policies, procedures, circulars and forms, with versions, readers and sign-off.
export const documentsRouter = Router();
documentsRouter.use(requireAuth, requirePasswordChanged, requireModule('documents'), (req, _res, next) => {
  if (!req.user?.bankId) throw forbidden();
  next();
});
const ADMIN = requirePermission('admin.settings.manage');
documentsRouter.get('/setup', ADMIN, ctrl.setup);
documentsRouter.put('/setup/settings', ADMIN, ctrl.saveSettings);
documentsRouter.put('/setup/types', ADMIN, ctrl.saveTypes);
documentsRouter.get('/', ctrl.list);
documentsRouter.get('/types', ctrl.types);
documentsRouter.get('/audience', ctrl.audience);
documentsRouter.post('/', ctrl.create);
documentsRouter.get('/:id', ctrl.get);
documentsRouter.patch('/:id', ctrl.update);
documentsRouter.delete('/:id', ctrl.remove);
documentsRouter.post('/:id/publish', ctrl.publish);
documentsRouter.post('/:id/versions', ctrl.addVersion);
documentsRouter.post('/:id/confirm', ctrl.confirm);
documentsRouter.post('/:id/status', ctrl.setStatus);
documentsRouter.get('/:id/file', ctrl.fileLink);
documentsRouter.get('/:id/readers', ctrl.readers);
