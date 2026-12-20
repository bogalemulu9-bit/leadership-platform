import { Router } from 'express';
import { requireAuth, requirePasswordChanged, requirePermission } from '../../middleware/auth';
import { requireModule } from '../../middleware/module';
import { forbidden } from '../../lib/errors';
import * as ctrl from './people.controller';

// Employees, leave and attendance. Everyone in an organisation uses their own part (profile, leave, check-in);
// managers see their team; HR and the admin see everyone. What managers may see is set per organisation.
export const peopleRouter = Router();
peopleRouter.use(requireAuth, requirePasswordChanged, requireModule('people'), (req, _res, next) => {
  if (!req.user?.bankId) throw forbidden();
  next();
});

peopleRouter.get('/settings', requirePermission('admin.settings.manage'), ctrl.getSettings);
peopleRouter.put('/settings', requirePermission('admin.settings.manage'), ctrl.saveSettings);
peopleRouter.put('/units/:id/location', ctrl.setLocation);

peopleRouter.get('/leave/mine', ctrl.myLeave);
peopleRouter.get('/leave/inbox', ctrl.leaveInbox);
peopleRouter.post('/leave', ctrl.requestLeave);
peopleRouter.post('/leave/adjust', ctrl.adjust);
peopleRouter.post('/leave/:id/decide', ctrl.decide);
peopleRouter.post('/leave/:id/cancel', ctrl.cancel);

peopleRouter.get('/attendance/mine', ctrl.myAttendance);
peopleRouter.get('/attendance/day', ctrl.dayView);
peopleRouter.get('/attendance/month', ctrl.month);
peopleRouter.post('/attendance/timesheet-link', ctrl.timesheetLink);
peopleRouter.post('/attendance/check-in', ctrl.checkIn);
peopleRouter.post('/attendance/check-out', ctrl.checkOut);
peopleRouter.put('/attendance/mark', ctrl.mark);
peopleRouter.post('/attendance/import', ctrl.importCsv);

peopleRouter.get('/', ctrl.list);
peopleRouter.get('/:id', ctrl.get);
peopleRouter.patch('/:id', ctrl.update);
peopleRouter.get('/:id/leave', ctrl.personLeave);
