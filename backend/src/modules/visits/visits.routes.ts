import { hasPermission } from '@blp/shared';
import { Router } from 'express';
import { forbidden } from '../../lib/errors';
import { requireAuth, requirePasswordChanged } from '../../middleware/auth';
import { requireModule } from '../../middleware/module';
import * as ctrl from './visits.controller';

// Branch visit checklist. Visitors (directors, area managers, area officers) plan and record visits;
// people at the branch and above can read them.
export const visitsRouter = Router();
visitsRouter.use(requireAuth, requirePasswordChanged, requireModule('visits'), (req, _res, next) => {
  const r = req.user!.role;
  if (!hasPermission(r, 'visits.use') && !hasPermission(r, 'dashboard.view')) throw forbidden();
  next();
});
visitsRouter.get('/', ctrl.list);
visitsRouter.post('/', ctrl.create);
visitsRouter.get('/:id', ctrl.get);
/** Save answers as you go (works offline-first: the app sends what it has). */
visitsRouter.put('/:id/answers', ctrl.setAnswers);
visitsRouter.post('/:id/complete', ctrl.complete);
visitsRouter.post('/:id/cancel', ctrl.cancel);
/** One tap from an issue: a task for someone at the branch, or an audit finding to track to closure. */
visitsRouter.post('/:id/issues/:itemKey/:what', ctrl.issues);
