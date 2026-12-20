import { hasPermission } from '@blp/shared';
import { Router } from 'express';
import { forbidden } from '../../lib/errors';
import { requireAuth, requirePasswordChanged } from '../../middleware/auth';
import { requireModule } from '../../middleware/module';
import * as ctrl from './projects.controller';

// Projects: a team, milestones, a budget, progress updates and tasks. For everyone who uses tasks, and the admin.
export const projectsRouter = Router();
projectsRouter.use(requireAuth, requirePasswordChanged, requireModule('projects'), (req, _res, next) => {
  if (!req.user?.bankId || !(hasPermission(req.user.role, 'tasks.use') || req.user.role === 'bank_admin')) throw forbidden();
  next();
});
projectsRouter.get('/', ctrl.list);
projectsRouter.post('/', ctrl.create);
projectsRouter.get('/:id', ctrl.get);
projectsRouter.patch('/:id', ctrl.update);
projectsRouter.delete('/:id', ctrl.remove);
projectsRouter.put('/:id/members', ctrl.members);
projectsRouter.post('/:id/milestones', ctrl.addMilestone);
projectsRouter.patch('/:id/milestones/:mid', ctrl.updateMilestone);
projectsRouter.delete('/:id/milestones/:mid', ctrl.removeMilestone);
projectsRouter.post('/:id/updates', ctrl.addUpdate);
projectsRouter.post('/:id/tasks', ctrl.addTask);
