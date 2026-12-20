import type { ModuleKey, Permission, RoleKey } from '@blp/shared';

export interface Me {
  user: {
    id: string;
    fullName: string;
    email: string;
    phone: string | null;
    role: RoleKey;
    roleLabel: string;
    hasPin: boolean;
    mustChangePassword: boolean;
  };
  unit: { id: string; name: string; level: number; code: string | null; levelLabel: string } | null;
  bank: {
    id: string;
    name: string;
    shortName: string;
    primaryColor: string;
    accentColor: string;
    timezone: string;
    status: string;
    logoUrl: string | null;
  } | null;
  modules: ModuleKey[];
  /** The organisation's own names and descriptions of modules (set by the Super Admin). */
  moduleTexts?: Partial<Record<ModuleKey, { label: string | null; description: string | null }>>;
  permissions: Permission[];
  settings: {
    theme: 'light' | 'dark' | 'system';
    fontSize: 'small' | 'medium' | 'large';
    layout: 'tabs' | 'sidebar';
    homeOrder: string[];
    notificationPrefs: Record<string, boolean>;
    photoFileId: string | null;
    emailSignature: string | null;
    language: 'en' | 'am';
    calendar: 'gregorian' | 'ethiopian' | 'both';
  };
}

export interface Tokens {
  accessToken: string;
  refreshToken: string;
  mustChangePassword: boolean;
  hasPin: boolean;
}

export interface OrgUnit {
  id: string;
  parentId: string | null;
  level: number;
  name: string;
  code: string | null;
  isActive: boolean;
  userCount?: number;
}

export interface AdminUser {
  id: string;
  fullName: string;
  email: string;
  phone: string | null;
  roleKey: RoleKey;
  /** One of the organisation's own positions (null = the standard position). */
  positionId?: string | null;
  roleLabel: string;
  orgUnitId: string | null;
  unitName: string | null;
  status: 'active' | 'disabled';
  lastLoginAt: string | null;
}

export interface Bank {
  id: string;
  name: string;
  shortName: string;
  primaryColor: string;
  accentColor: string;
  status: 'active' | 'suspended';
  orgType?: 'bank' | 'government' | 'company' | 'other';
  /** How the app names it in sentences: bank, office, company, organisation. */
  orgWord?: string;
  logoUrl: string | null;
  userCount?: number;
  unitCount?: number;
}

export interface Task {
  id: string;
  title: string;
  note: string | null;
  dueDate: string;
  priority: 'low' | 'normal' | 'high';
  status: 'new' | 'in_progress' | 'done' | 'need_help';
  assigneeId: string;
  createdBy: string;
  assigneeName: string;
  creatorName: string;
  isPrivate: boolean;
  overdue: boolean;
  sourceType: string | null;
  sourceId: string | null;
  completedAt: string | null;
  comments?: { id: string; body: string | null; newStatus: string | null; createdAt: string; authorName: string; authorId: string }[];
}

export interface Appointment {
  id: string;
  title: string;
  type: 'work' | 'personal';
  startsAt: string;
  endsAt: string | null;
  place: string | null;
  people: string | null;
  agenda: string[];
  reminderMinutes: number | null;
  notes?: { id: string; title: string | null; updatedAt: string }[];
}

export interface Note {
  id: string;
  type: 'quick' | 'meeting' | 'idea' | 'personal';
  title: string | null;
  body: string;
  tags: string[];
  pinned: boolean;
  appointmentId: string | null;
  updatedAt: string;
  /** Whose words: "CEO", "Management meeting". */
  source?: string | null;
  attendees?: string | null;
  agenda?: string[];
  decisions?: string[];
  /** owner: mine; edit / view: shared with me. */
  access?: 'owner' | 'edit' | 'view';
  ownerName?: string;
  editedByName?: string | null;
  sharedWith?: number;
  shares?: NoteShare[];
}
export interface NoteShare {
  userId: string;
  name: string;
  title: string;
  canEdit: boolean;
}
export interface Colleague {
  id: string;
  name: string;
  title: string;
  office: string;
}
export interface MyContact {
  id: string;
  name: string;
  phone: string;
  title: string | null;
  organisation: string | null;
  department: string | null;
  email: string | null;
  note: string | null;
  tags: string[];
  followUpOn: string | null;
  followUpNote: string | null;
}

export interface Directive {
  id: string;
  title: string;
  fromName: string;
  dueDate: string;
  memoNumber: string | null;
  status: 'received' | 'assigned' | 'in_progress' | 'done' | 'reported';
  assigneeId: string | null;
  assigneeName: string | null;
  note?: string | null;
  overdue: boolean;
  taskCount?: number;
  tasksDone?: number;
  tasks?: { id: string; title: string; status: string; dueDate: string; assigneeName: string }[];
  allTasksDone?: boolean;
  createdBy?: string;
  creatorName?: string;
}

export interface DueReport {
  scheduleId: string;
  name: string;
  recipient: string | null;
  repeat: string;
  dueDate: string;
  status: 'due' | 'late' | 'submitted';
  submittedAt: string | null;
}

export interface Contact {
  id: string;
  name: string;
  phone: string;
  title: string | null;
  department: string | null;
  email: string | null;
  note: string | null;
}

export interface Assignee {
  id: string;
  fullName: string;
  roleLabel: string;
  unitName: string | null;
}

export type LetterStatus = 'draft' | 'submitted' | 'changes_requested' | 'signed' | 'withdrawn';

export interface LetterListItem {
  id: string;
  subject: string;
  recipientName: string;
  status: LetterStatus;
  language: 'en' | 'am';
  memoNumber: string | null;
  signerId: string;
  drafterId: string;
  signerNameNow: string;
  drafterName: string;
  updatedAt: string;
  signedAt: string | null;
}

export interface LetterEvent {
  id: string;
  kind: 'comment' | 'submitted' | 'changes_requested' | 'edited' | 'signed' | 'withdrawn' | 'shared';
  body: string | null;
  createdAt: string;
  authorId: string;
  authorName: string;
}

export interface Letter {
  id: string;
  signerId: string;
  drafterId: string;
  signerNameNow: string;
  drafterName: string;
  language: 'en' | 'am';
  recipientName: string;
  recipientTitle: string | null;
  recipientOrg: string | null;
  recipientAddress: string | null;
  subject: string;
  body: string;
  cc: string | null;
  theirRef: string | null;
  enclosures: string | null;
  status: LetterStatus;
  memoNumber: string | null;
  letterDate: string | null;
  verifyCode: string | null;
  signedAt: string | null;
  withdrawReason: string | null;
  events: LetterEvent[];
  shares: { id: string; expiresAt: string | null; viewCount: number; lastViewedAt: string | null; createdAt: string; expired: boolean }[];
  can: { edit: boolean; submit: boolean; sign: boolean; requestChanges: boolean; withdraw: boolean; share: boolean; delete: boolean };
  signerReady: boolean | null;
}

export interface SignerProfile {
  nameOnLetter: string | null;
  titleOnLetter: string | null;
  titleOnLetterAm: string | null;
  memoPrefix: string;
  memoFormat: string;
  closingEn: string;
  closingAm: string;
  letterheadTop: number;
  hasSignature: boolean;
  hasStamp: boolean;
  hasLetterhead: boolean;
  imageVersions: { signature: string | null; stamp: string | null; letterhead: string | null };
  defaults: { name: string; title: string };
  nextMemoNumber: string;
}

export interface Signer {
  id: string;
  fullName: string;
  self: boolean;
}

export interface BranchUnit {
  id: string;
  name: string;
  code: string | null;
  parentId: string | null;
  parentName: string | null;
}

export interface KpiVal {
  plan: number | null;
  actual: number | null;
  pct: number | null;
}

export interface KpiDef {
  key: string;
  label: string;
  unit: 'ETB' | '%' | 'count';
  higherIsBetter: boolean;
}

export interface DashboardData {
  period: string | null;
  previousPeriod: string | null;
  periods: string[];
  threshold: number;
  kpis: KpiDef[];
  branches: {
    id: string;
    name: string;
    code: string | null;
    areaId: string | null;
    areaName: string | null;
    values: Record<string, KpiVal>;
    change: Record<string, number | null>;
    flags: string[];
    flagged: boolean;
    score: number | null;
  }[];
  areas: { id: string; name: string; branchCount: number; flaggedCount: number; values: Record<string, KpiVal> }[];
  totals: Record<string, KpiVal>;
  flaggedCount: number;
  hasData: boolean;
}

export interface WatchItem {
  id: string;
  orgUnitId: string;
  unitName: string;
  borrowerName: string;
  amount: number;
  daysOverdue: number | null;
  nextAction: string | null;
  nextActionDate: string | null;
  resolvedAt: string | null;
  actionDue: boolean;
}

export interface Visit {
  id: string;
  orgUnitId: string;
  unitName: string;
  visitorId: string;
  visitorName: string;
  plannedDate: string;
  status: 'planned' | 'completed' | 'cancelled';
  score: number | null;
  issues?: number;
  late?: boolean;
  note?: string | null;
  items?: { key: string; section: string; text: string }[];
  answers?: { itemKey: string; answer: 'ok' | 'issue' | 'na'; note: string | null; photoFileId: string | null }[];
  findings?: { id: string; finding: string; status: string; severity: string }[];
  tasks?: { id: string; title: string; status: string; assigneeName: string }[];
  canEdit?: boolean;
}

export interface Finding {
  id: string;
  orgUnitId: string;
  unitName: string;
  finding: string;
  source: 'internal_audit' | 'regulator' | 'own_visit';
  severity: 'low' | 'medium' | 'high';
  status: 'open' | 'in_progress' | 'closed';
  dueDate: string;
  responsibleId: string | null;
  responsibleName: string | null;
  overdue: boolean;
  closingNote?: string | null;
  evidenceFileId?: string | null;
  creatorName?: string;
  createdBy?: string;
  visitId?: string | null;
  tasks?: { id: string; title: string; status: string; dueDate: string; assigneeName: string }[];
  can?: { edit: boolean; delete: boolean };
}

export interface KeyCustomer {
  id: string;
  orgUnitId: string;
  unitName: string;
  name: string;
  phone: string | null;
  relationship: 'depositor' | 'borrower' | 'both' | null;
  lastContactDate: string | null;
  nextContactDate: string | null;
  note: string | null;
  contactDue: boolean;
}

export interface StaffSummary {
  key: string;
  employeeUserId: string | null;
  employeeName: string;
  total: number;
  counts: { note: number; mistake: number; good_work: number; warning: number };
  lastDate: string;
  followUpDue: boolean;
  warnings: number;
}

export interface StaffRecord {
  id: string;
  employeeUserId: string | null;
  employeeName: string;
  type: 'note' | 'mistake' | 'good_work' | 'warning';
  whatHappened: string;
  eventDate: string;
  actionTaken: 'comment' | 'advice' | 'first_warning' | 'final_warning' | 'escalated' | null;
  followUpDate: string | null;
  status: 'open' | 'improved' | 'escalated' | 'closed';
}
