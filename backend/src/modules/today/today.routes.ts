import { Router } from 'express';
import { requireAuth, requirePasswordChanged } from '../../middleware/auth';
import * as ctrl from './today.controller';

export const todayRouter = Router();
todayRouter.use(requireAuth, requirePasswordChanged);
/** One payload for the home screen, built from the modules this person can use. */
todayRouter.get('/', ctrl.list);
