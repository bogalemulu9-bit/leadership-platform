import { Router } from 'express';
import { requireAuth } from '../../middleware/auth';
import * as ctrl from './notifications.controller';

export const notificationsRouter = Router();
notificationsRouter.use(requireAuth);
notificationsRouter.get('/', ctrl.list);
notificationsRouter.post('/:id/read', ctrl.read);
notificationsRouter.post('/read-all', ctrl.readAll);
