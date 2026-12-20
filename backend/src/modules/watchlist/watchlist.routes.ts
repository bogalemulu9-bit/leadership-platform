import { Router } from 'express';
import { requireAuth, requirePasswordChanged, requirePermission } from '../../middleware/auth';
import { requireModule } from '../../middleware/module';
import * as ctrl from './watchlist.controller';

// Loan & NPL watchlist: overdue loans by branch. Names and amounts only: never account numbers.
export const watchlistRouter = Router();
watchlistRouter.use(requireAuth, requirePasswordChanged, requireModule('watchlist'), requirePermission('watchlist.use'));
watchlistRouter.get('/branches', ctrl.getBranches);
watchlistRouter.get('/', ctrl.list);
watchlistRouter.post('/', ctrl.create);
watchlistRouter.patch('/:id', ctrl.update);
watchlistRouter.post('/:id/resolve', ctrl.resolve);
