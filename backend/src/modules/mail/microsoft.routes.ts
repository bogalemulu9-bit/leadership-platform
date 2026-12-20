import { Router } from 'express';
import { requireAuth, requirePasswordChanged, requirePermission } from '../../middleware/auth';
import { requireModule } from '../../middleware/module';
import * as ctrl from './microsoft.controller';

// ---------- The person: start the sign-in ----------

export const microsoftMailRouter = Router();
microsoftMailRouter.use(requireAuth, requirePasswordChanged, requireModule('email'), requirePermission('email.use'));
microsoftMailRouter.post('/start', ctrl.start);
// ---------- Microsoft sends the person back here ----------

export const microsoftHookRouter = Router();
microsoftHookRouter.get('/microsoft/callback', ctrl.getMicrosoftCallback);
// ---------- Bank Admin: the app registration from the bank's IT ----------

export const microsoftConnectionRouter = Router();
microsoftConnectionRouter.use(requireAuth, requirePermission('admin.settings.manage'));
microsoftConnectionRouter.get('/', ctrl.list);
microsoftConnectionRouter.put('/', ctrl.replace);
