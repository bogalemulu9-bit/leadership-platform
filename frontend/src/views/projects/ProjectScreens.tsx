import { PROJECT_HEALTH_LABELS, PROJECT_STATUS_LABELS, PROJECT_STATUSES, type ProjectHealth, type ProjectStatus } from '@blp/shared';
import React, { useState } from 'react';
import { RefreshControl, View } from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../models/api';
import { translate, tx } from '../../i18n/index';
import { useTheme } from '../../theme/theme';
import { dateText, dateTimeText } from '../../utils/dates';
import { DateField } from '../../components/DateTime';
import { PeoplePicker } from '../../components/PeoplePicker';
import {
  Badge,
  Banner,
  Button,
  Card,
  Chips,
  EmptyState,
  Field,
  MoreDetails,
  Row,
  Screen,
  Section,
  Sheet,
  Txt,
  formErrors,
  useFormState,
  useToast,
} from '../../components/index';

interface Summary {
  id: string;
  name: string;
  goal: string | null;
  status: ProjectStatus;
  ownerName: string;
  office: string | null;
  startDate: string | null;
  endDate: string | null;
  budget: number | null;
  spent: number;
  milestones: { done: number; total: number };
  progress: number;
  health: ProjectHealth;
}
interface Detail extends Summary {
  members: { id: string; name: string; title: string; role: 'member' | 'viewer' }[];
  owner: { id: string; name: string; title: string };
  milestoneList: { id: string; title: string; dueDate: string | null; done: boolean; late: boolean }[];
  updates: { id: string; body: string; progress: number | null; spentAdd: number | null; by: string | null; at: string }[];
  tasks: { id: string; title: string; dueDate: string | null; status: string; assignee: string | null }[];
  can: { see: boolean; manage: boolean; work: boolean };
}

const TONE: Record<ProjectHealth, 'good' | 'accent' | 'bad' | 'neutral'> = { on_track: 'good', at_risk: 'accent', late: 'bad', closed: 'neutral' };
const birr = (n: number) => `${Intl.NumberFormat('en', { notation: n >= 1e6 ? 'compact' : 'standard', maximumFractionDigits: 1 }).format(n)} ETB`;
const refresh = (qc: ReturnType<typeof useQueryClient>) => ['projects', 'tasks', 'notifications'].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));

function Progress({ pct, health }: { pct: number; health: ProjectHealth }) {
  const t = useTheme();
  const color = health === 'late' ? t.c.danger : health === 'at_risk' ? t.c.accent : t.c.success;
  return (
    <View style={{ height: 6, borderRadius: 3, backgroundColor: t.c.border, overflow: 'hidden' }}>
      <View style={{ width: `${Math.max(0, Math.min(100, pct))}%`, height: 6, backgroundColor: color }} />
    </View>
  );
}

export function ProjectsScreen({ navigation }: any) {
  const [filter, setFilter] = useState<'open' | 'mine' | 'all'>('open');
  const qs = filter === 'mine' ? '?scope=mine' : filter === 'open' ? '?status=open' : '';
  const q = useQuery({ queryKey: ['projects', filter], queryFn: () => api<{ items: Summary[] }>(`/projects${qs}`).then((r) => r.items) });
  const items = q.data ?? [];
  return (
    <Screen
      refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} />}
      footer={<Button title="New project" icon="add" onPress={() => navigation.navigate('ProjectForm')} />}
    >
      <Chips
        options={[
          { value: 'open', label: translate('Open') },
          { value: 'mine', label: translate('Mine') },
          { value: 'all', label: translate('All') },
        ]}
        value={filter}
        onChange={setFilter}
      />
      {items.map((p) => (
        <Card key={p.id} onPress={() => navigation.navigate('ProjectDetail', { id: p.id })} style={{ gap: 6 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
            <Txt v="h3" style={{ flex: 1 }}>
              {p.name}
            </Txt>
            <Badge
              text={translate(p.status === 'active' ? PROJECT_HEALTH_LABELS[p.health] : PROJECT_STATUS_LABELS[p.status])}
              tone={p.status === 'active' ? TONE[p.health] : 'neutral'}
            />
          </View>
          <Progress pct={p.progress} health={p.health} />
          <Txt v="small">
            {[
              tx('{0}% done', String(p.progress)),
              p.milestones.total ? tx('{0} of {1} milestones', String(p.milestones.done), String(p.milestones.total)) : null,
              p.endDate ? tx('ends {0}', dateText(p.endDate, { month: 'short' })) : null,
              p.ownerName,
            ]
              .filter(Boolean)
              .join(' · ')}
          </Txt>
        </Card>
      ))}
      {!items.length && !q.isLoading ? (
        <EmptyState
          icon="briefcase-outline"
          title="No projects here"
          body="Start a project, add the team and its milestones, and follow progress and budget."
        />
      ) : null}
    </Screen>
  );
}

/** A new project: the name is required; dates, budget, team and milestones are optional. */
export function ProjectForm({ navigation }: any) {
  const qc = useQueryClient();
  const toast = useToast();
  const [name, setName] = useState('');
  const [endDate, setEndDate] = useState<string | null>(null);
  const [goal, setGoal] = useState('');
  const [startDate, setStartDate] = useState<string | null>(null);
  const [budget, setBudget] = useState('');
  const [team, setTeam] = useState<Record<string, boolean>>({});
  const [milestones, setMilestones] = useState<{ title: string; dueDate: string | null }[]>([]);
  const [busy, setBusy] = useState(false);
  const { err, setErr, bind } = useFormState();
  const submit = async () => {
    if (name.trim().length < 3) return setErr({ banner: '', fields: { name: 'Give the project a name' } });
    setBusy(true);
    try {
      const r = await api<{ data: { id: string } }>('/projects', {
        body: {
          name: name.trim(),
          goal: goal.trim() || null,
          startDate,
          endDate,
          budget: budget.trim() ? Number(budget.replace(/[^\d.]/g, '')) : null,
          memberIds: Object.keys(team),
          milestones: milestones.filter((m) => m.title.trim().length >= 2).map((m) => ({ title: m.title.trim(), dueDate: m.dueDate })),
        },
      });
      refresh(qc);
      toast('Project created');
      navigation.replace('ProjectDetail', { id: r.data.id });
    } catch (e) {
      setErr(formErrors(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Screen footer={<Button title="Create project" onPress={submit} loading={busy} />}>
      <Banner text={err?.banner} />
      <Field
        label="Project name"
        value={name}
        onChangeText={bind('name', setName)}
        error={err?.fields.name}
        placeholder="For example: Digital banking campaign"
      />
      <DateField label="End date" value={endDate} onChange={setEndDate} optional error={err?.fields.endDate} />
      <MoreDetails label="Goal, start, budget, team and milestones">
        <Field label="Goal" value={goal} onChangeText={setGoal} optional multiline placeholder="What success looks like" />
        <DateField label="Start date" value={startDate} onChange={setStartDate} optional />
        <Field label="Budget (ETB)" value={budget} onChangeText={setBudget} optional keyboardType="decimal-pad" />
        <Txt v="label">Team</Txt>
        <PeoplePicker value={team} onChange={setTeam} />
        <Txt v="label">Milestones</Txt>
        {milestones.map((m, i) => (
          <View key={i} style={{ gap: 6 }}>
            <Field
              label={tx('Milestone {0}', String(i + 1))}
              value={m.title}
              onChangeText={(v) => setMilestones(milestones.map((x, j) => (j === i ? { ...x, title: v } : x)))}
            />
            <DateField label="Due" value={m.dueDate} onChange={(v) => setMilestones(milestones.map((x, j) => (j === i ? { ...x, dueDate: v } : x)))} optional />
          </View>
        ))}
        <Button title="Add a milestone" small variant="ghost" onPress={() => setMilestones([...milestones, { title: '', dueDate: null }])} />
      </MoreDetails>
    </Screen>
  );
}

export function ProjectDetail({ route }: any) {
  const id: string = route.params.id;
  const t = useTheme();
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({ queryKey: ['projects', 'one', id], queryFn: () => api<{ data: Detail }>(`/projects/${id}`).then((r) => r.data) });
  const [sheet, setSheet] = useState<'update' | 'milestone' | 'task' | 'team' | 'edit' | null>(null);
  const [text, setText] = useState('');
  const [num1, setNum1] = useState('');
  const [num2, setNum2] = useState('');
  const [date, setDate] = useState<string | null>(null);
  const [people, setPeople] = useState<Record<string, boolean>>({});
  const [status, setStatus] = useState<ProjectStatus>('active');
  const [error, setError] = useState<string | null>(null);
  const d = q.data;
  const run = async (fn: () => Promise<any>, msg: string) => {
    setError(null);
    try {
      await fn();
      refresh(qc);
      toast(msg);
      setSheet(null);
      setText('');
      setNum1('');
      setNum2('');
      setDate(null);
    } catch (e: any) {
      setError(e.message);
    }
  };
  if (!d) return <Screen>{q.error ? <Banner text={(q.error as any).message} /> : null}</Screen>;
  const open = (s: typeof sheet) => {
    setError(null);
    if (s === 'team') setPeople(Object.fromEntries(d.members.map((m) => [m.id, false])));
    if (s === 'edit') {
      setStatus(d.status);
      setDate(d.endDate);
      setNum1(d.budget === null ? '' : String(d.budget));
    }
    setSheet(s);
  };
  return (
    <Screen refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} />}>
      <Card style={{ gap: 8 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
          <Txt v="title" style={{ flex: 1 }}>
            {d.name}
          </Txt>
          <Badge
            text={translate(d.status === 'active' ? PROJECT_HEALTH_LABELS[d.health] : PROJECT_STATUS_LABELS[d.status])}
            tone={d.status === 'active' ? TONE[d.health] : 'neutral'}
          />
        </View>
        {d.goal ? <Txt v="muted">{d.goal}</Txt> : null}
        <Progress pct={d.progress} health={d.health} />
        <Txt v="small">
          {[
            tx('{0}% done', String(d.progress)),
            d.startDate || d.endDate
              ? `${d.startDate ? dateText(d.startDate, { month: 'short' }) : '…'} – ${d.endDate ? dateText(d.endDate, { month: 'short' }) : '…'}`
              : null,
            tx('Owner: {0}', d.owner.name),
          ]
            .filter(Boolean)
            .join(' · ')}
        </Txt>
        {d.budget !== null ? (
          <Txt v="small">
            {tx('Budget {0} · spent {1} ({2}%)', birr(d.budget), birr(d.spent), String(d.budget ? Math.round((d.spent / d.budget) * 100) : 0))}
          </Txt>
        ) : null}
      </Card>
      <Banner text={error} />

      <Section title={tx('Milestones ({0} of {1})', String(d.milestones.done), String(d.milestones.total))}>
        {d.milestoneList.map((m, i) => (
          <Row
            key={m.id}
            icon={m.done ? 'checkmark-circle' : 'ellipse-outline'}
            iconColor={m.done ? t.c.success : m.late ? t.c.danger : t.c.muted}
            title={m.title}
            subtitle={m.dueDate ? `${dateText(m.dueDate, { month: 'short' })}${m.late ? ` · ${translate('late')}` : ''}` : undefined}
            last={i === d.milestoneList.length - 1 && !d.can.manage}
            onPress={
              d.can.work
                ? () =>
                    run(
                      () => api(`/projects/${id}/milestones/${m.id}`, { method: 'PATCH', body: { done: !m.done } }),
                      m.done ? 'Opened again' : 'Milestone done',
                    )
                : undefined
            }
          />
        ))}
        {d.can.manage ? <Row icon="add" title="Add a milestone" last onPress={() => open('milestone')} /> : null}
      </Section>

      <Section title="Tasks">
        {d.tasks.map((k, i) => (
          <Row
            key={k.id}
            icon={k.status === 'done' ? 'checkmark-circle' : 'square-outline'}
            title={k.title}
            subtitle={[k.assignee, k.dueDate ? dateText(k.dueDate, { month: 'short' }) : null].filter(Boolean).join(' · ')}
            last={i === d.tasks.length - 1 && !d.can.work}
          />
        ))}
        {d.can.work ? <Row icon="add" title="Add a task" last onPress={() => open('task')} /> : null}
      </Section>

      <Section title="Updates">
        {d.updates.map((u, i) => (
          <View key={u.id} style={{ padding: 14, gap: 4, borderBottomWidth: i === d.updates.length - 1 ? 0 : 1, borderColor: t.c.border }}>
            <Txt>{u.body}</Txt>
            <Txt v="small">
              {[
                u.by,
                dateTimeText(u.at),
                u.progress !== null ? tx('{0}% done', String(u.progress)) : null,
                u.spentAdd ? tx('spent {0}', birr(u.spentAdd)) : null,
              ]
                .filter(Boolean)
                .join(' · ')}
            </Txt>
          </View>
        ))}
        {!d.updates.length ? <Row title="No updates yet" last={!d.can.work} /> : null}
        {d.can.work ? <Row icon="create-outline" title="Post an update" last onPress={() => open('update')} /> : null}
      </Section>

      <Section title={tx('Team ({0})', String(d.members.length + 1))}>
        <Row icon="person-circle-outline" title={d.owner.name} subtitle={`${d.owner.title} · ${translate('Owner')}`} />
        {d.members.map((m, i) => (
          <Row key={m.id} icon="person-outline" title={m.name} subtitle={m.title} last={i === d.members.length - 1 && !d.can.manage} />
        ))}
        {d.can.manage ? <Row icon="people-outline" title="Change the team" last onPress={() => open('team')} /> : null}
      </Section>
      {d.can.manage ? <Button title="Change status, end date or budget" variant="secondary" onPress={() => open('edit')} /> : null}

      <Sheet
        visible={!!sheet}
        onClose={() => setSheet(null)}
        title={translate(
          { update: 'Post an update', milestone: 'Add a milestone', task: 'Add a task', team: 'Change the team', edit: 'Change the project' }[
            sheet ?? 'update'
          ],
        )}
      >
        <View style={{ padding: 16, gap: 10 }}>
          <Banner text={error} />
          {sheet === 'update' ? (
            <>
              <Field label="What happened" value={text} onChangeText={setText} multiline />
              {!d.milestones.total ? <Field label="Progress (%)" value={num1} onChangeText={setNum1} optional keyboardType="number-pad" /> : null}
              {d.budget !== null ? (
                <Field label="Money spent since the last update (ETB)" value={num2} onChangeText={setNum2} optional keyboardType="decimal-pad" />
              ) : null}
              <Button
                title="Post"
                disabled={text.trim().length < 2}
                onPress={() =>
                  run(
                    () =>
                      api(`/projects/${id}/updates`, {
                        body: {
                          body: text.trim(),
                          progress: num1.trim() ? Math.min(100, Number(num1)) : null,
                          spentAdd: num2.trim() ? Number(num2.replace(/[^\d.]/g, '')) : null,
                        },
                      }),
                    'Update posted',
                  )
                }
              />
            </>
          ) : null}
          {sheet === 'milestone' ? (
            <>
              <Field label="Milestone" value={text} onChangeText={setText} />
              <DateField label="Due" value={date} onChange={setDate} optional />
              <Button
                title="Add"
                disabled={text.trim().length < 2}
                onPress={() => run(() => api(`/projects/${id}/milestones`, { body: { title: text.trim(), dueDate: date } }), 'Added')}
              />
            </>
          ) : null}
          {sheet === 'task' ? (
            <>
              <Field label="Task" value={text} onChangeText={setText} />
              <DateField label="Due" value={date} onChange={setDate} />
              <PeoplePicker
                value={people}
                onChange={(v) =>
                  setPeople(
                    Object.fromEntries(
                      Object.keys(v)
                        .slice(-1)
                        .map((k) => [k, false]),
                    ),
                  )
                }
              />
              <Txt v="small">Choose one person, or nobody for yourself.</Txt>
              <Button
                title="Add task"
                disabled={text.trim().length < 2 || !date}
                onPress={() =>
                  run(
                    () => api(`/projects/${id}/tasks`, { body: { title: text.trim(), dueDate: date, assigneeId: Object.keys(people)[0] ?? null } }),
                    'Task added',
                  )
                }
              />
            </>
          ) : null}
          {sheet === 'team' ? (
            <>
              <PeoplePicker value={people} onChange={setPeople} />
              <Button
                title="Save the team"
                onPress={() =>
                  run(
                    () => api(`/projects/${id}/members`, { method: 'PUT', body: { members: Object.keys(people).map((u) => ({ userId: u, role: 'member' })) } }),
                    'Team saved',
                  )
                }
              />
            </>
          ) : null}
          {sheet === 'edit' ? (
            <>
              <Chips options={PROJECT_STATUSES.map((s) => ({ value: s, label: translate(PROJECT_STATUS_LABELS[s]) }))} value={status} onChange={setStatus} />
              <DateField label="End date" value={date} onChange={setDate} optional />
              <Field label="Budget (ETB)" value={num1} onChangeText={setNum1} optional keyboardType="decimal-pad" />
              <Button
                title="Save"
                onPress={() =>
                  run(
                    () =>
                      api(`/projects/${id}`, {
                        method: 'PATCH',
                        body: { status, endDate: date, budget: num1.trim() ? Number(num1.replace(/[^\d.]/g, '')) : null },
                      }),
                    'Saved',
                  )
                }
              />
            </>
          ) : null}
        </View>
      </Sheet>
    </Screen>
  );
}
