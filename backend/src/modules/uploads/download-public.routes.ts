import { Router } from 'express';
import * as ctrl from './download-public.controller';

// GET /api/v1/public/download/:token: files the app opens in the browser with a five-minute link.
export const downloadRouter = Router();
downloadRouter.get('/download/:token', ctrl.getDownload);
