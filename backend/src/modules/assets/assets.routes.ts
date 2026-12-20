import { Router } from 'express';
import { forbidden } from '../../lib/errors';
import { requireAuth, requirePasswordChanged, requirePermission } from '../../middleware/auth';
import { requireModule } from '../../middleware/module';
import * as ctrl from './assets.controller';

// The asset register: equipment per office, who holds it, condition, service and repairs.
export const assetsRouter = Router();
assetsRouter.use(requireAuth, requirePasswordChanged, requireModule('assets'), (req, _res, next) => {
  if (!req.user?.bankId) throw forbidden();
  next();
});
const ADMIN = requirePermission('admin.settings.manage');
assetsRouter.get('/setup', ADMIN, ctrl.setup);
assetsRouter.put('/setup/settings', ADMIN, ctrl.saveSettings);
assetsRouter.put('/setup/categories', ADMIN, ctrl.saveCategories);
assetsRouter.get('/', ctrl.list);
assetsRouter.get('/categories', ctrl.categories);
assetsRouter.get('/people', ctrl.people);
assetsRouter.post('/', ctrl.create);
assetsRouter.post('/export-link', ctrl.exportLink);
assetsRouter.get('/:id', ctrl.get);
assetsRouter.patch('/:id', ctrl.update);
assetsRouter.post('/:id/actions', ctrl.act);
assetsRouter.post('/:id/fault', ctrl.fault);
