import { Router } from 'express';
import multer from 'multer';
import { requireAuth } from '../../middleware/auth';
import * as ctrl from './files.controller';
import { MAX_BYTES } from './files.model';

export const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_BYTES, files: 1 } });
export const filesRouter = Router();
filesRouter.use(requireAuth);
/** Upload one file (field name "file"). Super Admin passes ?bankId= to upload a bank logo. Returns the file id to use in other calls. */
filesRouter.post('/', upload.single('file'), ctrl.create);
/** Download a file of your own bank. Private files only by their owner. */
filesRouter.get('/:id', ctrl.get);
