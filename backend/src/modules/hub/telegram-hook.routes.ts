import { Router } from 'express';
import * as ctrl from './telegram-hook.controller';

// POST /api/v1/hooks/telegram/:integrationId: updates from the bank's bot. Checked with Telegram's secret header.
export const telegramHookRouter = Router();
telegramHookRouter.post('/telegram/:integrationId', ctrl.telegram);
