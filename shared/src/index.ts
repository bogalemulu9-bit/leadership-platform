// Shared constants used by the API and the mobile app.
// Base role keys never change. Each bank shows its own label for them.

export const ROLE_KEYS = [
  'super_admin',
  'bank_admin',
  'regional_director',
  'area_manager',
  'area_officer',
  'branch_manager',
  'branch_supervisor',
  'branch_officer',
  'assistant',
  'reception',
  'data_uploader',
] as const;
export type RoleKey = (typeof ROLE_KEYS)[number];

/** Roles a Bank Admin may create (never super_admin). */
export const BANK_ROLE_KEYS = ROLE_KEYS.filter((r) => r !== 'super_admin') as Exclude<RoleKey, 'super_admin'>[];

export const DEFAULT_ROLE_LABELS: Record<RoleKey, string> = {
  super_admin: 'Super Admin',
  bank_admin: 'Bank Admin',
  regional_director: 'Regional Director',
  area_manager: 'Area Manager',
  area_officer: 'Area Officer',
  branch_manager: 'Branch Manager',
  branch_supervisor: 'Branch Supervisor',
  branch_officer: 'Branch Officer',
  assistant: 'Assistant',
  reception: 'Reception',
  data_uploader: 'Data Uploader',
};

export const DEFAULT_LEVEL_LABELS = [
  { level: 1, label: 'Region' },
  { level: 2, label: 'Area' },
  { level: 3, label: 'Branch' },
];

export const MODULE_KEYS = [
  'directives',
  'reports',
  'contacts',
  'letters',
  'broadcasts',
  'email',
  'dashboard',
  'visits',
  'findings',
  'tasks',
  'watchlist',
  'today',
  'appointments',
  'notes',
  'customers',
  'staff',
  'hub',
  'visitors',
  'people',
  'performance',
  'projects',
  'approvals',
  'budget',
  'assets',
  'documents',
  'complaints',
  'knowledge',
  'guide',
] as const;
export type ModuleKey = (typeof MODULE_KEYS)[number];

export const MODULE_LABELS: Record<ModuleKey, string> = {
  directives: 'Directives & deadlines',
  reports: 'Reporting calendar',
  contacts: 'Contacts',
  letters: 'Letter generator',
  broadcasts: 'Broadcast & VIP SMS',
  email: 'Email',
  dashboard: 'Branch dashboard',
  visits: 'Branch visit checklist',
  findings: 'Audit findings',
  tasks: 'Tasks',
  watchlist: 'Loan & NPL watchlist',
  today: 'Today screen',
  appointments: 'Appointments & agenda',
  notes: 'Notes',
  customers: 'Key customers',
  staff: 'Staff (private)',
  hub: 'Communication hub',
  visitors: 'Visitors & reception',
  people: 'Employees, leave & attendance',
  performance: 'Performance (KPIs and evaluations)',
  projects: 'Projects',
  approvals: 'Approvals',
  budget: 'Budget and expenses',
  assets: 'Assets',
  documents: 'Document library',
  complaints: 'Complaints and incidents',
  knowledge: 'Knowledge base',
  guide: 'User guide',
};

/** Modules that are built but stay off until the bank connects and approves the integration. */
export const MODULES_OFF_BY_DEFAULT: ModuleKey[] = ['email'];

export const PERMISSIONS = [
  'platform.banks.manage',
  'admin.structure.manage',
  'admin.users.manage',
  'admin.audit.read',
  'admin.settings.manage',
  'tasks.use',
  'tasks.assign',
  'letters.draft',
  'letters.sign',
  'broadcasts.send',
  'staff.use',
  'dashboard.view',
  'uploads.import',
  'directives.use',
  'reports.use',
  'contacts.use',
  'calendar.use',
  'notes.use',
  'visits.use',
  'findings.use',
  'watchlist.use',
  'customers.use',
  'vip.sms',
  'hub.use',
  'email.use',
  'visitors.gate',
  'visitors.receive',
  'visitors.queue',
] as const;
export type Permission = (typeof PERMISSIONS)[number];

/** Every bank user except the Bank Admin gets their own calendar and notes. */
const PERSONAL: Permission[] = ['calendar.use', 'notes.use'];
const HEAD_OFFICE: Permission[] = ['directives.use', 'reports.use', 'contacts.use'];
/** Every position can keep its own signature, stamp and memo numbers and sign its own letters. */
const LETTERS: Permission[] = ['letters.draft', 'letters.sign'];

const LEADER: Permission[] = [
  ...PERSONAL,
  ...HEAD_OFFICE,
  'tasks.use',
  'tasks.assign',
  'letters.draft',
  'letters.sign',
  'broadcasts.send',
  'staff.use',
  'dashboard.view',
  'uploads.import',
  'visits.use',
  'findings.use',
  'watchlist.use',
  'customers.use',
  'hub.use',
  'email.use',
  'visitors.receive',
  'visitors.queue',
];
/** Talking to the outside world: team groups and the person's own mailbox. */
const COMMS: Permission[] = ['hub.use', 'email.use'];

export const ROLE_PERMISSIONS: Record<RoleKey, Permission[]> = {
  super_admin: ['platform.banks.manage'],
  bank_admin: ['admin.structure.manage', 'admin.users.manage', 'admin.audit.read', 'admin.settings.manage', 'uploads.import'],
  regional_director: [...LEADER, 'vip.sms'],
  area_manager: LEADER,
  area_officer: [...PERSONAL, ...LETTERS, ...COMMS, 'contacts.use', 'tasks.use', 'dashboard.view', 'visits.use', 'findings.use'],
  branch_manager: [
    ...PERSONAL,
    ...HEAD_OFFICE,
    ...LETTERS,
    ...COMMS,
    'tasks.use',
    'tasks.assign',
    'staff.use',
    'dashboard.view',
    'findings.use',
    'watchlist.use',
    'customers.use',
    'visitors.receive',
    'visitors.queue',
  ],
  branch_supervisor: [...PERSONAL, ...LETTERS, ...COMMS, 'tasks.use', 'tasks.assign', 'dashboard.view', 'findings.use', 'customers.use'],
  branch_officer: [...PERSONAL, ...LETTERS, ...COMMS, 'tasks.use'],
  assistant: [...PERSONAL, ...HEAD_OFFICE, ...COMMS, 'tasks.use', 'letters.draft', 'visitors.queue'],
  /** Gate officer: registers visitors and sees today's visitor appointments, nothing else. */
  reception: ['visitors.gate'],
  /** Data uploader: uploads branch performance files and other data on behalf of the organisation. */
  data_uploader: ['uploads.import'],
};

export function hasPermission(role: RoleKey, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role]?.includes(permission) ?? false;
}

export const PASSWORD_MIN_LENGTH = 10;
export const PIN_LENGTH = 6;

export const TASK_STATUSES = ['new', 'in_progress', 'done', 'need_help'] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];
export const TASK_STATUS_LABELS: Record<TaskStatus, string> = { new: 'New', in_progress: 'In progress', done: 'Done', need_help: 'Need help' };

export const DIRECTIVE_STATUSES = ['received', 'assigned', 'in_progress', 'done', 'reported'] as const;
export type DirectiveStatus = (typeof DIRECTIVE_STATUSES)[number];
export const DIRECTIVE_STATUS_LABELS: Record<DirectiveStatus, string> = {
  received: 'Received',
  assigned: 'Assigned',
  in_progress: 'In progress',
  done: 'Done',
  reported: 'Reported back',
};

export const NOTE_TYPES = ['quick', 'meeting', 'idea', 'personal'] as const;
export type NoteType = (typeof NOTE_TYPES)[number];
export const NOTE_TYPE_LABELS: Record<NoteType, string> = { quick: 'Quick', meeting: 'Meeting', idea: 'Idea', personal: 'Personal' };

export const REPORT_REPEATS = ['weekly', 'monthly', 'quarterly', 'once'] as const;
export type ReportRepeat = (typeof REPORT_REPEATS)[number];

/**
 * Due dates of a report between two dates (inclusive), as YYYY-MM-DD.
 * weekly: day = 1 (Mon) .. 7 (Sun); monthly: day of month 1..31 (31 = last day);
 * quarterly: day of month in Jan, Apr, Jul and Oct (after each quarter ends); once: startDate only.
 */
export function reportDueDates(s: { repeat: ReportRepeat; day: number | null; startDate: string }, from: string, to: string): string[] {
  const out: string[] = [];
  const iso = (d: Date) => d.toISOString().slice(0, 10);
  const parse = (x: string) => new Date(x + 'T00:00:00Z');
  const start = parse(s.startDate);
  const a = parse(from) > start ? parse(from) : start;
  const b = parse(to);
  if (a > b) return out;
  if (s.repeat === 'once') {
    if (start >= parse(from) && start <= b) out.push(s.startDate);
    return out;
  }
  if (s.repeat === 'weekly') {
    const target = (s.day ?? 1) % 7; // JS: 0 = Sunday
    const d = new Date(a);
    while (d.getUTCDay() !== target) d.setUTCDate(d.getUTCDate() + 1);
    for (; d <= b; d.setUTCDate(d.getUTCDate() + 7)) out.push(iso(d));
    return out;
  }
  const months = s.repeat === 'quarterly' ? [0, 3, 6, 9] : [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
  for (let y = a.getUTCFullYear(); y <= b.getUTCFullYear(); y++) {
    for (const m of months) {
      const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
      const d = new Date(Date.UTC(y, m, Math.min(s.day ?? 1, last)));
      if (d >= a && d <= b) out.push(iso(d));
    }
  }
  return out;
}

// ---------- Letters ----------

export const LETTER_STATUSES = ['draft', 'submitted', 'changes_requested', 'signed', 'withdrawn'] as const;
export type LetterStatus = (typeof LETTER_STATUSES)[number];
export const LETTER_STATUS_LABELS: Record<LetterStatus, string> = {
  draft: 'Draft',
  submitted: 'Waiting for signature',
  changes_requested: 'Changes asked',
  signed: 'Signed',
  withdrawn: 'Withdrawn',
};
export const LETTER_LANGUAGES = ['en', 'am'] as const;
export type LetterLanguage = (typeof LETTER_LANGUAGES)[number];

export const DEFAULT_MEMO_FORMAT = '{PREFIX}/{SEQ}/{YEAR}';

/** Build a memo number. Tokens: {PREFIX}, {SEQ} (3 digits), {YEAR} (Gregorian), {EYEAR} (Ethiopian). */
export function formatMemoNumber(format: string, v: { prefix: string; seq: number; year: number; eyear: number }): string {
  return (format || DEFAULT_MEMO_FORMAT)
    .replace(/\{PREFIX\}/g, v.prefix)
    .replace(/\{SEQ\}/g, String(v.seq).padStart(3, '0'))
    .replace(/\{EYEAR\}/g, String(v.eyear))
    .replace(/\{YEAR\}/g, String(v.year))
    .replace(/\/{2,}/g, '/')
    .replace(/^\/|\/$/g, '');
}

/** Numbers restart every year. The counter follows the Ethiopian year when the format uses {EYEAR}. */
export const memoPeriod = (format: string, year: number, eyear: number) => ((format || DEFAULT_MEMO_FORMAT).includes('{EYEAR}') ? `E${eyear}` : `G${year}`);

export const ETHIOPIAN_MONTHS = ['መስከረም', 'ጥቅምት', 'ኅዳር', 'ታኅሣሥ', 'ጥር', 'የካቲት', 'መጋቢት', 'ሚያዝያ', 'ግንቦት', 'ሰኔ', 'ሐምሌ', 'ነሐሴ', 'ጳጉሜን'];

/** Gregorian YYYY-MM-DD to the Ethiopian calendar (Amete Mihret). */
export function toEthiopian(iso: string): { year: number; month: number; day: number } {
  const [y, m, d] = iso.split('-').map(Number);
  const a = Math.floor((14 - m) / 12);
  const yy = y + 4800 - a;
  const mm = m + 12 * a - 3;
  const jdn = d + Math.floor((153 * mm + 2) / 5) + 365 * yy + Math.floor(yy / 4) - Math.floor(yy / 100) + Math.floor(yy / 400) - 32045;
  const EPOCH = 1723856;
  const r = (jdn - EPOCH) % 1461;
  const n = (r % 365) + 365 * Math.floor(r / 1460);
  const year = 4 * Math.floor((jdn - EPOCH) / 1461) + Math.floor(r / 365) - Math.floor(r / 1460);
  return { year, month: Math.floor(n / 30) + 1, day: (n % 30) + 1 };
}

export const ETHIOPIAN_MONTHS_LATIN = [
  'Meskerem',
  'Tikimt',
  'Hidar',
  'Tahsas',
  'Tir',
  'Yekatit',
  'Megabit',
  'Miyazia',
  'Ginbot',
  'Sene',
  'Hamle',
  'Nehase',
  'Pagume',
];

/** Days in an Ethiopian month: 30, and Pagume has 5 (6 in the year before a Gregorian leap year). */
export const ethiopianMonthDays = (year: number, month: number) => (month < 13 ? 30 : year % 4 === 3 ? 6 : 5);

/** Ethiopian date to Gregorian YYYY-MM-DD. */
export function fromEthiopian(year: number, month: number, day: number): string {
  const jdn = 1723856 + 365 + 365 * (year - 1) + Math.floor(year / 4) + 30 * month + day - 31;
  // Julian day number to Gregorian (Richards' algorithm).
  const f = jdn + 1401 + Math.floor((Math.floor((4 * jdn + 274277) / 146097) * 3) / 4) - 38;
  const e = 4 * f + 3;
  const g = Math.floor((e % 1461) / 4);
  const h = 5 * g + 2;
  const d = Math.floor((h % 153) / 5) + 1;
  const m = ((Math.floor(h / 153) + 2) % 12) + 1;
  const y = Math.floor(e / 1461) - 4716 + Math.floor((12 + 2 - m) / 12);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${y}-${pad(m)}-${pad(d)}`;
}

/** The calendar a person reads dates in. */
export const CALENDARS = ['gregorian', 'ethiopian', 'both'] as const;
export type CalendarKind = (typeof CALENDARS)[number];

export const ethiopianDateText = (iso: string) => {
  const e = toEthiopian(iso);
  return `${ETHIOPIAN_MONTHS[e.month - 1]} ${e.day} ቀን ${e.year} ዓ.ም`;
};

export const englishDateText = (iso: string) =>
  new Date(iso + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

export interface LetterTemplate {
  key: string;
  label: string;
  subject: string;
  body: string;
}

/** Starting points. Words in [brackets] are for the writer to replace. */
export const LETTER_TEMPLATES: LetterTemplate[] = [
  {
    key: 'request',
    label: 'Request to Head Office',
    subject: 'Request for [what you need]',
    body:
      'With reference to the above subject, [Region/Branch] respectfully requests [what you need] for [reason].\n\n' +
      '[Give the key facts: amounts, dates, branches affected.]\n\n' +
      'We kindly request your approval at your earliest convenience.',
  },
  {
    key: 'instruction',
    label: 'Instruction to branches',
    subject: '[Topic]',
    body:
      'All branches under [Area/Region] are instructed to [action] by [date].\n\n' +
      '[Explain the steps or the standard to follow.]\n\n' +
      'Branch managers are responsible for follow-up and should report completion to the Area office.',
  },
  {
    key: 'appreciation',
    label: 'Appreciation',
    subject: 'Letter of appreciation',
    body:
      'On behalf of [Region/Area], I would like to thank [name/team] for [achievement].\n\n' +
      '[What the result meant for the region.]\n\n' +
      'Please keep up the good work.',
  },
  {
    key: 'invitation',
    label: 'Meeting invitation',
    subject: 'Invitation to [meeting name]',
    body:
      'You are kindly invited to attend [meeting name] on [date] at [time] at [place].\n\n' +
      'Agenda:\n1. [Point one]\n2. [Point two]\n\n' +
      'Please confirm your attendance.',
  },
];

// ---------- Branches (Phase 4) ----------

export interface KpiDefault {
  key: string;
  label: string;
  unit: 'ETB' | '%' | 'count';
  higherIsBetter: boolean;
}

/** KPIs every new bank starts with. The Bank Admin can rename, add or remove them. */
export const DEFAULT_KPIS: KpiDefault[] = [
  { key: 'deposits', label: 'Deposits', unit: 'ETB', higherIsBetter: true },
  { key: 'loans', label: 'Loans', unit: 'ETB', higherIsBetter: true },
  { key: 'npl_ratio', label: 'NPL ratio', unit: '%', higherIsBetter: false },
  { key: 'new_accounts', label: 'New accounts', unit: 'count', higherIsBetter: true },
  { key: 'digital_users', label: 'Digital users', unit: 'count', higherIsBetter: true },
];

/** Branches below this % of plan on any KPI are flagged. */
export const DEFAULT_FLAG_THRESHOLD = 90;

/**
 * Achievement against plan, in %. For "lower is better" KPIs (like NPL ratio) the ratio is inverted,
 * so 100% always means "on plan" and below 100% always means "worse than plan".
 */
export function kpiPercent(plan: number | null | undefined, actual: number | null | undefined, higherIsBetter: boolean): number | null {
  if (plan == null || actual == null) return null;
  const p = Number(plan);
  const a = Number(actual);
  if (higherIsBetter) return p > 0 ? Math.round((a / p) * 1000) / 10 : null;
  if (a <= 0) return p >= 0 ? 200 : null;
  return Math.min(999, Math.round((p / a) * 1000) / 10);
}

export interface ChecklistItem {
  key: string;
  section: string;
  text: string;
}

export const DEFAULT_CHECKLIST: ChecklistItem[] = [
  ['Cash and vault', 'Cash count matches the system balance'],
  ['Cash and vault', 'Vault is under dual control and keys are logged'],
  ['Cash and vault', 'Cash limits for tellers and vault are respected'],
  ['Compliance and KYC', 'Customer files are complete (ID, photo, address)'],
  ['Compliance and KYC', 'Large and suspicious transactions are reported on time'],
  ['Compliance and KYC', 'Account opening forms are approved and signed'],
  ['Customer service', 'Queue time at peak hours is acceptable'],
  ['Customer service', 'Complaints register is up to date and followed up'],
  ['Customer service', 'Branch is clean and service charges are displayed'],
  ['Security', 'CCTV is working and recordings are kept'],
  ['Security', 'Alarm and guards are in place'],
  ['Security', 'Fire extinguishers are checked and in date'],
  ['Staff', 'Staff attendance and duty roster are in order'],
  ['Staff', 'Staff are in uniform and know the latest circulars'],
  ['Staff', 'Leave and rotation plan is followed'],
].map(([section, text], i) => ({ key: `item${i + 1}`, section, text }));

/** Visit score: OK items / answered items (N/A not counted) x 100. */
export function visitScore(answers: { answer: 'ok' | 'issue' | 'na' }[]): number | null {
  const answered = answers.filter((a) => a.answer !== 'na');
  if (!answered.length) return null;
  return Math.round((answered.filter((a) => a.answer === 'ok').length / answered.length) * 1000) / 10;
}

export const FINDING_SOURCES = ['internal_audit', 'regulator', 'own_visit'] as const;
export const FINDING_SOURCE_LABELS: Record<(typeof FINDING_SOURCES)[number], string> = {
  internal_audit: 'Internal audit',
  regulator: 'Regulator (NBE)',
  own_visit: 'Own visit',
};
export const FINDING_SEVERITIES = ['low', 'medium', 'high'] as const;
export const SEVERITY_LABELS: Record<(typeof FINDING_SEVERITIES)[number], string> = { low: 'Low', medium: 'Medium', high: 'High' };
export const FINDING_STATUSES = ['open', 'in_progress', 'closed'] as const;
export const FINDING_STATUS_LABELS: Record<(typeof FINDING_STATUSES)[number], string> = { open: 'Open', in_progress: 'In progress', closed: 'Closed' };

export const STAFF_TYPES = ['note', 'mistake', 'good_work', 'warning'] as const;
export const STAFF_TYPE_LABELS: Record<(typeof STAFF_TYPES)[number], string> = { note: 'Note', mistake: 'Mistake', good_work: 'Good work', warning: 'Warning' };
export const STAFF_ACTIONS = ['comment', 'advice', 'first_warning', 'final_warning', 'escalated'] as const;
export const STAFF_ACTION_LABELS: Record<(typeof STAFF_ACTIONS)[number], string> = {
  comment: 'Comment',
  advice: 'Advice',
  first_warning: 'First warning',
  final_warning: 'Final warning',
  escalated: 'Escalated',
};
export const STAFF_STATUSES = ['open', 'improved', 'escalated', 'closed'] as const;
export const STAFF_STATUS_LABELS: Record<(typeof STAFF_STATUSES)[number], string> = {
  open: 'Open',
  improved: 'Improved',
  escalated: 'Escalated',
  closed: 'Closed',
};

export const CUSTOMER_RELATIONSHIPS = ['depositor', 'borrower', 'both'] as const;
export const RELATIONSHIP_LABELS: Record<(typeof CUSTOMER_RELATIONSHIPS)[number], string> = {
  depositor: 'Depositor',
  borrower: 'Borrower',
  both: 'Depositor and borrower',
};

/** Account numbers are never stored: refuse text with 8 or more digits in a row. */
export const looksLikeAccountNumber = (s: string | null | undefined) => !!s && /\d[\d\s-]{6,}\d/.test(s) && (s.match(/\d/g)?.length ?? 0) >= 8;

// ---------- Communication (Phase 5) ----------

const GSM7 = '@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !"#¤%&\'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà';
const GSM7_EXT = '^{}\\[~]|€';

/** How many SMS a text costs. Amharic (and any non-GSM character) uses Unicode: 70 characters, 67 per part. */
export function smsSegments(text: string): { encoding: 'GSM-7' | 'Unicode'; length: number; segments: number } {
  let gsm = true;
  let len = 0;
  for (const ch of text) {
    if (GSM7.includes(ch)) len += 1;
    else if (GSM7_EXT.includes(ch)) len += 2;
    else gsm = false;
  }
  if (!gsm) {
    const n = [...text].length;
    return { encoding: 'Unicode', length: n, segments: n === 0 ? 0 : n <= 70 ? 1 : Math.ceil(n / 67) };
  }
  return { encoding: 'GSM-7', length: len, segments: len === 0 ? 0 : len <= 160 ? 1 : Math.ceil(len / 153) };
}

/** Ethiopian numbers in any common form -> +2519XXXXXXXX; other countries must start with +. Returns null if not a phone number. */
export function normalizePhone(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let s = raw.replace(/[\s()-]/g, '');
  if (/^00\d+$/.test(s)) s = '+' + s.slice(2);
  if (/^0[79]\d{8}$/.test(s)) s = '+251' + s.slice(1);
  else if (/^[79]\d{8}$/.test(s)) s = '+251' + s;
  else if (/^251\d{9}$/.test(s)) s = '+' + s;
  return /^\+\d{8,15}$/.test(s) ? s : null;
}

export const VIP_CONSENT_METHODS = ['written', 'verbal', 'sms_reply', 'email'] as const;
export const VIP_CONSENT_LABELS: Record<(typeof VIP_CONSENT_METHODS)[number], string> = {
  written: 'Signed form',
  verbal: 'Said yes (verbal)',
  sms_reply: 'Replied YES by SMS',
  email: 'Agreed by email',
};

export const BROADCAST_CHANNELS = ['app', 'sms', 'telegram'] as const;
export type BroadcastChannel = (typeof BROADCAST_CHANNELS)[number];

// ---------------------------------------------------------------- Any organisation

/** The platform serves banks first, but any organisation with a similar structure can use it. */
export const ORG_TYPES = ['bank', 'government', 'company', 'other'] as const;
export type OrgType = (typeof ORG_TYPES)[number];
export const ORG_TYPE_LABELS: Record<OrgType, string> = { bank: 'Bank', government: 'Government office', company: 'Company', other: 'Other organisation' };
/** How the app refers to the organisation in sentences ("ask your bank", "ask your office"). */
export const ORG_WORDS: Record<OrgType, string> = { bank: 'bank', government: 'office', company: 'company', other: 'organisation' };

export type BankRoleKey = Exclude<RoleKey, 'super_admin'>;
export interface OrgTemplate {
  levels: string[];
  roles: Record<BankRoleKey, string>;
  modulesOff: ModuleKey[];
}

/** Starting names for structure levels and positions, and modules that start switched off. All can be changed later. */
export const ORG_TEMPLATES: Record<OrgType, OrgTemplate> = {
  bank: {
    levels: DEFAULT_LEVEL_LABELS.map((l) => l.label),
    roles: Object.fromEntries(BANK_ROLE_KEYS.map((k) => [k, DEFAULT_ROLE_LABELS[k]])) as Record<BankRoleKey, string>,
    modulesOff: ['email'],
  },
  government: {
    levels: ['Regional Bureau', 'Zone', 'Woreda Office'],
    roles: {
      bank_admin: 'System Admin',
      regional_director: 'Bureau Head',
      area_manager: 'Zone Head',
      area_officer: 'Zone Expert',
      branch_manager: 'Woreda Head',
      branch_supervisor: 'Team Leader',
      branch_officer: 'Expert',
      assistant: 'Secretary',
      reception: 'Reception',
      data_uploader: 'Data Uploader',
    },
    modulesOff: ['email', 'dashboard', 'watchlist', 'customers'],
  },
  company: {
    levels: ['Region', 'District', 'Office'],
    roles: {
      bank_admin: 'System Admin',
      regional_director: 'Regional Manager',
      area_manager: 'District Manager',
      area_officer: 'District Officer',
      branch_manager: 'Office Manager',
      branch_supervisor: 'Supervisor',
      branch_officer: 'Officer',
      assistant: 'Assistant',
      reception: 'Reception',
      data_uploader: 'Data Uploader',
    },
    modulesOff: ['email', 'watchlist'],
  },
  other: {
    levels: ['Region', 'Area', 'Office'],
    roles: {
      bank_admin: 'System Admin',
      regional_director: 'Regional Head',
      area_manager: 'Area Head',
      area_officer: 'Area Officer',
      branch_manager: 'Office Head',
      branch_supervisor: 'Supervisor',
      branch_officer: 'Officer',
      assistant: 'Assistant',
      reception: 'Reception',
      data_uploader: 'Data Uploader',
    },
    modulesOff: ['email', 'dashboard', 'watchlist', 'customers'],
  },
};

/** Visit checklist for organisations that are not banks. */
export const OFFICE_CHECKLIST: ChecklistItem[] = [
  ['Service', 'The citizen or customer service charter is displayed'],
  ['Service', 'Waiting time at busy hours is acceptable'],
  ['Service', 'Complaints register is up to date and followed up'],
  ['Records', 'Files and records are complete and kept in order'],
  ['Records', 'Reports to the head office were sent on time'],
  ['Office', 'The office is clean and signs are clear'],
  ['Office', 'Computers, printers and network are working'],
  ['Safety', 'Fire extinguishers are checked and in date'],
  ['Safety', 'Cash, stamps and seals are kept safely'],
  ['Staff', 'Staff attendance and duty roster are in order'],
  ['Staff', 'Staff know the latest circulars and instructions'],
  ['Staff', 'Leave and rotation plan is followed'],
].map(([section, text], i) => ({ key: `item${i + 1}`, section, text }));

/** Structure can be up to six levels deep. */
export const MAX_LEVELS = 6;

/* ---------- Visitors & reception ---------- */

export const VISIT_STATUSES = ['waiting', 'queued', 'called', 'in_meeting', 'done', 'redirected', 'rescheduled', 'declined', 'left'] as const;
export type VisitStatus = (typeof VISIT_STATUSES)[number];
export const VISIT_STATUS_LABELS: Record<VisitStatus, string> = {
  waiting: 'Waiting for the assistant',
  queued: 'In the queue',
  called: 'Called in',
  in_meeting: 'With the leader',
  done: 'Served',
  redirected: 'Sent to someone else',
  rescheduled: 'Given another date',
  declined: 'Declined',
  left: 'Left',
};
/** Statuses where the visitor is still in the building and waiting or being served. */
export const VISIT_OPEN: VisitStatus[] = ['waiting', 'queued', 'called', 'in_meeting'];

export const GATE_DEVICES = ['phone', 'tablet', 'both'] as const;
export type GateDevice = (typeof GATE_DEVICES)[number];
export const SMS_LANGUAGES = ['en', 'am', 'both'] as const;
export type SmsLanguage = (typeof SMS_LANGUAGES)[number];

/** Words that can be used in the appointment SMS. */
export const VISITOR_SMS_FIELDS = ['org', 'name', 'host', 'position', 'office', 'date', 'time', 'subject'] as const;
export const DEFAULT_VISITOR_SMS = {
  en: '{org}: Dear {name}, you have an appointment with the {position}, {office}, on {date} at {time}. Subject: {subject}. Please show this message at the gate.',
  am: '{org}: ውድ {name}፣ ከ{position} ({office}) ጋር {date} በ{time} ቀጠሮ አለዎት። ጉዳይ፦ {subject}። እባክዎ ይህንን መልእክት በበሩ ላይ ያሳዩ።',
};

/** Starting case types for each kind of organisation. Each organisation edits its own list. */
export const DEFAULT_CASE_TYPES: Record<OrgType, string[]> = {
  bank: ['Loan request', 'Complaint', 'Account problem', 'Business proposal', 'Meeting by invitation', 'Personal matter'],
  government: ['Complaint', 'Application follow-up', 'Request for a letter', 'Meeting by invitation', 'Personal matter'],
  company: ['Business proposal', 'Supplier or payment', 'Complaint', 'Job application', 'Meeting by invitation', 'Personal matter'],
  other: ['Request', 'Complaint', 'Meeting by invitation', 'Personal matter'],
};

/** Fill {words} in an SMS template. Unknown words stay empty. */
export const fillTemplate = (tpl: string, v: Record<string, string>) => tpl.replace(/\{(\w+)\}/g, (_m, k) => v[k] ?? '').replace(/\s+([.,።])/g, '$1');

/* ---------- AI: services, data areas, languages ---------- */

/**
 * Ready-made settings for AI services. Most speak the same "OpenAI-compatible" language, so any service
 * with an address (base URL), a key and a model name can be added, including one on the organisation's own server.
 * Model names change often: the app can load the current list from the service.
 */
export interface AiPreset {
  key: string;
  label: string;
  provider: 'compatible' | 'openai' | 'gemini' | 'anthropic' | 'test';
  baseUrl?: string;
  model?: string;
  local?: boolean;
  needsKey: boolean;
  note: string;
}
export const AI_PRESETS: AiPreset[] = [
  {
    key: 'deepseek',
    label: 'DeepSeek',
    provider: 'compatible',
    baseUrl: 'https://api.deepseek.com',
    model: 'deepseek-flash',
    needsKey: true,
    note: 'Low cost. Key from platform.deepseek.com',
  },
  {
    key: 'openrouter',
    label: 'OpenRouter (many free models)',
    provider: 'compatible',
    baseUrl: 'https://openrouter.ai/api/v1',
    model: 'openrouter/free',
    needsKey: true,
    note: 'One key for hundreds of models; models ending in :free cost nothing (daily limits apply). Key from openrouter.ai',
  },
  {
    key: 'gemini',
    label: 'Gemini (Google)',
    provider: 'compatible',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    needsKey: true,
    note: 'Has a free tier with daily limits. Key from aistudio.google.com',
  },
  {
    key: 'groq',
    label: 'Groq',
    provider: 'compatible',
    baseUrl: 'https://api.groq.com/openai/v1',
    needsKey: true,
    note: 'Fast open models, free tier with daily limits. Key from console.groq.com',
  },
  { key: 'mistral', label: 'Mistral', provider: 'compatible', baseUrl: 'https://api.mistral.ai/v1', needsKey: true, note: 'Key from console.mistral.ai' },
  {
    key: 'openai',
    label: 'ChatGPT (OpenAI)',
    provider: 'compatible',
    baseUrl: 'https://api.openai.com/v1',
    needsKey: true,
    note: 'Paid. Key from platform.openai.com',
  },
  { key: 'anthropic', label: 'Claude (Anthropic)', provider: 'anthropic', needsKey: true, note: 'Paid. Key from console.anthropic.com' },
  {
    key: 'ollama',
    label: 'Own server: Ollama',
    provider: 'compatible',
    baseUrl: 'http://localhost:11434/v1',
    local: true,
    needsKey: false,
    note: 'Free and private: runs on your own server (at least 16 GB memory). Data does not leave it.',
  },
  {
    key: 'lmstudio',
    label: 'Own server: LM Studio',
    provider: 'compatible',
    baseUrl: 'http://localhost:1234/v1',
    local: true,
    needsKey: false,
    note: 'Free and private, on a computer in your office network.',
  },
  {
    key: 'custom',
    label: 'Other service (any OpenAI-compatible address)',
    provider: 'compatible',
    needsKey: false,
    note: 'Paste the address, key and model name the service gives you.',
  },
  {
    key: 'test',
    label: 'Test mode (no AI)',
    provider: 'test',
    needsKey: false,
    note: 'Shows what would be sent, with names hidden. Nothing leaves the server.',
  },
];

/** What the AI may read to answer questions. Notes, staff records and mail are never read. */
export const AI_DATA_AREAS = ['appointments', 'tasks', 'visitors', 'branches', 'letters', 'directives', 'contacts'] as const;
export type AiDataArea = (typeof AI_DATA_AREAS)[number];
export const AI_DATA_LABELS: Record<AiDataArea, string> = {
  appointments: 'Appointments (personal ones only to an AI on your own server)',
  tasks: 'Tasks',
  visitors: 'Visitors and people served',
  branches: 'Branch results and KPIs',
  letters: 'Letters waiting (subject and status)',
  directives: 'Head Office directives',
  contacts: 'My contacts and follow-ups',
};
/** off: never. local: only to an AI on the organisation's own server. cloud: also to a cloud AI, with names hidden. */
export const AI_DATA_LEVELS = ['off', 'local', 'cloud'] as const;
export type AiDataLevel = (typeof AI_DATA_LEVELS)[number];
export const DEFAULT_AI_DATA: Record<AiDataArea, AiDataLevel> = {
  appointments: 'cloud',
  tasks: 'cloud',
  visitors: 'cloud',
  branches: 'cloud',
  letters: 'cloud',
  directives: 'cloud',
  contacts: 'local',
};

export const AI_FEATURE_KEYS = ['ask', 'letters', 'email', 'briefing', 'translate'] as const;
export type AiFeatureKey = (typeof AI_FEATURE_KEYS)[number];
export const AI_FEATURE_LABELS: Record<AiFeatureKey, string> = {
  ask: 'Ask about my work (answers from the app’s data)',
  letters: 'Draft letters',
  email: 'Draft and summarise emails',
  briefing: 'Morning briefing',
  translate: 'Translate',
};

/** Languages the translator offers. The AI service does the translating; quality varies by language. */
export const TRANSLATE_LANGUAGES: { code: string; label: string }[] = [
  { code: 'en', label: 'English' },
  { code: 'am', label: 'Amharic (አማርኛ)' },
  { code: 'om', label: 'Afaan Oromoo' },
  { code: 'ti', label: 'Tigrinya (ትግርኛ)' },
  { code: 'so', label: 'Somali' },
  { code: 'sid', label: 'Sidaamu Afoo' },
  { code: 'wal', label: 'Wolaytta' },
  { code: 'aa', label: 'Afar' },
  { code: 'ar', label: 'Arabic' },
  { code: 'fr', label: 'French' },
  { code: 'zh', label: 'Chinese' },
];

/* ---------- People: employees, leave, attendance ---------- */

/** How attendance is recorded; the Super Admin chooses one or more per organisation. */
export const ATTENDANCE_METHODS = ['phone', 'phone_location', 'supervisor', 'device_import'] as const;
export type AttendanceMethod = (typeof ATTENDANCE_METHODS)[number];
export const ATTENDANCE_METHOD_LABELS: Record<AttendanceMethod, string> = {
  phone: 'Check in on the phone',
  phone_location: 'Check in on the phone, at the office (location checked)',
  supervisor: 'The supervisor marks attendance',
  device_import: 'Import from a fingerprint or card machine (CSV)',
};
export const ATTENDANCE_STATUSES = ['present', 'late', 'absent', 'leave', 'field', 'holiday'] as const;
export type AttendanceStatus = (typeof ATTENDANCE_STATUSES)[number];
export const ATTENDANCE_STATUS_LABELS: Record<AttendanceStatus, string> = {
  present: 'Present',
  late: 'Late',
  absent: 'Absent',
  leave: 'On leave',
  field: 'Field work',
  holiday: 'Holiday',
};

/** Who approves leave: the direct manager, or the manager and then HR (the organisation admin or a chosen HR person). */
export const LEAVE_APPROVALS = ['manager', 'manager_then_hr'] as const;
export type LeaveApproval = (typeof LEAVE_APPROVALS)[number];
/** Who can see employee profiles (besides the person and the admin). */
export const PROFILE_VISIBILITY = ['managers', 'everyone'] as const;
export type ProfileVisibility = (typeof PROFILE_VISIBILITY)[number];

export const LEAVE_STATUSES = ['pending', 'pending_hr', 'approved', 'declined', 'cancelled'] as const;
export type LeaveStatus = (typeof LEAVE_STATUSES)[number];
export const LEAVE_STATUS_LABELS: Record<LeaveStatus, string> = {
  pending: 'Waiting for the manager',
  pending_hr: 'Waiting for HR',
  approved: 'Approved',
  declined: 'Declined',
  cancelled: 'Cancelled',
};

/**
 * Starting leave types. From the Labour Proclamation No. 1156/2019 for banks and companies (annual 16 working days
 * plus 1 day for every 2 further years, maternity 120, paternity 3, marriage 3, mourning 3). Each organisation's HR
 * checks and edits them: government offices follow civil service rules, and collective agreements may give more.
 * days: null = no yearly balance (for example sick leave, which depends on a doctor's certificate).
 */
export interface LeaveTypeDefault {
  name: string;
  days: number | null;
  extraEvery2Years?: number;
  paid: boolean;
  needsDocument?: boolean;
}
const LABOUR_LEAVE: LeaveTypeDefault[] = [
  { name: 'Annual leave', days: 16, extraEvery2Years: 1, paid: true },
  { name: 'Sick leave', days: null, paid: true, needsDocument: true },
  { name: 'Maternity leave', days: 120, paid: true, needsDocument: true },
  { name: 'Paternity leave', days: 3, paid: true },
  { name: 'Marriage leave', days: 3, paid: true },
  { name: 'Mourning leave', days: 3, paid: true },
  { name: 'Unpaid leave', days: null, paid: false },
];
export const DEFAULT_LEAVE_TYPES: Record<OrgType, LeaveTypeDefault[]> = {
  bank: LABOUR_LEAVE,
  company: LABOUR_LEAVE,
  other: LABOUR_LEAVE,
  government: LABOUR_LEAVE.map((l) => (l.name === 'Paternity leave' ? { ...l, days: 10 } : l)),
};

/** Working days between two dates (both included), counting only the organisation's work days (1 = Monday … 7 = Sunday). */
export function workingDays(from: string, to: string, workDays: number[], holidays: string[] = []): number {
  let n = 0;
  const end = new Date(`${to}T12:00:00Z`);
  const skip = new Set(holidays);
  for (let d = new Date(`${from}T12:00:00Z`); d <= end; d.setUTCDate(d.getUTCDate() + 1)) {
    const dow = ((d.getUTCDay() + 6) % 7) + 1;
    if (workDays.includes(dow) && !skip.has(d.toISOString().slice(0, 10))) n++;
  }
  return n;
}

/* ---------- Performance management ---------- */

export const PMS_PERIODS = ['quarter', 'half', 'year'] as const;
export type PmsPeriod = (typeof PMS_PERIODS)[number];
export const PMS_PERIOD_LABELS: Record<PmsPeriod, string> = { quarter: 'Every 3 months', half: 'Every 6 months', year: 'Every year' };
export const KPI_UNITS = ['ETB', '%', 'count', 'days', 'score'] as const;
export type KpiUnit = (typeof KPI_UNITS)[number];
export const KPI_SOURCES = ['manual', 'branch_data', 'visitors_served', 'tasks_on_time', 'attendance_rate'] as const;
export type KpiSource = (typeof KPI_SOURCES)[number];
export const KPI_SOURCE_LABELS: Record<KpiSource, string> = {
  manual: 'Typed in each month',
  branch_data: 'From the branch data uploads',
  visitors_served: 'Counted by the app: visitors served',
  tasks_on_time: 'Counted by the app: tasks done on time (%)',
  attendance_rate: 'Counted by the app: attendance (%)',
};
export const KPI_AGGREGATES = ['sum', 'last', 'average'] as const;
export type KpiAggregate = (typeof KPI_AGGREGATES)[number];
export const KPI_AGGREGATE_LABELS: Record<KpiAggregate, string> = { sum: 'Add the months', last: 'The last month', average: 'Average of the months' };

export const PMS_EVAL_STATUSES = ['open', 'self_done', 'rated', 'acknowledged', 'reviewed'] as const;
export type PmsEvalStatus = (typeof PMS_EVAL_STATUSES)[number];
export const PMS_EVAL_STATUS_LABELS: Record<PmsEvalStatus, string> = {
  open: 'Not started',
  self_done: 'Self-review done',
  rated: 'Rated by the manager',
  acknowledged: 'Seen by the employee',
  reviewed: 'Reviewed',
};

export interface PmsBand {
  min: number;
  label: string;
}
export const DEFAULT_PMS_BANDS: PmsBand[] = [
  { min: 90, label: 'Outstanding' },
  { min: 80, label: 'Very good' },
  { min: 70, label: 'Good' },
  { min: 60, label: 'Needs improvement' },
  { min: 0, label: 'Poor' },
];
export const DEFAULT_BEHAVIOURS = ['Discipline and punctuality', 'Teamwork', 'Customer and citizen care', 'Initiative', 'Integrity'];

export interface KpiTemplate {
  key: string;
  label: string;
  unit: KpiUnit;
  higherIsBetter: boolean;
  source: KpiSource;
  aggregate: KpiAggregate;
}
/** KPIs every organisation gets: counted by the app itself. */
export const APP_KPIS: KpiTemplate[] = [
  { key: 'people_served', label: 'People served', unit: 'count', higherIsBetter: true, source: 'visitors_served', aggregate: 'sum' },
  { key: 'tasks_on_time', label: 'Tasks done on time', unit: '%', higherIsBetter: true, source: 'tasks_on_time', aggregate: 'average' },
  { key: 'attendance', label: 'Attendance', unit: '%', higherIsBetter: true, source: 'attendance_rate', aggregate: 'average' },
];
/** Starting KPIs by kind of organisation (banks also keep their branch data KPIs). Each organisation edits its own. */
export const DEFAULT_PMS_KPIS: Record<OrgType, KpiTemplate[]> = {
  bank: [],
  government: [
    { key: 'services_on_time', label: 'Services delivered on time', unit: '%', higherIsBetter: true, source: 'manual', aggregate: 'average' },
    { key: 'complaints_resolved', label: 'Complaints resolved', unit: '%', higherIsBetter: true, source: 'manual', aggregate: 'average' },
    { key: 'budget_used', label: 'Budget used as planned', unit: '%', higherIsBetter: true, source: 'manual', aggregate: 'last' },
    { key: 'satisfaction', label: 'Citizen satisfaction', unit: '%', higherIsBetter: true, source: 'manual', aggregate: 'average' },
  ],
  company: [
    { key: 'sales', label: 'Sales', unit: 'ETB', higherIsBetter: true, source: 'manual', aggregate: 'sum' },
    { key: 'collections', label: 'Collections', unit: 'ETB', higherIsBetter: true, source: 'manual', aggregate: 'sum' },
    { key: 'complaints', label: 'Customer complaints', unit: 'count', higherIsBetter: false, source: 'manual', aggregate: 'sum' },
  ],
  other: [{ key: 'work_plan', label: 'Work plan done', unit: '%', higherIsBetter: true, source: 'manual', aggregate: 'average' }],
};

/** Achievement of one KPI: actual against target (the other way round when lower is better), capped at 120%. */
export function achievement(actual: number | null, target: number | null, higherIsBetter: boolean): number | null {
  if (actual === null || target === null) return null;
  if (higherIsBetter) return target === 0 ? (actual > 0 ? 1.2 : 1) : Math.max(0, Math.min(1.2, actual / target));
  if (actual === 0) return 1.2;
  return Math.max(0, Math.min(1.2, target / actual));
}

/* ---------- Projects ---------- */
export const PROJECT_STATUSES = ['planned', 'active', 'on_hold', 'done', 'cancelled'] as const;
export type ProjectStatus = (typeof PROJECT_STATUSES)[number];
export const PROJECT_STATUS_LABELS: Record<ProjectStatus, string> = {
  planned: 'Planned',
  active: 'Active',
  on_hold: 'On hold',
  done: 'Done',
  cancelled: 'Cancelled',
};
/** on_track, at_risk (a milestone is late or spending is ahead of progress), late (past its end date), closed. */
export type ProjectHealth = 'on_track' | 'at_risk' | 'late' | 'closed';
export const PROJECT_HEALTH_LABELS: Record<ProjectHealth, string> = { on_track: 'On track', at_risk: 'At risk', late: 'Late', closed: 'Closed' };

/* ---------- Approvals ---------- */
export const APPROVAL_STATUSES = ['pending', 'approved', 'rejected', 'returned', 'cancelled'] as const;
export type ApprovalStatus = (typeof APPROVAL_STATUSES)[number];
export const APPROVAL_STATUS_LABELS: Record<ApprovalStatus, string> = {
  pending: 'Waiting',
  approved: 'Approved',
  rejected: 'Rejected',
  returned: 'Sent back',
  cancelled: 'Cancelled',
};
export type ApprovalStepStatus = 'waiting' | 'pending' | 'approved' | 'rejected' | 'returned';
export type ApprovalDecision = 'approve' | 'reject' | 'return';

/**
 * Who approves one step. manager: the requester's direct manager. next_manager: the manager of the one who approved
 * the step before. role: the nearest person with that role above the requester (otherwise anyone with it). person: one named person.
 */
export const APPROVER_RULES = ['manager', 'next_manager', 'role', 'person'] as const;
export type ApproverRule = (typeof APPROVER_RULES)[number];
export const APPROVER_RULE_LABELS: Record<ApproverRule, string> = {
  manager: 'Direct manager',
  next_manager: 'The manager above',
  role: 'A position',
  person: 'A named person',
};
export interface ApprovalStepRule {
  rule: ApproverRule;
  roleKey?: string | null;
  userId?: string | null;
  /** The step is only needed when the amount is at least this much. */
  minAmount?: number | null;
}
export interface ApprovalTypeDefault {
  key: string;
  name: string;
  hasAmount: boolean;
  steps: ApprovalStepRule[];
}
/** What every organisation starts with; the Super Admin or the organisation admin changes them. */
export const DEFAULT_APPROVAL_TYPES: ApprovalTypeDefault[] = [
  { key: 'general', name: 'General request', hasAmount: false, steps: [{ rule: 'manager' }] },
  { key: 'purchase', name: 'Purchase request', hasAmount: true, steps: [{ rule: 'manager' }, { rule: 'next_manager', minAmount: 50000 }] },
  { key: 'expense', name: 'Expense claim', hasAmount: true, steps: [{ rule: 'manager' }] },
  { key: 'travel', name: 'Travel request', hasAmount: true, steps: [{ rule: 'manager' }] },
  { key: 'training', name: 'Training request', hasAmount: true, steps: [{ rule: 'manager' }] },
  { key: 'document', name: 'Document sign-off', hasAmount: false, steps: [{ rule: 'manager' }] },
  { key: 'repair', name: 'Repair request', hasAmount: true, steps: [{ rule: 'manager' }] },
];

/* ---------- Budget and expenses ---------- */
export const EXPENSE_STATUSES = ['pending', 'approved', 'rejected', 'cancelled'] as const;
export type ExpenseStatus = (typeof EXPENSE_STATUSES)[number];
export const EXPENSE_STATUS_LABELS: Record<ExpenseStatus, string> = {
  pending: 'Waiting for approval',
  approved: 'Approved',
  rejected: 'Rejected',
  cancelled: 'Cancelled',
};
/** Who sets the budget of an office: only the admin, or also the head of the office above it. */
export type BudgetSetBy = 'admin' | 'admin_and_heads';
export interface BudgetSettings {
  /** Expenses go through Approvals (Expense claim) before they count as spent. */
  approvalRequired: boolean;
  setBy: BudgetSetBy;
  fiscalStartMonth: number;
  /** Warn the approver when spending reaches this share of the budget (percent). */
  warnAt: number;
}
export const DEFAULT_BUDGET_SETTINGS: BudgetSettings = { approvalRequired: true, setBy: 'admin', fiscalStartMonth: 7, warnAt: 90 };
export const DEFAULT_EXPENSE_CATEGORIES = [
  'Office supplies and stationery',
  'Travel and per diem',
  'Fuel and transport',
  'Repairs and maintenance',
  'Marketing and events',
  'Training',
  'Utilities and communication',
  'Hospitality',
  'Other',
];

/* ---------- Assets ---------- */
export const ASSET_STATUSES = ['in_use', 'in_store', 'under_repair', 'disposed', 'lost'] as const;
export type AssetStatus = (typeof ASSET_STATUSES)[number];
export const ASSET_STATUS_LABELS: Record<AssetStatus, string> = {
  in_use: 'In use',
  in_store: 'In store',
  under_repair: 'Under repair',
  disposed: 'Disposed',
  lost: 'Lost or stolen',
};
export const ASSET_CONDITIONS = ['good', 'fair', 'poor', 'broken'] as const;
export type AssetCondition = (typeof ASSET_CONDITIONS)[number];
export const ASSET_CONDITION_LABELS: Record<AssetCondition, string> = { good: 'Good', fair: 'Fair', poor: 'Poor', broken: 'Not working' };
export type AssetEventKind =
  | 'created'
  | 'edited'
  | 'moved'
  | 'assigned'
  | 'returned'
  | 'condition'
  | 'service'
  | 'fault'
  | 'repair_approved'
  | 'repair_rejected'
  | 'repaired'
  | 'disposed'
  | 'note';
/** Who adds and changes assets: only the admin, or also heads for the offices they look after. */
export type AssetManageBy = 'admin' | 'admin_and_heads';
export interface AssetSettings {
  manageBy: AssetManageBy;
  /** A reported fault with a cost goes through Approvals (Repair request). */
  repairApproval: boolean;
}
export const DEFAULT_ASSET_SETTINGS: AssetSettings = { manageBy: 'admin_and_heads', repairApproval: true };
/** Categories every organisation starts with, and how often each needs a service (months; null = no regular service). */
export const DEFAULT_ASSET_CATEGORIES: { name: string; serviceMonths: number | null }[] = [
  { name: 'Computers and printers', serviceMonths: 12 },
  { name: 'Generators and power', serviceMonths: 3 },
  { name: 'Vehicles', serviceMonths: 6 },
  { name: 'Furniture', serviceMonths: null },
  { name: 'ATMs and cash equipment', serviceMonths: 3 },
  { name: 'Security equipment', serviceMonths: 6 },
  { name: 'Air conditioners', serviceMonths: 6 },
  { name: 'Phones and network', serviceMonths: null },
  { name: 'Other', serviceMonths: null },
];

/* ---------- Document library ---------- */
export const DOCUMENT_STATUSES = ['draft', 'pending', 'published', 'archived'] as const;
export type DocumentStatus = (typeof DOCUMENT_STATUSES)[number];
export const DOCUMENT_STATUS_LABELS: Record<DocumentStatus, string> = {
  draft: 'Draft',
  pending: 'Waiting for sign-off',
  published: 'Published',
  archived: 'Archived',
};
/** Who reads a document: everyone, some offices (and the offices under them), or some positions. */
export type DocumentAudience = 'all' | 'units' | 'roles';
/** Who publishes documents: only the admin, or also heads for their offices. */
export type DocumentPublishBy = 'admin' | 'admin_and_heads';
export interface DocumentSettings {
  publishBy: DocumentPublishBy;
  /** Tell the readers when a document is published or gets a new version. */
  notifyReaders: boolean;
}
export const DEFAULT_DOCUMENT_SETTINGS: DocumentSettings = { publishBy: 'admin_and_heads', notifyReaders: true };
/** Kinds of document every organisation starts with; needsSignoff sends a new document or version through Approvals. */
export const DEFAULT_DOCUMENT_TYPES: { name: string; description: string; needsSignoff: boolean; mustConfirm: boolean }[] = [
  { name: 'Policy', description: 'Rules approved by the board or management', needsSignoff: true, mustConfirm: true },
  { name: 'Procedure', description: 'How a task is done, step by step', needsSignoff: true, mustConfirm: true },
  { name: 'Circular', description: 'Instructions and announcements to offices', needsSignoff: false, mustConfirm: true },
  { name: 'Form', description: 'Forms and templates to fill in', needsSignoff: false, mustConfirm: false },
  { name: 'Report', description: 'Reports and studies', needsSignoff: false, mustConfirm: false },
  { name: 'Minutes', description: 'Minutes of meetings', needsSignoff: false, mustConfirm: false },
  { name: 'Other', description: '', needsSignoff: false, mustConfirm: false },
];

/* ---------- Complaints and incidents ---------- */
export const CASE_KINDS = ['complaint', 'incident'] as const;
export type CaseKind = (typeof CASE_KINDS)[number];
export const CASE_STATUSES = ['open', 'in_progress', 'resolved', 'closed'] as const;
export type CaseStatus = (typeof CASE_STATUSES)[number];
export const CASE_STATUS_LABELS: Record<CaseStatus, string> = { open: 'Open', in_progress: 'In progress', resolved: 'Resolved', closed: 'Closed' };
export const CASE_SEVERITIES = ['low', 'medium', 'high', 'critical'] as const;
export type CaseSeverity = (typeof CASE_SEVERITIES)[number];
export const CASE_SEVERITY_LABELS: Record<CaseSeverity, string> = { low: 'Low', medium: 'Medium', high: 'High', critical: 'Critical' };
export const CASE_CHANNELS = ['in_person', 'phone', 'letter', 'email', 'social_media', 'suggestion_box', 'other'] as const;
export type CaseChannel = (typeof CASE_CHANNELS)[number];
export const CASE_CHANNEL_LABELS: Record<CaseChannel, string> = {
  in_person: 'In person',
  phone: 'Phone',
  letter: 'Letter',
  email: 'Email',
  social_media: 'Social media',
  suggestion_box: 'Suggestion box',
  other: 'Other',
};
export interface ComplaintSettings {
  /** Days to resolve a complaint, unless its category says otherwise. */
  complaintDays: number;
  /** Days to resolve an incident, unless its category says otherwise. */
  incidentDays: number;
  /** When a case is overdue, tell the manager above the office head. */
  escalate: boolean;
  /** SMS to the customer with the complaint number (needs an SMS provider). */
  smsAcknowledge: boolean;
  smsTemplate: string | null;
}
export const DEFAULT_COMPLAINT_SMS = '{org}: we received your complaint. Number {number}. We will reply within {days} days.';
export const DEFAULT_COMPLAINT_SETTINGS: ComplaintSettings = { complaintDays: 5, incidentDays: 3, escalate: true, smsAcknowledge: false, smsTemplate: null };
export const DEFAULT_CASE_CATEGORIES: { kind: CaseKind; name: string; description: string; confidential?: boolean }[] = [
  { kind: 'complaint', name: 'Long waiting or slow service', description: 'Queues, delays at the counter' },
  { kind: 'complaint', name: 'Staff behaviour', description: 'Rude, unhelpful or unfair treatment', confidential: true },
  { kind: 'complaint', name: 'Account or transaction error', description: 'Wrong debit, missing deposit, transfer problem' },
  { kind: 'complaint', name: 'ATM or card problem', description: 'Card kept, cash not given, card blocked' },
  { kind: 'complaint', name: 'Fees and charges', description: 'Unexpected or wrong charges' },
  { kind: 'complaint', name: 'Mobile or internet banking', description: 'App, USSD or online banking problems' },
  { kind: 'complaint', name: 'Other complaint', description: '' },
  { kind: 'incident', name: 'Security incident', description: 'Robbery attempt, break-in, threat', confidential: true },
  { kind: 'incident', name: 'Suspected fraud', description: 'Forged documents, suspicious transactions', confidential: true },
  { kind: 'incident', name: 'Cash shortage or excess', description: 'Difference found in a till or vault' },
  { kind: 'incident', name: 'System or network down', description: 'Core system, network or power outage' },
  { kind: 'incident', name: 'Fire, safety or accident', description: 'Fire, flood, injury on the premises' },
  { kind: 'incident', name: 'Other incident', description: '' },
];

/* ---------- Knowledge base ---------- */
export const KB_KINDS = ['answer', 'guide', 'lesson'] as const;
export type KbKind = (typeof KB_KINDS)[number];
export const KB_KIND_LABELS: Record<KbKind, string> = { answer: 'Question and answer', guide: 'How-to guide', lesson: 'Lesson learned' };
export const KB_STATUSES = ['draft', 'review', 'published', 'archived'] as const;
export type KbStatus = (typeof KB_STATUSES)[number];
export const KB_STATUS_LABELS: Record<KbStatus, string> = { draft: 'Draft', review: 'Waiting for review', published: 'Published', archived: 'Archived' };
/** Who may write articles: everyone, heads only, or the admin only. */
export type KbWriteBy = 'everyone' | 'heads' | 'admin';
export interface KbSettings {
  writeBy: KbWriteBy;
  /** Articles by staff are checked by a head or the admin before they are published. */
  reviewRequired: boolean;
}
export const DEFAULT_KB_SETTINGS: KbSettings = { writeBy: 'everyone', reviewRequired: true };
export const DEFAULT_KB_TOPICS: { name: string; description: string }[] = [
  { name: 'Accounts and deposits', description: 'Opening, closing and running accounts' },
  { name: 'Loans and credit', description: 'Applications, collateral, follow-up' },
  { name: 'Cash and vault', description: 'Limits, counting, differences, transport' },
  { name: 'Cards and ATMs', description: 'Card requests, ATM problems' },
  { name: 'Mobile and internet banking', description: 'Registration, PIN, common errors' },
  { name: 'Foreign exchange and remittance', description: 'Rates, documents, money transfer partners' },
  { name: 'Customer service', description: 'Handling customers and complaints' },
  { name: 'IT and systems', description: 'Core banking, printers, network' },
  { name: 'Staff matters', description: 'Leave, benefits, procedures for staff' },
  { name: 'Compliance and AML', description: 'Know your customer, suspicious transactions' },
];
