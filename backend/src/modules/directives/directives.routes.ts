import { Router } from 'express';
import { requireAuth, requirePasswordChanged, requirePermission } from '../../middleware/auth';
import { requireModule } from '../../middleware/module';
import * as ctrl from './directives.controller';

// Instructions from Head Office. Shared with everyone in the creator's unit and the units below it.
export const directivesRouter = Router();
directivesRouter.use(requireAuth, requirePasswordChanged, requireModule('directives'), requirePermission('directives.use'));
directivesRouter.get('/', ctrl.list);
directivesRouter.post('/', ctrl.create);
directivesRouter.get('/:id', ctrl.get);
directivesRouter.patch('/:id', ctrl.update);
directivesRouter.post('/:id/status', ctrl.status);
/** Create a task linked to the directive. */
directivesRouter.post('/:id/tasks', ctrl.tasks);
directivesRouter.delete('/:id', ctrl.remove);
