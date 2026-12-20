import { Router } from 'express';
import multer from 'multer';
import { requireAuth, requirePasswordChanged, requirePermission } from '../../middleware/auth';
import * as ctrl from './uploads.controller';

export const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024, files: 1 } });
// Weekly file upload: KPI plan/actual per branch, or the overdue-loan watchlist.
// Upload -> preview with errors per row -> import as a dated snapshot.
export const uploadsRouter = Router();
uploadsRouter.use(requireAuth, requirePasswordChanged, requirePermission('uploads.import'));
/** What the upload screen needs: expected columns (with the bank's own header names) and recent uploads. */
uploadsRouter.get('/', ctrl.list);
/** Link to an Excel template with the right columns and one row per branch in the user's area. */
uploadsRouter.post('/template-link', ctrl.templateLink);
/** Read and check the file. Nothing is imported yet: the preview comes back with errors per row. */
uploadsRouter.post('/preview', upload.single('file'), ctrl.preview);
/** Import the rows that passed the checks. KPI: one value per branch, KPI and date. Watchlist: matched by branch and borrower. */
uploadsRouter.post('/:id/import', ctrl.runImport);
uploadsRouter.post('/:id/discard', ctrl.discard);
