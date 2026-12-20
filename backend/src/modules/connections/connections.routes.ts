import { Router } from 'express';
import { requireAuth, requirePermission } from '../../middleware/auth';
import * as ctrl from './connections.controller';

// Bank Admin: connect the bank's SMS provider and Telegram bot. Secrets are encrypted and never sent back.
export const connectionsRouter = Router();
connectionsRouter.use(requireAuth, requirePermission('admin.settings.manage'));
connectionsRouter.get('/', ctrl.list);
connectionsRouter.put('/sms', ctrl.setSms);
/** Send one SMS now, to check the connection. */
connectionsRouter.post('/sms/test', ctrl.smsTest);
connectionsRouter.delete('/sms', ctrl.removeSms);
/** Connect the bank's Telegram bot (made with @BotFather). Sets the webhook so group messages reach the app. */
connectionsRouter.put('/telegram', ctrl.setTelegram);
connectionsRouter.delete('/telegram', ctrl.removeTelegram);
// ---------------- AI assistant ----------------
connectionsRouter.get('/ai', ctrl.getAi);
connectionsRouter.put('/ai', ctrl.setAi);
connectionsRouter.post('/ai/test', ctrl.aiTest);
connectionsRouter.get('/ai/usage', ctrl.getAiUsage);
connectionsRouter.get('/ai/setup', ctrl.aiSetup);
connectionsRouter.put('/ai/policy', ctrl.aiPolicy);
connectionsRouter.post('/ai/models', ctrl.aiModels);
connectionsRouter.post('/ai/services', ctrl.aiAdd);
connectionsRouter.patch('/ai/services/:id', ctrl.aiUpdate);
connectionsRouter.delete('/ai/services/:id', ctrl.aiRemove);
connectionsRouter.post('/ai/services/:id/test', ctrl.aiTestOne);
