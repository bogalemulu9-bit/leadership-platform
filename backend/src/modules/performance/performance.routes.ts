import { Router } from 'express';
import { forbidden } from '../../lib/errors';
import { requireAuth, requirePasswordChanged, requirePermission } from '../../middleware/auth';
import { requireModule } from '../../middleware/module';
import * as ctrl from './performance.controller';

// Performance management: the organisation's KPIs, KPIs per position, targets, monthly results, scores and evaluations.
// Everyone sees their own scorecard; managers their team's; HR and the admin everyone's.
export const performanceRouter = Router();
performanceRouter.use(requireAuth, requirePasswordChanged, requireModule('performance'), (req, _res, next) => {
  if (!req.user?.bankId) throw forbidden();
  next();
});

const ADMIN = requirePermission('admin.settings.manage');
performanceRouter.get('/setup', ADMIN, ctrl.setup);
performanceRouter.put('/settings', ADMIN, ctrl.settings);
performanceRouter.post('/kpis', ADMIN, ctrl.addKpi);
performanceRouter.patch('/kpis/:id', ADMIN, ctrl.updateKpi);
performanceRouter.delete('/kpis/:id', ADMIN, ctrl.removeKpi);
performanceRouter.put('/position-kpis', ADMIN, ctrl.positionKpis);

performanceRouter.get('/team', ctrl.team);
performanceRouter.post('/team-link', ctrl.teamLink);
performanceRouter.get('/scorecard/:userId', ctrl.scorecard);
performanceRouter.put('/targets', ctrl.targets);
performanceRouter.put('/results', ctrl.result);
performanceRouter.post('/results/confirm', ctrl.confirm);
performanceRouter.post('/evaluations/self', ctrl.self);
performanceRouter.post('/evaluations/rate', ctrl.rate);
performanceRouter.post('/evaluations/acknowledge', ctrl.acknowledge);
performanceRouter.post('/evaluations/review', ctrl.review);
