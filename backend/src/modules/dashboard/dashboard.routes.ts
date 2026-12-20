import { Router } from 'express';
import { requireAuth, requirePasswordChanged, requirePermission } from '../../middleware/auth';
import { requireModule } from '../../middleware/module';
import * as ctrl from './dashboard.controller';

// Branch dashboard: plan, actual and % of plan per KPI for every branch in the user's area, from the weekly uploads.
export const dashboardRouter = Router();
dashboardRouter.use(requireAuth, requirePasswordChanged, requireModule('dashboard'), requirePermission('dashboard.view'));
dashboardRouter.get('/branches', ctrl.getBranches);
/** One branch: latest figures, 12-period trend per KPI, and what else is open there. */
dashboardRouter.get('/branches/:unitId', ctrl.getBranch);
