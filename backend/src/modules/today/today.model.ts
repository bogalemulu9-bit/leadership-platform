// Model: data access for today: queries, columns, types and data rules. Controllers call these; the request is passed only for the audit trail.
import { hasPermission } from '@blp/shared';
import { withCtx, type Ctx } from '../../db/knex';
import { bankTimezone, enabledModules } from '../../lib/bank';
import { addDays, dayBounds, todayIn } from '../../lib/dates';
import { visibleUnitIds } from '../../lib/scope';
import type { AuthUser } from '../../middleware/auth';
import { dashboardData } from '../dashboard/dashboard.model';
import { unreadTotal } from '../hub/hub.model';
import { dueReports } from '../reports/reports.model';
import { todaySummary } from '../visitors/visitors.model';
import { dueFollowUps } from '../contacts/personal.model';
import { attention as assetsAttention } from '../assets/assets.model';
import { attention as casesAttention } from '../complaints/complaints.model';
import { toReview as kbToReview } from '../knowledge/knowledge.model';
import { toConfirm as documentsToConfirm } from '../documents/documents.model';
import { overBudget } from '../budget/budget.model';
import { waitingFor as approvalsWaiting } from '../approvals/approvals.model';

/** Database work for GET /today. */
export const list = (ctx: Ctx, u: AuthUser) =>
  withCtx(ctx, async (trx) => {
    const tz = await bankTimezone(trx, u.bankId);
    const today = todayIn(tz);
    const weekEnd = addDays(today, 6);
    const modules = new Set(await enabledModules(trx, u.bankId));
    const can = (m: string, p: any) => modules.has(m as any) && hasPermission(u.role, p);

    let appointments: any[] = [];
    if (can('appointments', 'calendar.use')) {
      const { start, end } = dayBounds(today, tz);
      appointments = await trx('appointments')
        .where('owner_id', u.id)
        .whereNull('deleted_at')
        .where('starts_at', '>=', start)
        .where('starts_at', '<', end)
        .orderBy('starts_at')
        .select('id', 'title', 'type', 'starts_at', 'ends_at', 'place');
    }

    let tasksDue: any[] = [];
    let overdueTasks = 0;
    if (can('tasks', 'tasks.use')) {
      const rows = await trx('tasks as t')
        .join('users as c', 'c.id', 't.created_by')
        .where('t.assignee_id', u.id)
        .whereNull('t.deleted_at')
        .whereNot('t.status', 'done')
        .where('t.due_date', '<=', today)
        .orderBy('t.due_date')
        .limit(20)
        .select('t.id', 't.title', 't.due_date', 't.status', 't.priority', 't.created_by', 'c.full_name as creator_name');
      tasksDue = rows.map((r: any) => ({ ...r, overdue: r.dueDate < today }));
      overdueTasks = tasksDue.filter((t) => t.overdue).length;
    }

    let directives: any[] = [];
    if (can('directives', 'directives.use')) {
      const units = await visibleUnitIds(trx, u.unitId);
      {
        directives = await trx('directives')
          .where((w) => (units.length ? w.whereIn('org_unit_id', units).orWhere('assignee_id', u.id) : w.where('assignee_id', u.id)))
          .whereNull('deleted_at')
          .whereNotIn('status', ['done', 'reported'])
          .where('due_date', '<=', weekEnd)
          .orderBy('due_date')
          .limit(10)
          .select('id', 'title', 'from_name', 'due_date', 'status');
        directives = directives.map((d) => ({ ...d, overdue: d.dueDate < today }));
      }
    }

    let reports: any[] = [];
    if (can('reports', 'reports.use')) {
      reports = (await dueReports(trx, u.id, today, weekEnd, today)).filter((r) => r.status !== 'submitted');
    }

    // Letters waiting for this person: to sign, or returned with changes to the writer.
    let letters: any[] = [];
    if (modules.has('letters') && (hasPermission(u.role, 'letters.sign') || hasPermission(u.role, 'letters.draft'))) {
      letters = await trx('letters')
        .whereNull('deleted_at')
        .where((w) =>
          w
            .where((a) => a.where('signer_id', u.id).where('status', 'submitted'))
            .orWhere((b) => b.where('drafter_id', u.id).whereNot('signer_id', u.id).where('status', 'changes_requested')),
        )
        .orderBy('updated_at')
        .limit(10)
        .select('id', 'subject', 'recipient_name', 'status', 'signer_id');
    }

    // Branches below plan (latest upload), findings to close, visits to make, people to follow up.
    let flaggedBranches: any[] = [];
    let flaggedCount = 0;
    if (can('dashboard', 'dashboard.view') && u.unitId) {
      const dash = await dashboardData(trx, { id: u.id, bankId: u.bankId, role: u.role, unitId: u.unitId }, {});
      flaggedCount = dash.flaggedCount;
      flaggedBranches = dash.branches
        .filter((b) => b.flagged)
        .map((b) => ({ ...b, worst: Math.min(...b.flags.map((k) => b.values[k].pct ?? 100)) }))
        .sort((a, b) => a.worst - b.worst)
        .slice(0, 5)
        .map((b) => ({
          id: b.id,
          name: b.name,
          areaName: b.areaName,
          flags: b.flags.map((k) => dash.kpis.find((x) => x.key === k)?.label ?? k),
          worst: b.worst,
        }));
    }
    let findingsDue: any[] = [];
    if (can('findings', 'findings.use')) {
      findingsDue = (
        await trx('audit_findings as f')
          .join('org_units as o', 'o.id', 'f.org_unit_id')
          .where('f.responsible_id', u.id)
          .whereNull('f.deleted_at')
          .whereNot('f.status', 'closed')
          .where('f.due_date', '<=', weekEnd)
          .orderBy('f.due_date')
          .limit(10)
          .select('f.id', 'f.finding', 'f.due_date', 'f.severity', 'o.name as unit_name')
      ).map((f: any) => ({ ...f, overdue: f.dueDate < today }));
    }
    let visits: any[] = [];
    if (can('visits', 'visits.use')) {
      visits = await trx('visits as v')
        .join('org_units as o', 'o.id', 'v.org_unit_id')
        .where({ 'v.visitor_id': u.id, 'v.status': 'planned' })
        .where('v.planned_date', '<=', today)
        .orderBy('v.planned_date')
        .limit(10)
        .select('v.id', 'v.planned_date', 'o.name as unit_name');
    }
    const followUps: any[] = [];
    if (can('customers', 'customers.use')) {
      const cs = await trx('key_customers')
        .where('owner_id', u.id)
        .whereNull('deleted_at')
        .where('next_contact_date', '<=', today)
        .orderBy('next_contact_date')
        .limit(10)
        .select('id', 'name', 'phone', 'next_contact_date');
      followUps.push(...cs.map((c: any) => ({ kind: 'customer', id: c.id, title: `Call ${c.name}`, date: c.nextContactDate, phone: c.phone })));
    }
    if (can('staff', 'staff.use')) {
      const sr = await trx('staff_records')
        .where({ author_id: u.id, status: 'open' })
        .whereNull('deleted_at')
        .where('follow_up_date', '<=', today)
        .orderBy('follow_up_date')
        .limit(10)
        .select('id', 'employee_name', 'employee_user_id', 'follow_up_date');
      followUps.push(
        ...sr.map((r: any) => ({
          kind: 'staff',
          id: r.id,
          title: `Follow up with ${r.employeeName}`,
          date: r.followUpDate,
          employeeUserId: r.employeeUserId,
          employeeName: r.employeeName,
        })),
      );
    }

    let unreadMessages = 0;
    if (can('hub', 'hub.use')) unreadMessages += await unreadTotal(trx, u);
    if (can('email', 'email.use') && u.role !== 'assistant') {
      const m = await trx('mail_messages as m')
        .join('mail_accounts as a', 'a.id', 'm.account_id')
        .where({ 'a.user_id': u.id, 'm.folder': 'INBOX', 'm.is_read': false })
        .count('* as n')
        .first();
      unreadMessages += Number(m?.n ?? 0);
    }

    // Visitors today: who is waiting for this leader at the gate.
    const visitors = can('visitors', 'visitors.receive') ? await todaySummary(trx, u, tz) : null;
    // Contacts I meant to follow up with by today.
    const contactFollowUps = can('contacts', 'notes.use') ? await dueFollowUps(trx, u, today) : null;

    // Requests waiting for my approval.
    const approvals = modules.has('approvals' as any) ? await approvalsWaiting(trx, u) : null;

    // Budget lines of my offices that reached the warning level this year.
    const budgetWarnings = modules.has('budget' as any) ? await overBudget(trx, u) : [];

    // Assets whose service is due, and items not working, in the offices I look after.
    const assets = modules.has('assets' as any) ? await assetsAttention(trx, u) : null;

    // Documents I must read and confirm.
    const documents = modules.has('documents' as any) ? await documentsToConfirm(trx, u) : null;

    // Complaints and incidents I handle.
    const cases = modules.has('complaints' as any) ? await casesAttention(trx, u) : null;

    // Knowledge base articles waiting for my review.
    const knowledge = modules.has('knowledge' as any) ? await kbToReview(trx, u) : null;

    const unread = await trx('notifications').where('user_id', u.id).whereNull('read_at').count('* as n').first();
    const latest = await trx('notifications').where('user_id', u.id).orderBy('created_at', 'desc').limit(5);
    return {
      date: today,
      counters: {
        appointmentsToday: appointments.length,
        overdueTasks,
        unreadMessages,
        reportsDueThisWeek: reports.length,
        unreadNotifications: Number(unread?.n ?? 0),
        lettersWaiting: letters.length,
        flaggedBranches: flaggedCount,
        visitorsWaiting: visitors?.waiting ?? 0,
        approvalsWaiting: approvals?.count ?? 0,
      },
      visitors,
      contactFollowUps,
      approvals,
      budgetWarnings,
      assets,
      documents,
      cases,
      knowledge,
      appointments,
      tasksDue,
      directives,
      reports,
      letters,
      flaggedBranches,
      findingsDue,
      visits,
      followUps,
      notifications: latest,
    };
  });
