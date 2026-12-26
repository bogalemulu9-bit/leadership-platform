import { translate, tx } from '../i18n/index';
import { AiBriefing, useAi } from './ai/AiPieces';
import { VisitorsTodayCard } from './visitors/VisitorScreens';
import { CheckInCard } from './people/PeopleScreens';
import React, { useState } from 'react';
import { Pressable, RefreshControl, View } from 'react-native';
import { useResponsive } from '../theme/responsive';
import { useQuery } from '@tanstack/react-query';
import { api } from '../models/api';
import type { Appointment, DueReport } from '../models/types';
import { useAuth } from '../controllers/AuthContext';
import { friendlyDate, timeOf, dateText, todayISO } from '../utils/dates';
import { useTheme } from '../theme/theme';
import { Card, EmptyState, Icon, Row, Screen, Section, Sheet, Txt, type IconName } from '../components/index';

interface Today {
  date: string;
  counters: {
    appointmentsToday: number;
    overdueTasks: number;
    unreadMessages: number;
    reportsDueThisWeek: number;
    unreadNotifications: number;
    lettersWaiting?: number;
    flaggedBranches?: number;
    visitorsWaiting?: number;
    approvalsWaiting?: number;
  };
  budgetWarnings?: { unitId: string; office: string; category: string; budget: number; spent: number; pct: number }[];
  assets?: { serviceDue: { id: string; tag: string; name: string; office: string; nextServiceOn: string }[]; notWorking: number } | null;
  documents?: { count: number; items: { id: string; title: string; typeName: string }[] } | null;
  cases?: {
    count: number;
    overdue: number;
    items: { id: string; number: string; title: string; office: string; dueOn: string; overdue: boolean; confidential: boolean }[];
  } | null;
  knowledge?: { count: number; items: { id: string; title: string; author: string }[] } | null;
  approvals?: { count: number; items: { id: string; title: string; amount: number | null; requesterName: string; createdAt: string }[] } | null;
  visitors?: React.ComponentProps<typeof VisitorsTodayCard>['data'];
  contactFollowUps?: {
    count: number;
    items: { id: string; name: string; organisation: string | null; followUpOn: string; followUpNote: string | null }[];
  } | null;
  appointments: Appointment[];
  tasksDue: { id: string; title: string; dueDate: string; overdue: boolean; createdBy: string; creatorName: string }[];
  directives: { id: string; title: string; fromName: string; dueDate: string; overdue: boolean }[];
  reports: DueReport[];
  letters?: { id: string; subject: string; recipientName: string; status: string; signerId: string }[];
  flaggedBranches?: { id: string; name: string; areaName: string | null; flags: string[]; worst: number }[];
  findingsDue?: { id: string; finding: string; dueDate: string; severity: string; unitName: string; overdue: boolean }[];
  visits?: { id: string; plannedDate: string; unitName: string }[];
  followUps?: {
    kind: 'customer' | 'staff';
    id: string;
    title: string;
    date: string;
    phone?: string | null;
    employeeUserId?: string | null;
    employeeName?: string;
  }[];
  notifications: { id: string; title: string; body: string | null; createdAt: string; readAt: string | null; link: string | null }[];
}

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
}

export function TodayScreen({ navigation }: any) {
  const t = useTheme();
  const { me } = useAuth();
  const [quick, setQuick] = useState(false);
  const { cols } = useResponsive();
  const ai = useAi();
  const q = useQuery({ queryKey: ['today'], queryFn: () => api<{ data: Today }>('/today').then((r) => r.data) });
  const has = (m: string, p: string) => !!me?.modules.includes(m as any) && !!me.permissions.includes(p as any);
  const d = q.data;
  const c = d?.counters;
  const tiles: { label: string; value: number | undefined; icon: IconName; alert?: boolean; go: () => void }[] = [
    { label: 'Appointments today', value: c?.appointmentsToday, icon: 'calendar-outline', go: () => navigation.navigate('Calendar') },
    { label: 'Overdue tasks', value: c?.overdueTasks, icon: 'alert-circle-outline', alert: !!c?.overdueTasks, go: () => navigation.navigate('Tasks') },
    has('dashboard', 'dashboard.view')
      ? {
          label: 'Branches below plan',
          value: c?.flaggedBranches,
          icon: 'stats-chart-outline' as IconName,
          alert: !!c?.flaggedBranches,
          go: () => navigation.navigate('Dashboard'),
        }
      : { label: 'Unread messages', value: c?.unreadMessages, icon: 'chatbubbles-outline' as IconName, go: () => navigation.navigate('Messages') },
    has('reports', 'reports.use')
      ? {
          label: 'Reports to send',
          value: c?.reportsDueThisWeek,
          icon: 'document-text-outline' as IconName,
          alert: !!d?.reports.some((r) => r.status === 'late'),
          go: () => navigation.navigate('Reports'),
        }
      : {
          label: 'Unread notifications',
          value: c?.unreadNotifications,
          icon: 'notifications-outline' as IconName,
          go: () => navigation.navigate('Notifications'),
        },
  ];
  const first = me?.user.fullName.split(' ')[0] ?? '';
  const date = dateText(todayISO(), { weekday: 'long', month: 'long' });
  const quickItems = [
    has('tasks', 'tasks.use') && { icon: 'checkmark-done-outline' as IconName, label: 'Task', go: () => navigation.navigate('TaskForm', {}) },
    has('appointments', 'calendar.use') && { icon: 'calendar-outline' as IconName, label: 'Appointment', go: () => navigation.navigate('AppointmentForm', {}) },
    has('notes', 'notes.use') && { icon: 'reader-outline' as IconName, label: 'Note', go: () => navigation.navigate('NoteEditor', {}) },
    has('notes', 'notes.use') && {
      icon: 'people-outline' as IconName,
      label: 'Meeting note',
      go: () => navigation.navigate('NoteEditor', { type: 'meeting' }),
    },
    has('visitors', 'visitors.queue') && { icon: 'enter-outline' as IconName, label: 'Book a visitor', go: () => navigation.navigate('BookVisitor', {}) },
    has('directives', 'directives.use') && {
      icon: 'flag-outline' as IconName,
      label: 'Directive from Head Office',
      go: () => navigation.navigate('DirectiveForm', {}),
    },
    has('letters', 'letters.draft') && { icon: 'mail-outline' as IconName, label: 'Letter', go: () => navigation.navigate('LetterForm', {}) },
    has('visits', 'visits.use') && { icon: 'clipboard-outline' as IconName, label: 'Branch visit', go: () => navigation.navigate('VisitForm', {}) },
    has('findings', 'findings.use') && {
      icon: 'shield-checkmark-outline' as IconName,
      label: 'Audit finding',
      go: () => navigation.navigate('FindingForm', {}),
    },
    has('staff', 'staff.use') && { icon: 'person-outline' as IconName, label: 'Staff note (private)', go: () => navigation.navigate('StaffRecordForm', {}) },
  ].filter(Boolean) as { icon: IconName; label: string; go: () => void }[];

  return (
    <View style={{ flex: 1 }}>
      <Screen refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} />}>
        <View style={{ gap: 4 }}>
          <Txt v="muted">{date}</Txt>
          <Txt v="title">
            {greeting()}, {first}
          </Txt>
          {me?.unit ? (
            <Txt v="muted">
              {me.user.roleLabel} · {me.unit.name}
            </Txt>
          ) : null}
        </View>

        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
          {tiles.map((tile) => (
            <Card key={tile.label} onPress={tile.go} style={{ flexBasis: cols(2, 3, 4), flexGrow: 1, gap: 6 }}>
              <Icon name={tile.icon} color={tile.alert ? t.c.danger : t.c.link} />
              <Txt v="title" color={tile.alert ? t.c.danger : t.c.text}>
                {tile.value ?? '–'}
              </Txt>
              <Txt v="muted">{tile.label}</Txt>
            </Card>
          ))}
        </View>

        {me?.modules.includes('people') ? <CheckInCard compact /> : null}
        {d?.visitors ? <VisitorsTodayCard data={d.visitors} onPress={() => navigation.navigate('Visitors')} /> : null}
        {d?.approvals?.count ? (
          <Section title={tx('To approve ({0})', String(d.approvals.count))}>
            {d.approvals.items.map((a) => (
              <Row
                key={a.id}
                icon="checkmark-done-outline"
                title={a.title}
                subtitle={[a.requesterName, a.amount !== null ? `${Intl.NumberFormat('en').format(a.amount)} ETB` : null].filter(Boolean).join(' · ')}
                chevron
                onPress={() => navigation.navigate('ApprovalDetail', { id: a.id })}
              />
            ))}
            <Row title={translate('See all')} chevron last onPress={() => navigation.navigate('Approvals')} />
          </Section>
        ) : null}
        {d?.budgetWarnings?.length ? (
          <Section title="Budget running out">
            {d.budgetWarnings.map((b, i, a) => (
              <Row
                key={`${b.unitId}${b.category}`}
                icon="wallet-outline"
                iconColor={b.pct > 100 ? t.c.danger : t.c.accent}
                title={`${translate(b.category)} · ${b.pct}%`}
                subtitle={tx('{0}: {1} of {2} ETB', b.office, Intl.NumberFormat('en').format(b.spent), Intl.NumberFormat('en').format(b.budget))}
                chevron
                last={i === a.length - 1}
                onPress={() => navigation.navigate('Budget')}
              />
            ))}
          </Section>
        ) : null}
        {d?.assets ? (
          <Section title="Equipment">
            {d.assets.serviceDue.map((a) => (
              <Row
                key={a.id}
                icon="construct-outline"
                title={a.name}
                subtitle={tx('{0} · service {1}', a.office, dateText(a.nextServiceOn, { month: 'short' }))}
                chevron
                onPress={() => navigation.navigate('AssetDetail', { id: a.id })}
              />
            ))}
            {d.assets.notWorking ? (
              <Row
                icon="warning-outline"
                iconColor={t.c.danger}
                title={tx('{0} not working', String(d.assets.notWorking))}
                chevron
                onPress={() => navigation.navigate('Assets')}
              />
            ) : null}
            <Row title={translate('See all')} chevron last onPress={() => navigation.navigate('Assets')} />
          </Section>
        ) : null}
        {d?.documents?.count ? (
          <Section title={tx('To read and confirm ({0})', String(d.documents.count))}>
            {d.documents.items.map((x, i, a) => (
              <Row
                key={x.id}
                icon="document-text-outline"
                title={x.title}
                subtitle={translate(x.typeName)}
                chevron
                last={i === a.length - 1}
                onPress={() => navigation.navigate('DocumentDetail', { id: x.id })}
              />
            ))}
          </Section>
        ) : null}
        {d?.cases?.count ? (
          <Section
            title={
              d.cases.overdue
                ? tx('Cases to handle ({0}, {1} overdue)', String(d.cases.count), String(d.cases.overdue))
                : tx('Cases to handle ({0})', String(d.cases.count))
            }
          >
            {d.cases.items.map((c) => (
              <Row
                key={c.id}
                icon="chatbubbles-outline"
                iconColor={c.overdue ? t.c.danger : undefined}
                title={c.confidential ? c.number : `${c.number} · ${c.title}`}
                subtitle={tx('{0} · due {1}', c.office, dateText(c.dueOn, { month: 'short' }))}
                chevron
                onPress={() => navigation.navigate('ComplaintDetail', { id: c.id })}
              />
            ))}
            <Row title={translate('See all')} chevron last onPress={() => navigation.navigate('Complaints')} />
          </Section>
        ) : null}
        {d?.knowledge?.count ? (
          <Section title={tx('Articles to review ({0})', String(d.knowledge.count))}>
            {d.knowledge.items.map((a, i, all) => (
              <Row
                key={a.id}
                icon="bulb-outline"
                title={a.title}
                subtitle={a.author}
                chevron
                last={i === all.length - 1}
                onPress={() => navigation.navigate('ArticleDetail', { id: a.id })}
              />
            ))}
          </Section>
        ) : null}
        {d?.contactFollowUps?.count ? (
          <Section title={tx('Follow up ({0})', String(d.contactFollowUps.count))}>
            {d.contactFollowUps.items.map((c, i, a) => (
              <Row
                key={c.id}
                icon="call-outline"
                title={c.name}
                subtitle={[c.followUpNote, c.organisation].filter(Boolean).join(' · ')}
                chevron
                last={i === a.length - 1}
                onPress={() => navigation.navigate('Contacts')}
              />
            ))}
          </Section>
        ) : null}

        <AiBriefing />
        {ai.data?.enabled && ai.data.features?.ask ? (
          <Section>
            <Row
              icon="sparkles-outline"
              title="Ask AI about my work"
              subtitle="For example: how many people did I serve last week?"
              chevron
              last
              onPress={() => navigation.navigate('Ask')}
            />
          </Section>
        ) : null}

        {has('appointments', 'calendar.use') ? (
          <Section title="Today's appointments">
            {d?.appointments.length ? (
              d.appointments.map((a, i) => (
                <Row
                  key={a.id}
                  icon={a.type === 'personal' ? 'person-outline' : 'briefcase-outline'}
                  iconColor={a.type === 'personal' ? t.c.accent : undefined}
                  title={`${timeOf(a.startsAt)}  ${a.title}`}
                  subtitle={a.place}
                  chevron
                  last={i === d.appointments.length - 1}
                  onPress={() => navigation.navigate('AppointmentDetail', { id: a.id })}
                />
              ))
            ) : (
              <EmptyState icon="calendar-clear-outline" title="Nothing scheduled today" />
            )}
          </Section>
        ) : null}

        {d?.tasksDue.length ? (
          <Section title="Tasks due today and overdue">
            {d.tasksDue.map((task, i) => (
              <Row
                key={task.id}
                icon={task.overdue ? 'alert-circle' : 'ellipse-outline'}
                iconColor={task.overdue ? t.c.danger : undefined}
                title={task.title}
                subtitle={`${task.overdue ? tx('Overdue since {0}', friendlyDate(task.dueDate)) : translate('Due today')}${task.createdBy !== me?.user.id ? ` · ${tx('From {0}', task.creatorName)}` : ''}`}
                chevron
                last={i === d.tasksDue.length - 1}
                onPress={() => navigation.navigate('TaskDetail', { id: task.id })}
              />
            ))}
          </Section>
        ) : null}

        {d?.visits?.length ? (
          <Section title="Branch visits today">
            {d.visits.map((x, i) => (
              <Row
                key={x.id}
                icon="clipboard-outline"
                title={x.unitName}
                subtitle={friendlyDate(x.plannedDate)}
                chevron
                last={i === d.visits!.length - 1}
                onPress={() => navigation.navigate('VisitDetail', { id: x.id })}
              />
            ))}
          </Section>
        ) : null}

        {d?.flaggedBranches?.length ? (
          <Section title="Branches below plan">
            {d.flaggedBranches.map((b, i) => (
              <Row
                key={b.id}
                icon="trending-down-outline"
                iconColor={t.c.danger}
                title={b.name}
                subtitle={`${b.flags.join(', ')} · worst ${b.worst}% of plan`}
                chevron
                last={i === d.flaggedBranches!.length - 1}
                onPress={() => navigation.navigate('BranchDetail', { id: b.id, name: b.name })}
              />
            ))}
          </Section>
        ) : null}

        {d?.findingsDue?.length ? (
          <Section title="Audit findings to close">
            {d.findingsDue.map((f, i) => (
              <Row
                key={f.id}
                icon="shield-checkmark-outline"
                iconColor={f.overdue ? t.c.danger : undefined}
                title={f.finding}
                subtitle={`${f.overdue ? 'Overdue · ' : ''}${friendlyDate(f.dueDate)} · ${f.unitName}`}
                chevron
                last={i === d.findingsDue!.length - 1}
                onPress={() => navigation.navigate('FindingDetail', { id: f.id })}
              />
            ))}
          </Section>
        ) : null}

        {d?.followUps?.length ? (
          <Section title="Follow-ups">
            {d.followUps.map((f, i) => (
              <Row
                key={f.kind + f.id}
                icon={f.kind === 'customer' ? 'call-outline' : 'person-outline'}
                title={f.title}
                subtitle={`${friendlyDate(f.date)}${f.kind === 'staff' ? ' · private' : ''}`}
                chevron
                last={i === d.followUps!.length - 1}
                onPress={() =>
                  f.kind === 'customer'
                    ? navigation.navigate('Customers', {})
                    : navigation.navigate('StaffPerson', { employeeUserId: f.employeeUserId, employeeName: f.employeeName })
                }
              />
            ))}
          </Section>
        ) : null}

        {d?.letters?.length ? (
          <Section title="Letters waiting for you">
            {d.letters.map((x, i) => (
              <Row
                key={x.id}
                icon={x.status === 'submitted' ? 'ribbon-outline' : 'return-up-back-outline'}
                iconColor={t.c.accent}
                title={x.subject}
                subtitle={x.status === 'submitted' ? tx('To sign · to {0}', x.recipientName) : 'Returned with changes'}
                chevron
                last={i === d.letters!.length - 1}
                onPress={() => navigation.navigate('LetterDetail', { id: x.id })}
              />
            ))}
          </Section>
        ) : null}

        {d?.directives.length ? (
          <Section title="Head Office: due this week">
            {d.directives.map((x, i) => (
              <Row
                key={x.id}
                icon="flag-outline"
                iconColor={x.overdue ? t.c.danger : undefined}
                title={x.title}
                subtitle={`${x.overdue ? 'Overdue · ' : ''}${friendlyDate(x.dueDate)} · ${x.fromName}`}
                chevron
                last={i === d.directives.length - 1}
                onPress={() => navigation.navigate('DirectiveDetail', { id: x.id })}
              />
            ))}
          </Section>
        ) : null}

        {d?.reports.length ? (
          <Section title="Reports to send">
            {d.reports.map((r, i) => (
              <Row
                key={r.scheduleId + r.dueDate}
                icon="document-text-outline"
                iconColor={r.status === 'late' ? t.c.danger : undefined}
                title={r.name}
                subtitle={`${r.status === 'late' ? 'Late · ' : ''}${friendlyDate(r.dueDate)}`}
                chevron
                last={i === d.reports.length - 1}
                onPress={() => navigation.navigate('Reports')}
              />
            ))}
          </Section>
        ) : null}

        <Section
          title="Latest notifications"
          action={
            c?.unreadNotifications ? (
              <Txt v="small" color={t.c.link}>
                {c.unreadNotifications} unread
              </Txt>
            ) : undefined
          }
        >
          {d?.notifications.length ? (
            d.notifications.map((n, i) => (
              <Row
                key={n.id}
                icon={n.readAt ? 'notifications-outline' : 'notifications'}
                title={n.title}
                subtitle={n.body}
                last={i === d.notifications.length - 1}
                onPress={() => navigation.navigate('Notifications')}
              />
            ))
          ) : (
            <EmptyState icon="notifications-off-outline" title="No notifications" />
          )}
        </Section>
        <View style={{ height: 64 }} />
      </Screen>

      {quickItems.length ? (
        <Pressable
          onPress={() => setQuick(true)}
          accessibilityRole="button"
          accessibilityLabel="Quick add"
          style={({ pressed }) => ({
            position: 'absolute',
            right: 18,
            bottom: 18,
            width: 60,
            height: 60,
            borderRadius: 30,
            backgroundColor: t.c.accent,
            alignItems: 'center',
            justifyContent: 'center',
            opacity: pressed ? 0.85 : 1,
            shadowColor: '#000',
            shadowOpacity: 0.25,
            shadowRadius: 8,
            shadowOffset: { width: 0, height: 4 },
            elevation: 6,
          })}
        >
          <Icon name="add" size={32} color="#1A1100" />
        </Pressable>
      ) : null}
      <Sheet visible={quick} onClose={() => setQuick(false)} title="Add">
        <View style={{ paddingBottom: 12 }}>
          {quickItems.map((it, i) => (
            <Row
              key={it.label}
              icon={it.icon}
              title={it.label}
              chevron
              last={i === quickItems.length - 1}
              onPress={() => {
                setQuick(false);
                it.go();
              }}
            />
          ))}
        </View>
      </Sheet>
    </View>
  );
}
