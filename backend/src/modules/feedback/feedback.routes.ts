import { Router } from 'express';
import { requireAuth, requirePasswordChanged } from '../../middleware/auth';
import * as ctrl from './feedback.controller';

// In-app feedback for the pilot: anyone reports a problem or an idea in a few words;
// the Bank Admin (and the Super Admin, across banks) sees the list and answers with a status.
export const feedbackRouter = Router();
feedbackRouter.use(requireAuth, requirePasswordChanged);
feedbackRouter.post('/', ctrl.create);
feedbackRouter.get('/mine', ctrl.getMine);
/** Bank Admin: this bank. Super Admin: every bank. */
feedbackRouter.get('/', ctrl.list);
feedbackRouter.patch('/:id', ctrl.update);
