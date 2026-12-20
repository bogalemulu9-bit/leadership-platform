import { Router } from 'express';
import { requireAuth, requirePasswordChanged, requirePermission } from '../../middleware/auth';
import { requireModule } from '../../middleware/module';
import * as ctrl from './broadcasts.controller';

// Broadcast: one message to many people, by app notification, SMS and/or the bank's Telegram groups.
// Senders reach only their own unit and below. The VIP list is SMS-only and needs recorded consent.
export const broadcastsRouter = Router();
broadcastsRouter.use(requireAuth, requirePasswordChanged, requireModule('broadcasts'), requirePermission('broadcasts.send'));
/** What the compose screen needs: who you can reach, which channels are connected. */
broadcastsRouter.get('/options', ctrl.getOptions);
broadcastsRouter.post('/preview', ctrl.preview);
broadcastsRouter.post('/', ctrl.create);
broadcastsRouter.get('/', ctrl.list);
broadcastsRouter.get('/:id', ctrl.get);
