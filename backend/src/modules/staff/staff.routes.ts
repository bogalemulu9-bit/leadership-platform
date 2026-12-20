import { Router } from 'express';
import { requireAuth, requirePasswordChanged, requirePermission } from '../../middleware/auth';
import { requireModule } from '../../middleware/module';
import * as ctrl from './staff.controller';

// Staff records: the leader's private notebook about people (mistakes, good work, warnings) as evidence for decisions.
// Only the author can ever read a record. Admins cannot. Nothing here is written to the shared audit log.
export const staffRouter = Router();
staffRouter.use(requireAuth, requirePasswordChanged, requireModule('staff'), requirePermission('staff.use'));
/** People in the author's unit and below, to pick from. */
staffRouter.get('/people', ctrl.getPeople);
/** One line per employee: counts by type and the latest event. */
staffRouter.get('/', ctrl.list);
staffRouter.get('/records', ctrl.getRecords);
staffRouter.post('/records', ctrl.records);
staffRouter.patch('/records/:id', ctrl.updateRecords);
staffRouter.delete('/records/:id', ctrl.removeRecords);
