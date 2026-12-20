import { Router } from 'express';
import { requireAuth, requirePasswordChanged, requirePermission } from '../../middleware/auth';
import { requireModule } from '../../middleware/module';
import * as ctrl from './tasks.controller';

export const tasksRouter = Router();
tasksRouter.use(requireAuth, requirePasswordChanged, requireModule('tasks'), requirePermission('tasks.use'));
tasksRouter.get('/', ctrl.list);
/** People the user can choose in "Assign to". */
tasksRouter.get('/assignees', ctrl.getAssignees);
tasksRouter.post('/', ctrl.create);
tasksRouter.get('/:id', ctrl.get);
tasksRouter.patch('/:id', ctrl.update);
/** Change status (assignee or creator), with an optional comment. The other person is notified. */
tasksRouter.post('/:id/status', ctrl.status);
tasksRouter.post('/:id/comments', ctrl.comments);
tasksRouter.delete('/:id', ctrl.remove);
