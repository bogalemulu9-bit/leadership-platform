import { Router } from 'express';
import { requireAuth, requirePasswordChanged, requirePermission } from '../../middleware/auth';
import { requireModule } from '../../middleware/module';
import * as ctrl from './reports.controller';

// Reports a person owes Head Office. Due dates are worked out from each schedule; only submissions are stored.
export const reportsRouter = Router();
reportsRouter.use(requireAuth, requirePasswordChanged, requireModule('reports'), requirePermission('reports.use'));
reportsRouter.get('/schedules', ctrl.getSchedules);
reportsRouter.post('/schedules', ctrl.schedules);
reportsRouter.patch('/schedules/:id', ctrl.updateSchedules);
reportsRouter.get('/due', ctrl.getDue);
reportsRouter.post('/submit', ctrl.submit);
reportsRouter.post('/unsubmit', ctrl.unsubmit);
