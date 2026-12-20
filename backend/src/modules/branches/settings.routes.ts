import { Router } from 'express';
import { requireAuth, requirePermission } from '../../middleware/auth';
import * as ctrl from './settings.controller';

// Bank Admin: KPIs, file column names, flag level and the visit checklist.
export const branchSettingsRouter = Router();
branchSettingsRouter.use(requireAuth, requirePermission('admin.settings.manage'));
branchSettingsRouter.get('/', ctrl.list);
branchSettingsRouter.post('/kpis', ctrl.kpis);
branchSettingsRouter.patch('/kpis/:id', ctrl.updateKpis);
/** Column names in the bank's own export, e.g. "Total Deposit (Actual)". Empty = use the default name. */
branchSettingsRouter.put('/mappings/:kind', ctrl.setMappings);
branchSettingsRouter.put('/threshold', ctrl.setThreshold);
/** Replace the checklist. Items keep their key when the text is unchanged, so old visits still read correctly. */
branchSettingsRouter.put('/checklist', ctrl.setChecklist);
