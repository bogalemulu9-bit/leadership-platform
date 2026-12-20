import { Router } from 'express';
import * as ctrl from './public.controller';

// Public, no sign-in: only bank logos, which are shown on letters and the login screen.
export const publicRouter = Router();
publicRouter.get('/banks/:id/logo', ctrl.getBanksLogo);
