import React from 'react';
import { View } from 'react-native';
import { MODULE_LABELS, type ModuleKey } from '@blp/shared';
import { useAuth } from '../controllers/AuthContext';
import { useTheme } from '../theme/theme';
import { useAi } from './ai/AiPieces';
import { Avatar, Badge, Card, Row, Screen, Section, Txt, type IconName } from '../components/index';

const MODULE_ICONS: Record<ModuleKey, IconName> = {
  directives: 'flag-outline',
  reports: 'document-text-outline',
  contacts: 'call-outline',
  letters: 'create-outline',
  broadcasts: 'megaphone-outline',
  email: 'mail-outline',
  dashboard: 'stats-chart-outline',
  visits: 'checkbox-outline',
  findings: 'warning-outline',
  tasks: 'checkmark-done-outline',
  watchlist: 'eye-outline',
  today: 'sunny-outline',
  appointments: 'calendar-outline',
  notes: 'reader-outline',
  customers: 'star-outline',
  staff: 'people-outline',
  hub: 'chatbubbles-outline',
  visitors: 'enter-outline',
  people: 'people-circle-outline',
  performance: 'speedometer-outline',
  projects: 'briefcase-outline',
  approvals: 'checkmark-done-outline',
  budget: 'wallet-outline',
  assets: 'cube-outline',
  documents: 'library-outline',
  complaints: 'chatbubbles-outline',
  knowledge: 'bulb-outline',
  guide: 'book-outline',
};

/** Built modules: the screen to open and the permission needed. */
const OPEN: Partial<Record<ModuleKey, { screen: string; perm: string }>> = {
  tasks: { screen: 'Tasks', perm: 'tasks.use' },
  appointments: { screen: 'Calendar', perm: 'calendar.use' },
  notes: { screen: 'Notes', perm: 'notes.use' },
  directives: { screen: 'Directives', perm: 'directives.use' },
  reports: { screen: 'Reports', perm: 'reports.use' },
  contacts: { screen: 'Contacts', perm: 'notes.use' },
  letters: { screen: 'Letters', perm: 'letters.draft' },
  dashboard: { screen: 'Dashboard', perm: 'dashboard.view' },
  watchlist: { screen: 'Watchlist', perm: 'watchlist.use' },
  visits: { screen: 'Visits', perm: 'dashboard.view' },
  findings: { screen: 'Findings', perm: 'findings.use' },
  customers: { screen: 'Customers', perm: 'customers.use' },
  staff: { screen: 'Staff', perm: 'staff.use' },
  broadcasts: { screen: 'Broadcasts', perm: 'broadcasts.send' },
  hub: { screen: 'Messages', perm: 'hub.use' },
  email: { screen: 'Mail', perm: 'email.use' },
  visitors: { screen: 'Visitors', perm: 'visitors.queue' },
  // Everyone: their own leave and attendance (managers also see their team).
  people: { screen: 'PeopleHome', perm: '' },
  performance: { screen: 'PerformanceHome', perm: '' },
  projects: { screen: 'Projects', perm: 'tasks.use' },
  approvals: { screen: 'Approvals', perm: '' },
  budget: { screen: 'Budget', perm: '' },
  assets: { screen: 'Assets', perm: '' },
  documents: { screen: 'Documents', perm: '' },
  complaints: { screen: 'Complaints', perm: '' },
  knowledge: { screen: 'Knowledge', perm: '' },
  guide: { screen: 'Guide', perm: '' },
};

/** The menu in five groups. A person only sees the items of their position and of the modules their organisation uses. */
type Group = 'Work' | 'People' | 'Performance' | 'Administration' | 'Insights';
const GROUP_OF: Record<ModuleKey, Group | null> = {
  today: null,
  tasks: 'Work',
  appointments: 'Work',
  visitors: 'Work',
  projects: 'Work',
  notes: 'Work',
  contacts: 'Work',
  hub: 'Work',
  email: 'Work',
  broadcasts: 'Work',
  people: 'People',
  staff: 'People',
  customers: 'People',
  performance: 'Performance',
  dashboard: 'Performance',
  visits: 'Performance',
  findings: 'Performance',
  watchlist: 'Performance',
  approvals: 'Administration',
  budget: 'Administration',
  assets: 'Administration',
  documents: 'Administration',
  complaints: 'Administration',
  knowledge: 'Administration',
  guide: 'Insights',
  letters: 'Administration',
  directives: 'Administration',
  reports: 'Administration',
};
const GROUPS: { key: Group; hint: string }[] = [
  { key: 'Work', hint: 'Tasks, appointments, visitors, meetings and messages' },
  { key: 'People', hint: 'Employees, leave, attendance, staff records and key customers' },
  { key: 'Performance', hint: 'Branch results, visits and findings' },
  { key: 'Administration', hint: 'Approvals, budget, assets, documents and letters' },
  { key: 'Insights', hint: 'User guide, Ask AI, translate, reports' },
];

export function MoreScreen({ navigation }: any) {
  const t = useTheme();
  const { me } = useAuth();
  const ai = useAi();
  if (!me) return null;
  const modules = me.modules.filter((m) => m !== 'today' && (!OPEN[m] || !OPEN[m]!.perm || me.permissions.includes(OPEN[m]!.perm as any)));
  const insights: { key: string; icon: IconName; title: string; go: () => void }[] = [
    ...(ai.data?.enabled && ai.data.features?.ask
      ? [{ key: 'ask', icon: 'sparkles-outline' as IconName, title: 'Ask AI about my work', go: () => navigation.navigate('Ask') }]
      : []),
    ...(ai.data?.enabled && ai.data.features?.translate
      ? [{ key: 'tr', icon: 'language-outline' as IconName, title: 'Translate', go: () => navigation.navigate('Translate') }]
      : []),
    ...(me.modules.includes('guide')
      ? [{ key: 'guide', icon: 'book-outline' as IconName, title: me.moduleTexts?.guide?.label ?? MODULE_LABELS.guide, go: () => navigation.navigate('Guide') }]
      : []),
    ...(me.modules.includes('visitors') && (me.permissions.includes('visitors.queue') || me.permissions.includes('dashboard.view'))
      ? [{ key: 'vr', icon: 'bar-chart-outline' as IconName, title: 'People served (visitors report)', go: () => navigation.navigate('VisitorReport') }]
      : []),
  ];
  return (
    <Screen>
      <Card onPress={() => navigation.navigate('Settings')} style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
        <Avatar name={me.user.fullName} size={52} />
        <View style={{ flex: 1, gap: 2 }}>
          <Txt v="h3">{me.user.fullName}</Txt>
          <Txt v="muted">
            {me.user.roleLabel}
            {me.unit ? ` · ${me.unit.name}` : ''}
          </Txt>
          {me.bank ? <Txt v="small">{me.bank.name}</Txt> : null}
        </View>
      </Card>

      {GROUPS.map((g) => {
        const order = Object.keys(GROUP_OF) as ModuleKey[];
        const items = modules.filter((m) => GROUP_OF[m] === g.key).sort((a, b) => order.indexOf(a) - order.indexOf(b));
        if (g.key === 'Insights' ? !insights.length : !items.length) return null;
        return (
          <Section key={g.key} title={g.key}>
            {g.key === 'Insights'
              ? insights.map((x, i) => <Row key={x.key} icon={x.icon} title={x.title} chevron last={i === insights.length - 1} onPress={x.go} />)
              : items.map((m, i) => (
                  <Row
                    key={m}
                    icon={MODULE_ICONS[m]}
                    title={me.moduleTexts?.[m]?.label ?? MODULE_LABELS[m]}
                    subtitle={me.moduleTexts?.[m]?.description ?? undefined}
                    last={i === items.length - 1}
                    chevron={!!OPEN[m]}
                    onPress={OPEN[m] ? () => navigation.navigate(OPEN[m]!.screen) : undefined}
                  />
                ))}
          </Section>
        );
      })}

      <Section>
        <Row icon="notifications-outline" title="Notifications" chevron onPress={() => navigation.navigate('Notifications')} />
        {ai.data?.enabled ? <Row icon="options-outline" title="What the AI may read about me" chevron onPress={() => navigation.navigate('MyAiData')} /> : null}
        <Row icon="settings-outline" title="Settings" chevron last onPress={() => navigation.navigate('Settings')} />
      </Section>
      <Txt v="small" center color={t.c.muted}>
        Modules your bank has switched off are not shown.
      </Txt>
    </Screen>
  );
}
