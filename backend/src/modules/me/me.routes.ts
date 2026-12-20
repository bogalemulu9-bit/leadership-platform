import { Router } from 'express';
import { requireAuth } from '../../middleware/auth';
import * as ctrl from './me.controller';

export const meRouter = Router();
meRouter.use(requireAuth);
/** Everything the app needs after sign-in: profile, role label, unit, bank branding, modules, permissions, settings. */
meRouter.get('/', ctrl.list);
meRouter.patch('/settings', ctrl.updateSettings);
meRouter.patch('/profile', ctrl.updateProfile);
meRouter.post('/devices', ctrl.devices);
/** Sign-out on a phone: stop pushing to it. */
meRouter.post('/devices/remove', ctrl.devicesRemove);
meRouter.get('/devices', ctrl.getDevices);
/** Branches in the user's area, for pickers (visits, findings, watchlist, customers). */
meRouter.get('/branches', ctrl.getBranches);
