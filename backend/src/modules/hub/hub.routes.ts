import { Router } from 'express';
import { requireAuth, requirePasswordChanged, requirePermission } from '../../middleware/auth';
import { requireModule } from '../../middleware/module';
import * as ctrl from './hub.controller';

// Communication hub: built-in team groups (one per region, area and branch, members follow the structure)
// and the bank's Telegram groups, in one list.
export const hubRouter = Router();
hubRouter.use(requireAuth, requirePasswordChanged, requireModule('hub'), requirePermission('hub.use'));
hubRouter.get('/', ctrl.list);
hubRouter.get('/:id/messages', ctrl.getMessages);
hubRouter.post('/:id/messages', ctrl.messages);
hubRouter.get('/:id/members', ctrl.getMembers);
/**
 * Connect a Telegram group: get a code, add the bank's bot to the group, then send "/connect CODE" in the group.
 * The group is then shown to everyone in the chosen unit.
 */
hubRouter.post('/telegram', ctrl.telegram);
hubRouter.get('/telegram/pending', ctrl.getTelegramPending);
hubRouter.delete('/telegram/:id', ctrl.removeTelegram);
