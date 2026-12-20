import { Router } from 'express';
import multer from 'multer';
import { requireAuth, requirePermission } from '../../middleware/auth';
import * as ctrl from './onboarding.controller';

export const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024, files: 1 } });
// Pilot tools for the Bank Admin: bulk onboarding (structure + people from one Excel file),
// the go-live checklist, and a usage report.
export const onboardingRouter = Router();
onboardingRouter.use(requireAuth, requirePermission('admin.users.manage'));
onboardingRouter.post('/template-link', ctrl.templateLink);
onboardingRouter.post('/preview', requirePermission('admin.structure.manage'), upload.single('file'), ctrl.preview);
/** Create the new units (parents first) and people with temporary passwords; produce the welcome list once. */
onboardingRouter.post('/:id/import', requirePermission('admin.structure.manage'), ctrl.runImport);
onboardingRouter.post('/:id/welcome-link', ctrl.welcomeLink);
/** Delete the welcome list once the passwords are handed out. */
onboardingRouter.delete('/:id/welcome', ctrl.removeWelcome);
onboardingRouter.get('/imports', ctrl.getImports);
onboardingRouter.get('/checklist', ctrl.getChecklist);
// ---------------- Usage ----------------
/** Who uses the app and what for. Activity = signing in, opening the app (session refresh) or changing something. */
onboardingRouter.get('/usage', ctrl.getUsage);
