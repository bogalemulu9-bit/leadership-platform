import { Router } from 'express';
import { requireAuth, requirePasswordChanged, requirePermission } from '../../middleware/auth';
import { requireModule } from '../../middleware/module';
import * as ctrl from './appointments.controller';

// Each person's own calendar. Personal appointments never leave their owner.
export const appointmentsRouter = Router();
appointmentsRouter.use(requireAuth, requirePasswordChanged, requireModule('appointments'), requirePermission('calendar.use'));
appointmentsRouter.get('/', ctrl.list);
appointmentsRouter.post('/', ctrl.create);
appointmentsRouter.get('/:id', ctrl.get);
appointmentsRouter.patch('/:id', ctrl.update);
appointmentsRouter.delete('/:id', ctrl.remove);
