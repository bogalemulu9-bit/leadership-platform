import { Router } from 'express';
import { requireAuth, requirePasswordChanged, requirePermission } from '../../middleware/auth';
import { requireModule } from '../../middleware/module';
import * as ctrl from './vips.controller';

// VIP list: senior people (CEO, VPs) who agreed to receive short SMS alerts. Not app users.
// A VIP without recorded consent, or who opted out, can never receive a broadcast.
export const vipsRouter = Router();
vipsRouter.use(requireAuth, requirePasswordChanged, requireModule('broadcasts'), requirePermission('vip.sms'));
vipsRouter.get('/', ctrl.list);
vipsRouter.post('/', ctrl.create);
vipsRouter.patch('/:id', ctrl.update);
vipsRouter.delete('/:id', ctrl.remove);
