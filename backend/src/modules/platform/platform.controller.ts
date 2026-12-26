// Controller: handles each platform request, using the model and the view.
import * as model from './platform.model';
import { MODULE_KEYS } from '@blp/shared';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { bankDto } from '../../lib/bank';
import { hashSecret, tempPassword } from '../../lib/crypto';
import { hexColor, parse, uuid } from '../../lib/validate';
import { createBankSchema, levelLabelsSchema, platformUserSchema, positionSchema, roleLabelsSchema, templateSchema } from './platform.schema';
import * as admin from '../admin/admin.model';
import type { Ctx } from '../../db/knex';
import type { AuthUser } from '../../middleware/auth';
import * as visitors from '../visitors/visitors.model';
import * as aiCfg from '../ai/aiconfig.model';
import * as peopleModel from '../people/people.model';
import * as approvals from '../approvals/approvals.model';
import * as assets from '../assets/assets.model';
import * as complaints from '../complaints/complaints.model';
import * as knowledge from '../knowledge/knowledge.model';
import { settingsSchema as kbSettingsSchema, topicsSchema as kbTopicsSchema } from '../knowledge/knowledge.schema';
import { categoriesSchema as caseCategoriesSchema, settingsSchema as complaintSettingsSchema } from '../complaints/complaints.schema';
import * as documents from '../documents/documents.model';
import { settingsSchema as documentSettingsSchema, typesSchema as documentTypesSchema } from '../documents/documents.schema';
import { categoriesSchema as assetCategoriesSchema, settingsSchema as assetSettingsSchema } from '../assets/assets.schema';
import * as budget from '../budget/budget.model';
import { categoriesSchema as budgetCategoriesSchema, settingsSchema as budgetSettingsSchema } from '../budget/budget.schema';
import { typeSchema as approvalTypeSchema } from '../approvals/approvals.schema';
import * as pms from '../performance/performance.model';
import { kpiSchema as pmsKpiSchema, positionKpisSchema as pmsPositionSchema, settingsSchema as pmsSettingsSchema } from '../performance/performance.schema';
import { settingsSchema as peopleSettingsSchema } from '../people/people.schema';
import { modelsSchema as aiModelsSchema, policySchema as aiPolicySchema, serviceSchema as aiServiceSchema } from '../ai/aiconfig.schema';
import { settingsSchema as visitorSettingsSchema } from '../visitors/visitors.schema';
import { patchSchema } from '../../lib/validate';

/** GET /platform/banks */
export const listBanks = async (req: Request, res: Response) => {
  const rows = await model.listBanks(req.ctx!);
  res.json({ items: rows.map((b: any) => ({ ...bankDto(b), userCount: b.userCount, unitCount: b.unitCount })) });
};

/** POST /platform/banks: Create a bank with its default labels, modules and first Bank Admin. The temporary password is returned once. */
export const banks = async (req: Request, res: Response) => {
  const body = parse(createBankSchema, req.body);
  const password = tempPassword();
  const passwordHash = await hashSecret(password);
  const result = await model.banks(req.ctx!, req, body, passwordHash, password);
  res.status(201).json({ data: result });
};

/** GET /platform/banks/:id */
export const getBank = async (req: Request, res: Response) => {
  const id = parse(uuid, req.params.id);
  const data = await model.getBank(req.ctx!, id);
  res.json({ data });
};

/** PATCH /platform/banks/:id */
export const updateBanks = async (req: Request, res: Response) => {
  const id = parse(uuid, req.params.id);
  const body = parse(
    z.object({
      name: z.string().trim().min(2).max(120).optional(),
      primaryColor: hexColor.optional(),
      accentColor: hexColor.optional(),
      timezone: z.string().max(60).optional(),
      status: z.enum(['active', 'suspended']).optional(),
      logoFileId: uuid.nullable().optional(),
      uploadModules: z.array(z.string().trim().max(60)).optional(),
    }),
    req.body,
  );
  const data = await model.updateBanks(req.ctx!, req, id, body);
  res.json({ data });
};

/** PUT /platform/banks/:id/modules */
export const setBanksModules = async (req: Request, res: Response) => {
  const id = parse(uuid, req.params.id);
  const body = parse(z.object({ modules: z.partialRecord(z.enum(MODULE_KEYS), z.boolean()) }), req.body);
  await model.setBanksModules(req.ctx!, req, id, body);
  res.json({ data: { ok: true } });
};

/** GET /platform/label-requests */
export const getLabelRequests = async (req: Request, res: Response) => {
  const status = parse(z.enum(['pending', 'approved', 'rejected']).default('pending'), req.query.status);
  const rows = await model.getLabelRequests(req.ctx!, status);
  res.json({ items: rows });
};

/** POST /platform/label-requests/:id/decide */
export const labelRequestsDecide = async (req: Request, res: Response) => {
  const id = parse(uuid, req.params.id);
  const body = parse(z.object({ approve: z.boolean() }), req.body);
  await model.labelRequestsDecide(req.ctx!, req.user!, req, id, body);
  res.json({ data: { ok: true } });
};

// ---------------------------------------------------------------- Any organisation

/** POST /platform/banks/:id/template: start the names (and optionally modules) from a template: bank, government office, company, other. */
export const setTemplate = async (req: Request, res: Response) => {
  const id = parse(uuid, req.params.id);
  await model.setTemplate(req.ctx!, req, id, parse(templateSchema, req.body));
  res.json({ data: await model.getBank(req.ctx!, id) });
};

/** PUT /platform/banks/:id/level-labels: names of the structure levels, from the top. */
export const setLevelLabels = async (req: Request, res: Response) => {
  const id = parse(uuid, req.params.id);
  await model.setLevelLabels(req.ctx!, req, id, parse(levelLabelsSchema, req.body));
  res.json({ data: { ok: true } });
};

/** PUT /platform/banks/:id/role-labels: rename standard positions; hide the ones not used. */
export const setBanksRoleLabels = async (req: Request, res: Response) => {
  const id = parse(uuid, req.params.id);
  await model.setBanksRoleLabels(req.ctx!, req, id, parse(roleLabelsSchema, req.body));
  res.json({ data: { ok: true } });
};

/** POST /platform/banks/:id/positions: add a position of the organisation's own. */
export const createPosition = async (req: Request, res: Response) => {
  const id = parse(uuid, req.params.id);
  res.status(201).json({ data: await model.createPosition(req.ctx!, req, id, parse(positionSchema, req.body)) });
};

/** PATCH /platform/banks/:id/positions/:positionId */
export const updatePosition = async (req: Request, res: Response) => {
  const id = parse(uuid, req.params.id);
  const positionId = parse(uuid, req.params.positionId);
  res.json({ data: await model.updatePosition(req.ctx!, req, id, positionId, parse(patchSchema(positionSchema), req.body)) });
};

/** DELETE /platform/banks/:id/positions/:positionId */
export const deletePosition = async (req: Request, res: Response) => {
  const id = parse(uuid, req.params.id);
  const positionId = parse(uuid, req.params.positionId);
  res.json({ data: await model.deletePosition(req.ctx!, req, id, positionId) });
};

/**
 * The Super Admin working inside one organisation: the database context is locked to that organisation
 * (not platform-wide), so user changes can never reach another organisation. The audit log records the Super Admin.
 */
export async function inOrg(req: Request): Promise<{ ctx: Ctx; user: AuthUser; bankId: string }> {
  const bankId = parse(uuid, req.params.id);
  await model.getBank(req.ctx!, bankId); // 404 if it does not exist
  return {
    bankId,
    ctx: { userId: req.user!.id, bankId, role: 'bank_admin', unitId: null, platform: false },
    user: { ...req.user!, bankId, role: 'bank_admin' },
  };
}

/** GET /platform/banks/:id/users: people of an organisation, with search. */
export const listOrgUsers = async (req: Request, res: Response) => {
  const { ctx, user } = await inOrg(req);
  const q = parse(
    z.object({
      q: z.string().trim().max(100).optional(),
      limit: z.coerce.number().int().min(1).max(200).default(50),
      offset: z.coerce.number().int().min(0).default(0),
    }),
    req.query,
  );
  res.json(await admin.listUsers(ctx, user, q));
};

/** GET /platform/banks/:id/users/:userId */
export const getOrgUser = async (req: Request, res: Response) => {
  const { ctx, user } = await inOrg(req);
  res.json({ data: await admin.getUser(ctx, user, parse(uuid, req.params.userId)) });
};

/** PATCH /platform/banks/:id/users/:userId: name, phone, position, unit, active or not. */
export const updateOrgUser = async (req: Request, res: Response) => {
  const { ctx, user } = await inOrg(req);
  const userId = parse(uuid, req.params.userId);
  const body = parse(platformUserSchema, req.body);
  await admin.updateUsers(ctx, user, req, userId, body);
  res.json({ data: await admin.getUser(ctx, user, userId) });
};

/** POST /platform/banks/:id/users/:userId/reset-password: a new temporary password, shown once; signs them out everywhere. */
export const resetOrgUserPassword = async (req: Request, res: Response) => {
  const { ctx } = await inOrg(req);
  const userId = parse(uuid, req.params.userId);
  const password = tempPassword();
  await admin.usersResetPassword(ctx, req, userId, await hashSecret(password));
  res.json({ data: { temporaryPassword: password } });
};

/** GET /platform/banks/:id/visitor-settings: the organisation's visitor and reception settings. */
export const getVisitorSettings = async (req: Request, res: Response) => {
  const { ctx, bankId } = await inOrg(req);
  res.json({ data: await visitors.getSettings(ctx, bankId) });
};

/** PUT /platform/banks/:id/visitor-settings: set them as the organisation asked. */
export const saveVisitorSettings = async (req: Request, res: Response) => {
  const { ctx, bankId } = await inOrg(req);
  const body = parse(visitorSettingsSchema, req.body);
  res.json({ data: await visitors.saveSettings(ctx, bankId, body, req) });
};

// ---------------- AI services and rules of one organisation (set by the Super Admin on the organisation's request)
/** GET /platform/banks/:id/ai */
export const getOrgAi = async (req: Request, res: Response) => {
  const { ctx, bankId } = await inOrg(req);
  res.json({ data: await aiCfg.getSetup(ctx, bankId) });
};
/** PUT /platform/banks/:id/ai/policy */
export const setOrgAiPolicy = async (req: Request, res: Response) => {
  const { ctx, bankId } = await inOrg(req);
  res.json({ data: await aiCfg.savePolicy(ctx, bankId, parse(aiPolicySchema, req.body), req) });
};
/** POST /platform/banks/:id/ai/services */
export const addOrgAi = async (req: Request, res: Response) => {
  const { ctx, bankId } = await inOrg(req);
  res.status(201).json({ data: await aiCfg.addConnection(ctx, bankId, parse(aiServiceSchema, req.body), req) });
};
/** PATCH /platform/banks/:id/ai/services/:sid */
export const updateOrgAi = async (req: Request, res: Response) => {
  const { ctx, bankId } = await inOrg(req);
  res.json({ data: await aiCfg.updateConnection(ctx, bankId, parse(uuid, req.params.sid), parse(aiServiceSchema.partial(), req.body), req) });
};
/** DELETE /platform/banks/:id/ai/services/:sid */
export const removeOrgAi = async (req: Request, res: Response) => {
  const { ctx, bankId } = await inOrg(req);
  res.json({ data: await aiCfg.removeConnection(ctx, bankId, parse(uuid, req.params.sid), req) });
};
/** POST /platform/banks/:id/ai/services/:sid/test */
export const testOrgAi = async (req: Request, res: Response) => {
  const { ctx, bankId } = await inOrg(req);
  res.json({ data: await aiCfg.testConnection(ctx, bankId, parse(uuid, req.params.sid)) });
};
/** POST /platform/banks/:id/ai/models */
export const orgAiModels = async (req: Request, res: Response) => {
  const { ctx, bankId } = await inOrg(req);
  res.json({ items: await aiCfg.models(ctx, bankId, parse(aiModelsSchema, req.body)) });
};

/** GET /platform/banks/:id/people-settings: employees, leave and attendance settings of one organisation. */
export const getPeopleSettings = async (req: Request, res: Response) => {
  const { ctx, bankId } = await inOrg(req);
  res.json({ data: await peopleModel.getSettings(ctx, bankId) });
};
/** PUT /platform/banks/:id/people-settings */
export const savePeopleSettings = async (req: Request, res: Response) => {
  const { ctx, bankId } = await inOrg(req);
  res.json({ data: await peopleModel.saveSettings(ctx, bankId, parse(peopleSettingsSchema, req.body), req) });
};

// ---------------- knowledge base of one organisation
/** GET /platform/banks/:id/knowledge */
export const getKnowledge = async (req: Request, res: Response) => {
  const { ctx, bankId } = await inOrg(req);
  res.json({ data: await knowledge.getSetup(ctx, bankId) });
};
/** PUT /platform/banks/:id/knowledge/settings */
export const saveKnowledgeSettings = async (req: Request, res: Response) => {
  const { ctx, bankId } = await inOrg(req);
  res.json({ data: await knowledge.saveSettings(ctx, bankId, parse(kbSettingsSchema, req.body), req) });
};
/** PUT /platform/banks/:id/knowledge/topics */
export const saveKnowledgeTopics = async (req: Request, res: Response) => {
  const { ctx, bankId } = await inOrg(req);
  res.json({ data: await knowledge.saveTopics(ctx, bankId, parse(kbTopicsSchema, req.body).items, req) });
};

// ---------------- complaints and incidents of one organisation
/** GET /platform/banks/:id/complaints */
export const getComplaints = async (req: Request, res: Response) => {
  const { ctx, bankId } = await inOrg(req);
  res.json({ data: await complaints.getSetup(ctx, bankId) });
};
/** PUT /platform/banks/:id/complaints/settings */
export const saveComplaintSettings = async (req: Request, res: Response) => {
  const { ctx, bankId } = await inOrg(req);
  res.json({ data: await complaints.saveSettings(ctx, bankId, parse(complaintSettingsSchema, req.body), req) });
};
/** PUT /platform/banks/:id/complaints/categories */
export const saveComplaintCategories = async (req: Request, res: Response) => {
  const { ctx, bankId } = await inOrg(req);
  res.json({ data: await complaints.saveCategories(ctx, bankId, parse(caseCategoriesSchema, req.body).items, req) });
};

// ---------------- document library settings and kinds of document of one organisation
/** GET /platform/banks/:id/documents */
export const getDocuments = async (req: Request, res: Response) => {
  const { ctx, bankId } = await inOrg(req);
  res.json({ data: await documents.getSetup(ctx, bankId) });
};
/** PUT /platform/banks/:id/documents/settings */
export const saveDocumentSettings = async (req: Request, res: Response) => {
  const { ctx, bankId } = await inOrg(req);
  res.json({ data: await documents.saveSettings(ctx, bankId, parse(documentSettingsSchema, req.body), req) });
};
/** PUT /platform/banks/:id/documents/types */
export const saveDocumentTypes = async (req: Request, res: Response) => {
  const { ctx, bankId } = await inOrg(req);
  res.json({ data: await documents.saveTypes(ctx, bankId, parse(documentTypesSchema, req.body).items, req) });
};

// ---------------- asset settings and categories of one organisation
/** GET /platform/banks/:id/assets */
export const getAssets = async (req: Request, res: Response) => {
  const { ctx, bankId } = await inOrg(req);
  res.json({ data: await assets.getSetup(ctx, bankId) });
};
/** PUT /platform/banks/:id/assets/settings */
export const saveAssetSettings = async (req: Request, res: Response) => {
  const { ctx, bankId } = await inOrg(req);
  res.json({ data: await assets.saveSettings(ctx, bankId, parse(assetSettingsSchema, req.body), req) });
};
/** PUT /platform/banks/:id/assets/categories */
export const saveAssetCategories = async (req: Request, res: Response) => {
  const { ctx, bankId } = await inOrg(req);
  res.json({ data: await assets.saveCategories(ctx, bankId, parse(assetCategoriesSchema, req.body).items, req) });
};

/** DELETE /platform/banks/:id/approvals/types/:tid */
export const removeApprovalType = async (req: Request, res: Response) => {
  const { ctx, bankId } = await inOrg(req);
  res.json({ data: await approvals.removeType(ctx, bankId, parse(uuid, req.params.tid), req) });
};

/** PUT /platform/banks/:id/modules/:key/text: the organisation's own name and description of a module (empty = the standard one). */
export const setModuleText = async (req: Request, res: Response) => {
  const id = parse(uuid, req.params.id);
  const key = parse(z.enum(MODULE_KEYS), req.params.key);
  const body = parse(
    z.object({ label: z.string().trim().max(60).nullable().optional(), description: z.string().trim().max(200).nullable().optional() }),
    req.body,
  );
  res.json({ data: await model.setModuleText(req.ctx!, req, id, key, { label: body.label || null, description: body.description || null }) });
};

// ---------------- budget settings and expense categories of one organisation
/** GET /platform/banks/:id/budget */
export const getBudget = async (req: Request, res: Response) => {
  const { ctx, bankId } = await inOrg(req);
  res.json({ data: await budget.getSetup(ctx, bankId) });
};
/** PUT /platform/banks/:id/budget/settings */
export const saveBudgetSettings = async (req: Request, res: Response) => {
  const { ctx, bankId } = await inOrg(req);
  res.json({ data: await budget.saveSettings(ctx, bankId, parse(budgetSettingsSchema, req.body), req) });
};
/** PUT /platform/banks/:id/budget/categories */
export const saveBudgetCategories = async (req: Request, res: Response) => {
  const { ctx, bankId } = await inOrg(req);
  res.json({ data: await budget.saveCategories(ctx, bankId, parse(budgetCategoriesSchema, req.body).items, req) });
};

// ---------------- approval request types of one organisation
/** GET /platform/banks/:id/approvals */
export const getApprovals = async (req: Request, res: Response) => {
  const { ctx, bankId } = await inOrg(req);
  res.json({ data: await approvals.getSetup(ctx, bankId) });
};
/** POST /platform/banks/:id/approvals/types */
export const addApprovalType = async (req: Request, res: Response) => {
  const { ctx, bankId } = await inOrg(req);
  res.status(201).json({ data: await approvals.addType(ctx, bankId, parse(approvalTypeSchema, req.body), req) });
};
/** PATCH /platform/banks/:id/approvals/types/:tid */
export const updateApprovalType = async (req: Request, res: Response) => {
  const { ctx, bankId } = await inOrg(req);
  res.json({ data: await approvals.updateType(ctx, bankId, parse(uuid, req.params.tid), parse(approvalTypeSchema.partial(), req.body), req) });
};

// ---------------- performance management of one organisation (KPIs, KPIs per position, periods, ratings)
/** GET /platform/banks/:id/performance */
export const getPms = async (req: Request, res: Response) => {
  const { ctx, bankId } = await inOrg(req);
  res.json({ data: await pms.getSetup(ctx, bankId) });
};
/** PUT /platform/banks/:id/performance/settings */
export const setPmsSettings = async (req: Request, res: Response) => {
  const { ctx, bankId } = await inOrg(req);
  res.json({ data: await pms.saveSettings(ctx, bankId, parse(pmsSettingsSchema, req.body), req) });
};
/** POST /platform/banks/:id/performance/kpis */
export const addPmsKpi = async (req: Request, res: Response) => {
  const { ctx, bankId } = await inOrg(req);
  res.status(201).json({ data: await pms.addKpi(ctx, bankId, parse(pmsKpiSchema, req.body), req) });
};
/** PATCH /platform/banks/:id/performance/kpis/:kid */
export const updatePmsKpi = async (req: Request, res: Response) => {
  const { ctx, bankId } = await inOrg(req);
  res.json({ data: await pms.updateKpi(ctx, bankId, parse(uuid, req.params.kid), parse(pmsKpiSchema.partial(), req.body), req) });
};
/** DELETE /platform/banks/:id/performance/kpis/:kid */
export const removePmsKpi = async (req: Request, res: Response) => {
  const { ctx, bankId } = await inOrg(req);
  res.json({ data: await pms.removeKpi(ctx, bankId, parse(uuid, req.params.kid), req) });
};
/** PUT /platform/banks/:id/performance/position-kpis */
export const setPmsPosition = async (req: Request, res: Response) => {
  const { ctx, bankId } = await inOrg(req);
  res.json({ data: await pms.setPositionKpis(ctx, bankId, parse(pmsPositionSchema, req.body), req) });
};
