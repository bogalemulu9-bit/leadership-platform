import { hasPermission } from '@blp/shared';
import { Router } from 'express';
import multer from 'multer';
import { forbidden } from '../../lib/errors';
import { requireAuth, requirePasswordChanged, requirePermission } from '../../middleware/auth';
import { requireModule } from '../../middleware/module';
import * as ctrl from './letters.controller';

export const imageUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 15 * 1024 * 1024, files: 1 } });
export const canDraft = (role: any) => hasPermission(role, 'letters.draft') || hasPermission(role, 'letters.sign');
// Letter generator: every position keeps its own signature, stamp, letterhead and memo numbers.
// Flow: draft (by the signer or their assistant) -> submitted -> changes asked / signed (PIN) -> shared by link.
export const lettersRouter = Router();
lettersRouter.use(requireAuth, requirePasswordChanged, requireModule('letters'));
lettersRouter.use((req, _res, next) => {
  if (!canDraft(req.user!.role)) throw forbidden();
  next();
});
// ---------------- Signer profile ----------------

const profileRouter = Router();
profileRouter.use(requirePermission('letters.sign'));
profileRouter.get('/', ctrl.getLetterProfile);
profileRouter.put('/', ctrl.replace);
/** Upload a signature, stamp or letterhead. Photos of ink on paper are cleaned: paper made transparent, cropped to the ink. */
profileRouter.post('/images/:kind', imageUpload.single('file'), ctrl.images);
profileRouter.delete('/images/:kind', ctrl.removeImages);
/** Only the owner can see their own signature and stamp. */
profileRouter.get('/images/:kind', ctrl.getImages);
/** A sample letter with the real signature and stamp, marked SAMPLE, to check placement. */
profileRouter.post('/sample-link', ctrl.sampleLink);
lettersRouter.use('/profile', profileRouter);
lettersRouter.get('/signers', ctrl.getSigners);
lettersRouter.get('/', ctrl.list);
lettersRouter.post('/', ctrl.create);
lettersRouter.get('/:id', ctrl.get);
lettersRouter.patch('/:id', ctrl.update);
lettersRouter.post('/:id/submit', ctrl.submit);
lettersRouter.post('/:id/request-changes', ctrl.requestChanges);
lettersRouter.post('/:id/comments', ctrl.comments);
/** Sign: PIN-confirmed. Gives the next memo number, adds signature and stamp, stores the final PDF. */
lettersRouter.post('/:id/sign', ctrl.sign);
lettersRouter.post('/:id/withdraw', ctrl.withdraw);
lettersRouter.delete('/:id', ctrl.remove);
/** Start a new draft from any letter (e.g. same letter to another branch). */
lettersRouter.post('/:id/copy', ctrl.copy);
/** A 5-minute link to open the PDF in the phone's viewer. Unsigned letters open as a DRAFT preview. */
lettersRouter.post('/:id/pdf-link', ctrl.pdfLink);
// ---------------- Share links ----------------
lettersRouter.post('/:id/shares', ctrl.shares);
lettersRouter.delete('/:id/shares/:shareId', ctrl.removeShares);
