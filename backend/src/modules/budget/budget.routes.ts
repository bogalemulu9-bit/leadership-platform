import { Router } from 'express';
import { forbidden } from '../../lib/errors';
import { requireAuth, requirePasswordChanged, requirePermission } from '../../middleware/auth';
import { requireModule } from '../../middleware/module';
import * as ctrl from './budget.controller';

// Budget and expenses: each office's yearly budget per category, and expenses against it.
// Everyone records their own expenses; the admin and heads see budgets for their part of the structure.
export const budgetRouter = Router();
budgetRouter.use(requireAuth, requirePasswordChanged, requireModule('budget'), (req, _res, next) => {
  if (!req.user?.bankId) throw forbidden();
  next();
});
const ADMIN = requirePermission('admin.settings.manage');
budgetRouter.get('/setup', ADMIN, ctrl.setup);
budgetRouter.put('/setup/settings', ADMIN, ctrl.saveSettings);
budgetRouter.put('/setup/categories', ADMIN, ctrl.saveCategories);
budgetRouter.get('/', ctrl.overview);
budgetRouter.put('/lines', ctrl.setLines);
budgetRouter.get('/categories', ctrl.categories);
budgetRouter.get('/expenses', ctrl.expenses);
budgetRouter.post('/expenses', ctrl.createExpense);
budgetRouter.get('/expenses/:id/receipts/:fid/link', ctrl.receiptLink);
budgetRouter.post('/export-link', ctrl.exportLink);
