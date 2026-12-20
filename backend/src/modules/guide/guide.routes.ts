import path from 'node:path';
import express, { Router } from 'express';
import { forbidden } from '../../lib/errors';
import { storage } from '../../lib/storage';
import { requireAuth, requirePasswordChanged, requirePermission } from '../../middleware/auth';
import { requireModule } from '../../middleware/module';
import { upload } from '../files/files.routes';
import * as ctrl from './guide.controller';

// The user guide: everyone reads it; the organisation admin sets it up here, the Super Admin from the platform.
export const guideRouter = Router();
guideRouter.use(requireAuth, requirePasswordChanged, requireModule('guide'), (req, _res, next) => {
  if (!req.user?.bankId) throw forbidden();
  next();
});
const ADMIN = requirePermission('admin.settings.manage');
const setup = ctrl.setupHandlers(async (req) => ({ ctx: req.ctx!, bankId: req.user!.bankId! }));
guideRouter.get('/', ctrl.mine);
guideRouter.get('/setup', ADMIN, setup.get);
guideRouter.post('/setup/pages', ADMIN, setup.add);
guideRouter.patch('/setup/pages/:pid', ADMIN, setup.update);
guideRouter.delete('/setup/pages/:pid', ADMIN, setup.remove);
guideRouter.put('/setup/order', ADMIN, setup.order);
guideRouter.post('/setup/reset', ADMIN, setup.reset);
guideRouter.post('/setup/add-missing', ADMIN, setup.addMissing);
guideRouter.post('/setup/image', ADMIN, upload.single('file'), setup.image);

/**
 * Pictures of the guide, without sign-in so the app can show them as plain images:
 * the standard screenshots (demo data only) and uploaded pictures under a random name.
 */
export const guideImagesRouter = Router();
guideImagesRouter.use(express.static(path.resolve(__dirname, '../../../assets/guide'), { maxAge: '7d', index: false, fallthrough: true }));
guideImagesRouter.get('/u/:bank/:file', async (req, res) => {
  const { bank, file } = req.params as { bank: string; file: string };
  if (!/^[0-9a-f-]{36}$/.test(bank) || !/^[0-9a-f-]{36}\.(png|jpg|webp)$/.test(file)) return res.status(404).end();
  try {
    const data = await storage.get(`guide/${bank}/${file}`);
    res.setHeader('Content-Type', file.endsWith('png') ? 'image/png' : file.endsWith('webp') ? 'image/webp' : 'image/jpeg');
    res.setHeader('Cache-Control', 'public, max-age=604800, immutable');
    return res.send(data);
  } catch {
    return res.status(404).end();
  }
});
