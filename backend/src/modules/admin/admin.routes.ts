import { Router } from 'express';
import { requireAuth, requirePasswordChanged, requirePermission } from '../../middleware/auth';
import * as ctrl from './admin.controller';

// Bank Admin routes. Every query runs in the admin's bank context, so row-level security keeps them inside their bank.
export const adminRouter = Router();
adminRouter.use(requireAuth, requirePasswordChanged);
/** Labels and lists the admin screens need for pickers. */
adminRouter.get('/meta', requirePermission('admin.users.manage'), ctrl.getMeta);
// ---------- Structure ----------
adminRouter.get('/org-units', requirePermission('admin.structure.manage'), ctrl.getOrgUnits);
adminRouter.post('/org-units', requirePermission('admin.structure.manage'), ctrl.orgUnits);
adminRouter.patch('/org-units/:id', requirePermission('admin.structure.manage'), ctrl.updateOrgUnits);
adminRouter.put('/level-labels', requirePermission('admin.structure.manage'), ctrl.setLevelLabels);
// ---------- Users ----------
adminRouter.get('/users', requirePermission('admin.users.manage'), ctrl.listUsers);
adminRouter.get('/users/:id', requirePermission('admin.users.manage'), ctrl.getUser);
adminRouter.post('/users', requirePermission('admin.users.manage'), ctrl.users);
adminRouter.patch('/users/:id', requirePermission('admin.users.manage'), ctrl.updateUsers);
adminRouter.post('/users/:id/reset-password', requirePermission('admin.users.manage'), ctrl.usersResetPassword);
adminRouter.get('/users/:id/assistants', requirePermission('admin.users.manage'), ctrl.getUsersAssistants);
adminRouter.put('/users/:id/assistants', requirePermission('admin.users.manage'), ctrl.setUsersAssistants);
// ---------- Requests and audit ----------
adminRouter.post('/label-requests', requirePermission('admin.users.manage'), ctrl.labelRequests);
adminRouter.get('/label-requests', requirePermission('admin.users.manage'), ctrl.getLabelRequests);
adminRouter.get('/audit-log', requirePermission('admin.audit.read'), ctrl.getAuditLog);
