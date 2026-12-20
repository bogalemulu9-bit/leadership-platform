import { Router } from 'express';
import { requireAuth, requirePasswordChanged, requirePermission } from '../../middleware/auth';
import { requireModule } from '../../middleware/module';
import * as ctrl from './customers.controller';

// Key customers: big depositors and borrowers to keep in touch with. No account numbers.
export const customersRouter = Router();
customersRouter.use(requireAuth, requirePasswordChanged, requireModule('customers'), requirePermission('customers.use'));
customersRouter.get('/', ctrl.list);
customersRouter.post('/', ctrl.create);
customersRouter.patch('/:id', ctrl.update);
/** "I called them": last contact today, next contact in N days (default 30). */
customersRouter.post('/:id/contacted', ctrl.contacted);
customersRouter.delete('/:id', ctrl.remove);
