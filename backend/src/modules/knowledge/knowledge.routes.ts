import { Router } from 'express';
import { forbidden } from '../../lib/errors';
import { requireAuth, requirePasswordChanged, requirePermission } from '../../middleware/auth';
import { requireModule } from '../../middleware/module';
import * as ctrl from './knowledge.controller';

// The knowledge base: questions and answers, how-to guides and lessons learned.
export const knowledgeRouter = Router();
knowledgeRouter.use(requireAuth, requirePasswordChanged, requireModule('knowledge'), (req, _res, next) => {
  if (!req.user?.bankId) throw forbidden();
  next();
});
const ADMIN = requirePermission('admin.settings.manage');
knowledgeRouter.get('/setup', ADMIN, ctrl.setup);
knowledgeRouter.put('/setup/settings', ADMIN, ctrl.saveSettings);
knowledgeRouter.put('/setup/topics', ADMIN, ctrl.saveTopics);
knowledgeRouter.get('/', ctrl.list);
knowledgeRouter.get('/topics', ctrl.topics);
knowledgeRouter.post('/', ctrl.create);
knowledgeRouter.get('/:id', ctrl.get);
knowledgeRouter.patch('/:id', ctrl.update);
knowledgeRouter.delete('/:id', ctrl.remove);
knowledgeRouter.post('/:id/submit', ctrl.submit);
knowledgeRouter.post('/:id/review', ctrl.review);
knowledgeRouter.post('/:id/feedback', ctrl.feedback);
knowledgeRouter.post('/:id/status', ctrl.setStatus);
