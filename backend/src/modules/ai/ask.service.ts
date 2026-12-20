// "Ask about my work": the AI answers from the app's own data, through a fixed set of read-only questions.
// The AI never writes to or queries the database itself. Each question runs with the person's own access
// (row-level security and their part of the structure), and only for the data areas that the organisation
// and the person allow. Notes, staff records and mail are never read.
import { hasPermission, type AiDataArea, type AiDataLevel } from '@blp/shared';
import type { Trx } from '../../db/knex';
import { bankTimezone } from '../../lib/bank';
import { addDays, dayBounds, todayIn } from '../../lib/dates';
import type { AuthUser } from '../../middleware/auth';
import { dueFollowUps } from '../contacts/personal.model';
import { dashboardData } from '../dashboard/dashboard.model';
import { reportIn as visitorReport, todaySummary } from '../visitors/visitors.model';

export type Range = 'today' | 'tomorrow' | 'yesterday' | 'this_week' | 'next_week' | 'last_week' | 'this_month' | 'last_month';
export interface ToolCall {
  tool: AiDataArea;
  range?: Range;
}
export interface Fact {
  area: AiDataArea;
  /** What was looked at, shown to the person under the answer. */
  label: string;
  /** Facts for an AI on the organisation's own server. */
  lines: string[];
  /** Facts for a cloud AI (the same, minus anything that may only stay local). */
  cloudLines: string[];
  count: number;
}

// ------------------------------------------------------------------ which questions to run

const RANGES: [RegExp, Range][] = [
  [/\b(last|previous) week\b|ባለፈው ሳምንት|ያለፈው ሳምንት/i, 'last_week'],
  [/\bnext week\b|በሚቀጥለው ሳምንት|የሚቀጥለው ሳምንት/i, 'next_week'],
  [/\bthis week\b|\bweek\b|በዚህ ሳምንት|ሳምንት/i, 'this_week'],
  [/\b(last|previous) month\b|ባለፈው ወር|ያለፈው ወር/i, 'last_month'],
  [/\bthis month\b|\bmonth\b|በዚህ ወር|ወር/i, 'this_month'],
  [/\btomorrow\b|ነገ/i, 'tomorrow'],
  [/\byesterday\b|ትናንት|ትላንት/i, 'yesterday'],
  [/\btoday\b|ዛሬ/i, 'today'],
];
const AREAS: [RegExp, AiDataArea][] = [
  [/appointment|meeting|calendar|schedule|agenda|ቀጠሮ|ስብሰባ/i, 'appointments'],
  [/task|to-?do|overdue|late work|assigned|ተግባር|ሥራ|ስራ/i, 'tasks'],
  [/visitor|served|serve|people came|walk-?in|queue|reception|guest|እንግዳ|ተስተናገ|ወረፋ/i, 'visitors'],
  [/branch|kpi|deposit|loan|plan|target|performance|result|ቅርንጫፍ|ተቀማጭ|ብድር|ዕቅድ|እቅድ|አፈጻጸም/i, 'branches'],
  [/letter|memo|sign|signature|ደብዳቤ|ፊርማ/i, 'letters'],
  [/directive|head office|instruction|መመሪያ|ዋና መሥሪያ|ዋና መስሪያ/i, 'directives'],
  [/contact|follow.?up|call back|customer|ክትትል|ደንበኛ|ስልክ/i, 'contacts'],
];

/** Read the question for what it is about, without calling the AI (fast, and saves free-tier requests). */
export function routeQuestion(q: string): ToolCall[] {
  const range = RANGES.find(([re]) => re.test(q))?.[1];
  const calls: ToolCall[] = [];
  for (const [re, tool] of AREAS) if (re.test(q)) calls.push({ tool, ...(range ? { range } : {}) });
  return calls;
}

/** When the words do not say it, the AI chooses from the list (it can only name questions, nothing else). */
export const PLANNER_PROMPT = `You choose which of the app's read-only questions are needed to answer the user. Available:
appointments(range), tasks(), visitors(range), branches(), letters(), directives(), contacts().
range is one of: today, tomorrow, yesterday, this_week, next_week, last_week, this_month, last_month.
Answer with JSON only, for example {"calls":[{"tool":"visitors","range":"last_week"}]}. Use {"calls":[]} if none is needed.`;

export function parsePlan(text: string): ToolCall[] {
  const m = text.match(/\{[\s\S]*\}/);
  if (!m) return [];
  try {
    const j = JSON.parse(m[0]);
    const ok = new Set(['appointments', 'tasks', 'visitors', 'branches', 'letters', 'directives', 'contacts']);
    const rs = new Set(RANGES.map((r) => r[1]));
    return (Array.isArray(j.calls) ? j.calls : [])
      .filter((c: any) => ok.has(c?.tool))
      .slice(0, 4)
      .map((c: any) => ({ tool: c.tool, ...(rs.has(c.range) ? { range: c.range } : {}) }));
  } catch {
    return [];
  }
}

// ------------------------------------------------------------------ dates

function rangeDates(range: Range, today: string): { from: string; to: string; label: string } {
  const d = new Date(`${today}T12:00:00Z`);
  const dow = (d.getUTCDay() + 6) % 7; // Monday = 0
  const monday = addDays(today, -dow);
  const first = `${today.slice(0, 8)}01`;
  const prevFirst = (() => {
    const x = new Date(`${first}T12:00:00Z`);
    x.setUTCMonth(x.getUTCMonth() - 1);
    return x.toISOString().slice(0, 10);
  })();
  switch (range) {
    case 'tomorrow':
      return { from: addDays(today, 1), to: addDays(today, 1), label: 'tomorrow' };
    case 'yesterday':
      return { from: addDays(today, -1), to: addDays(today, -1), label: 'yesterday' };
    case 'this_week':
      return { from: monday, to: addDays(monday, 6), label: 'this week' };
    case 'next_week':
      return { from: addDays(monday, 7), to: addDays(monday, 13), label: 'next week' };
    case 'last_week':
      return { from: addDays(monday, -7), to: addDays(monday, -1), label: 'last week' };
    case 'this_month':
      return { from: first, to: today, label: 'this month' };
    case 'last_month':
      return { from: prevFirst, to: addDays(first, -1), label: 'last month' };
    default:
      return { from: today, to: today, label: 'today' };
  }
}

// ------------------------------------------------------------------ the read-only questions

const hhmm = (d: Date, tz: string) =>
  new Intl.DateTimeFormat('en-GB', { timeZone: tz, weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(d);

/** What this person may let the AI read: the organisation's level for each area, minus what they switched off themselves. */
export function levels(org: Record<AiDataArea, AiDataLevel>, off: string[]): Record<AiDataArea, AiDataLevel> {
  const out = { ...org };
  for (const a of off) if (a in out) (out as any)[a] = 'off';
  return out;
}

/** Run the chosen questions with the person's own access. Areas that are off are skipped (and said so). */
export async function gather(trx: Trx, u: AuthUser, calls: ToolCall[], lv: Record<AiDataArea, AiDataLevel>): Promise<{ facts: Fact[]; skipped: AiDataArea[] }> {
  const tz = await bankTimezone(trx, u.bankId);
  const today = todayIn(tz);
  const facts: Fact[] = [];
  const skipped: AiDataArea[] = [];
  const seen = new Set<string>();
  for (const c of calls) {
    const key = `${c.tool}:${c.range ?? ''}`;
    if (seen.has(key)) continue;
    seen.add(key);
    if (lv[c.tool] === 'off') {
      skipped.push(c.tool);
      continue;
    }
    const f = await runTool(trx, u, c, today, tz);
    if (!f) continue;
    // "local": nothing of this area may go to a cloud service.
    if (lv[c.tool] === 'local') f.cloudLines = [];
    facts.push(f);
  }
  return { facts, skipped };
}

async function runTool(trx: Trx, u: AuthUser, c: ToolCall, today: string, tz: string): Promise<Fact | null> {
  switch (c.tool) {
    case 'appointments': {
      if (!hasPermission(u.role, 'calendar.use')) return null;
      const r = rangeDates(c.range ?? 'today', today);
      const { start } = dayBounds(r.from, tz);
      const { end } = dayBounds(r.to, tz);
      const rows = await trx('appointments')
        .where('owner_id', u.id)
        .whereNull('deleted_at')
        .where('starts_at', '>=', start)
        .where('starts_at', '<', end)
        .orderBy('starts_at')
        .limit(40)
        .select('title', 'type', 'starts_at', 'place', 'people', 'visitor_name');
      const line = (a: any) =>
        `${hhmm(a.startsAt, tz)}: ${a.title}${a.place ? ` at ${a.place}` : ''}${a.visitorName ? ` (visitor ${a.visitorName})` : a.people ? ` with ${a.people}` : ''}`;
      // Personal appointments never go to a cloud AI; only their number.
      const personal = rows.filter((a: any) => a.type === 'personal');
      const work = rows.filter((a: any) => a.type !== 'personal');
      return {
        area: 'appointments',
        label: `Your appointments ${r.label}`,
        lines: [`My appointments ${r.label} (${r.from} to ${r.to}): ${rows.length}`, ...rows.map(line)],
        cloudLines: [
          `My appointments ${r.label} (${r.from} to ${r.to}): ${rows.length}`,
          ...work.map(line),
          ...(personal.length ? [`Plus ${personal.length} personal appointment(s), details private`] : []),
        ],
        count: rows.length,
      };
    }
    case 'tasks': {
      if (!hasPermission(u.role, 'tasks.use')) return null;
      const mine = await trx('tasks')
        .where('assignee_id', u.id)
        .whereNull('deleted_at')
        .whereNot('status', 'done')
        .orderBy('due_date')
        .limit(30)
        .select('title', 'due_date', 'status', 'priority');
      const given = await trx('tasks as t')
        .join('users as a', 'a.id', 't.assignee_id')
        .where('t.created_by', u.id)
        .whereNot('t.assignee_id', u.id)
        .whereNull('t.deleted_at')
        .whereNot('t.status', 'done')
        .orderBy('t.due_date')
        .limit(30)
        .select('t.title', 't.due_date', 't.status', 'a.full_name as who');
      const late = (d: string | null) => (d && d < today ? ' LATE' : '');
      const lines = [
        `Today is ${today}.`,
        `My open tasks: ${mine.length}`,
        ...mine.map((t: any) => `- ${t.title} (due ${t.dueDate ?? 'no date'}, ${t.status}${late(t.dueDate)})`),
        `Open tasks I gave to others: ${given.length}`,
        ...given.map((t: any) => `- ${t.title} to ${t.who} (due ${t.dueDate ?? 'no date'}, ${t.status}${late(t.dueDate)})`),
      ];
      return { area: 'tasks', label: 'Your tasks and the tasks you gave', lines, cloudLines: lines, count: mine.length + given.length };
    }
    case 'visitors': {
      if (!hasPermission(u.role, 'visitors.receive') && !hasPermission(u.role, 'visitors.queue') && !hasPermission(u.role, 'dashboard.view')) return null;
      const r = rangeDates(c.range ?? 'today', today);
      const rep = await visitorReport(trx, u, { from: r.from, to: r.to });
      const lines = [
        `Visitors ${r.label} (${r.from} to ${r.to}): ${rep.totals.registered} came, ${rep.totals.served} served, ${rep.totals.left} left before being served, ${rep.totals.declined} declined, ${rep.totals.redirected + rep.totals.rescheduled} sent on or given another date.`,
        ...rep.leaders
          .filter((l: any) => l.registered > 0)
          .map(
            (l: any) =>
              `- ${l.title} ${l.name} (${l.office}): ${l.registered} came, ${l.served} served${l.avgWaitMin !== null ? `, average wait ${l.avgWaitMin} min` : ''}`,
          ),
        rep.caseTypes.length ? `Cases: ${rep.caseTypes.map((x: any) => `${x.name} ${x.count}`).join(', ')}` : 'Cases: none',
      ];
      if ((c.range ?? 'today') === 'today' && hasPermission(u.role, 'visitors.receive')) {
        const s = await todaySummary(trx, u, tz);
        lines.push(`Waiting for me now: ${s.waiting}${s.next ? `, next ${s.next.name}` : ''}`);
      }
      return { area: 'visitors', label: `Visitors ${r.label}`, lines, cloudLines: lines, count: rep.totals.registered };
    }
    case 'branches': {
      if (!hasPermission(u.role, 'dashboard.view') || !u.unitId) return null;
      const d = await dashboardData(trx, { id: u.id, bankId: u.bankId, role: u.role, unitId: u.unitId }, {});
      const flagged = d.branches.filter((b: any) => b.flagged);
      const lines = [
        `Branch results for ${d.period ?? 'the latest period'}: ${d.branches.length} branches in my scope, ${flagged.length} below plan.`,
        ...flagged
          .slice(0, 15)
          .map(
            (b: any) =>
              `- ${b.name}: ${b.flags.map((f: string) => `${d.kpis.find((k: any) => k.key === f)?.label ?? f} ${b.values[f]?.pct ?? '?'}% of plan`).join(', ')}`,
          ),
      ];
      return { area: 'branches', label: 'Branch results in your scope', lines, cloudLines: lines, count: d.branches.length };
    }
    case 'letters': {
      if (!hasPermission(u.role, 'letters.draft')) return null;
      const toSign = await trx('letters').where({ signer_id: u.id, status: 'submitted' }).whereNull('deleted_at').limit(20).select('subject', 'updated_at');
      const mine = await trx('letters')
        .where({ drafter_id: u.id })
        .whereIn('status', ['draft', 'submitted', 'changes_requested'])
        .whereNull('deleted_at')
        .limit(20)
        .select('subject', 'status');
      const lines = [
        `Letters waiting for my signature: ${toSign.length}`,
        ...toSign.map((l: any) => `- ${l.subject}`),
        `My letters not yet signed: ${mine.length}`,
        ...mine.map((l: any) => `- ${l.subject} (${l.status})`),
      ];
      return { area: 'letters', label: 'Letters waiting', lines, cloudLines: lines, count: toSign.length + mine.length };
    }
    case 'directives': {
      if (!hasPermission(u.role, 'directives.use')) return null;
      const rows = await trx('directives')
        .where('created_by', u.id)
        .whereNull('deleted_at')
        .whereNotIn('status', ['done', 'reported'])
        .orderBy('due_date')
        .limit(20)
        .select('title', 'due_date', 'status');
      const lines = [`Open Head Office directives: ${rows.length}`, ...rows.map((d: any) => `- ${d.title} (due ${d.dueDate ?? 'no date'}, ${d.status})`)];
      return { area: 'directives', label: 'Head Office directives', lines, cloudLines: lines, count: rows.length };
    }
    case 'contacts': {
      if (!hasPermission(u.role, 'notes.use')) return null;
      const f = await dueFollowUps(trx, u, addDays(today, 7));
      const lines = [
        `Contacts to follow up by ${addDays(today, 7)}: ${f.count}`,
        ...f.items.map((x: any) => `- ${x.name}${x.organisation ? ` (${x.organisation})` : ''}: ${x.followUpNote ?? 'follow up'} by ${x.followUpOn}`),
      ];
      return { area: 'contacts', label: 'Your contact follow-ups', lines, cloudLines: lines, count: f.count };
    }
  }
  return null;
}
