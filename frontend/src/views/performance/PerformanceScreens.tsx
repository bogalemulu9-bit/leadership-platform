import { PMS_EVAL_STATUS_LABELS, type PmsEvalStatus } from '@blp/shared';
import React, { useState } from 'react';
import { RefreshControl, View } from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../models/api';
import { useAuth } from '../../controllers/AuthContext';
import { translate, tx } from '../../i18n/index';
import { openFetchedUrl } from '../../services/open';
import { useTheme } from '../../theme/theme';
import { Badge, Banner, Button, Card, Chips, EmptyState, Field, Row, Screen, Section, Sheet, Txt, useToast } from '../../components/index';

interface Line {
  kpiId: string;
  label: string;
  unit: string;
  source: string;
  aggregate: string;
  higherIsBetter: boolean;
  weight: number;
  target: number | null;
  targetSet: boolean;
  actual: number | null;
  achievement: number | null;
  months: { month: string; value: number | null; status: string | null; note: string | null }[];
  pending: number;
}
interface Card_ {
  person: { id: string; name: string; title: string; office: string | null; managerName: string | null };
  period: { key: string; label: string; months: string[] };
  periods: { key: string; label: string }[];
  settings: { resultsWeight: number; behaviours: string[]; bands: { min: number; label: string }[]; entry: string; secondReview: boolean };
  lines: Line[];
  kpiScore: number | null;
  evaluation: {
    status: PmsEvalStatus;
    selfComment: string | null;
    behaviours: Record<string, number> | null;
    managerComment: string | null;
    kpiScore: number | null;
    behaviourScore: number | null;
    total: number | null;
    band: string | null;
    employeeComment: string | null;
    reviewerComment: string | null;
  } | null;
  can: { setTargets: boolean; enterOwn: boolean; confirm: boolean; selfReview: boolean; rate: boolean; acknowledge: boolean; review: boolean };
}

const fmt = (v: number | null, unit: string) =>
  v === null
    ? '—'
    : unit === 'ETB'
      ? `${Intl.NumberFormat('en', { notation: v >= 1e6 ? 'compact' : 'standard', maximumFractionDigits: 1 }).format(v)} ETB`
      : unit === '%'
        ? `${v}%`
        : String(v);
const monthLabel = (m: string) => new Intl.DateTimeFormat('en-GB', { month: 'short', year: '2-digit', timeZone: 'UTC' }).format(new Date(`${m}-15T12:00:00Z`));
const refresh = (qc: ReturnType<typeof useQueryClient>) => ['performance', 'notifications'].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));

function Bar({ pct }: { pct: number | null }) {
  const t = useTheme();
  const w = Math.max(0, Math.min(100, ((pct ?? 0) / 120) * 100));
  const color = pct === null ? t.c.border : pct >= 100 ? t.c.success : pct >= 80 ? t.c.accent : t.c.danger;
  return (
    <View style={{ height: 6, borderRadius: 3, backgroundColor: t.c.border, overflow: 'hidden' }}>
      <View style={{ width: `${w}%`, height: 6, backgroundColor: color }} />
    </View>
  );
}

/** My performance: my scorecard, and for managers the team. */
export function PerformanceHome({ navigation }: any) {
  const { me } = useAuth();
  const team = useQuery({
    queryKey: ['performance', 'team'],
    queryFn: () => api<{ data: { period: { label: string }; rows: any[]; withoutKpis: number } }>('/performance/team').then((r) => r.data),
  });
  const admin = me?.user.role === 'bank_admin';
  return (
    <Screen refreshControl={<RefreshControl refreshing={team.isRefetching} onRefresh={() => void team.refetch()} />}>
      {!admin ? <Scorecard userId={me!.user.id} navigation={navigation} embedded /> : null}
      {team.data?.rows.length ? (
        <Section title={tx('Team ranking · {0}', team.data.period.label)}>
          {team.data.rows.map((r, i) => (
            <Row
              key={r.userId}
              title={`${i + 1}. ${r.name}`}
              subtitle={[
                r.title,
                r.pending ? tx('{0} results to confirm', String(r.pending)) : null,
                r.targetsMissing ? tx('{0} without target', String(r.targetsMissing)) : null,
              ]
                .filter(Boolean)
                .join(' · ')}
              right={
                <Badge
                  text={r.total !== null ? `${r.total}% · ${r.band}` : r.kpiScore !== null ? `${r.kpiScore}%` : translate('No score')}
                  tone={r.total !== null ? 'good' : 'neutral'}
                />
              }
              chevron
              last={i === team.data!.rows.length - 1}
              onPress={() => navigation.navigate('Scorecard', { userId: r.userId })}
            />
          ))}
        </Section>
      ) : null}
      {team.data?.rows.length ? (
        <Button
          title="Download Excel"
          icon="download-outline"
          variant="ghost"
          onPress={() => openFetchedUrl(async () => (await api<{ data: { url: string } }>('/performance/team-link', { body: {} })).data.url)}
        />
      ) : null}
      {admin ? (
        <Section>
          <Row icon="options-outline" title="KPIs and evaluation settings" chevron last onPress={() => navigation.navigate('PerformanceSetup')} />
        </Section>
      ) : null}
    </Screen>
  );
}

/** One person's scorecard for a period, with what the viewer may do (enter, confirm, set targets, review, rate). */
export function Scorecard({ userId, navigation, embedded }: { userId: string; navigation: any; embedded?: boolean }) {
  const t = useTheme();
  const qc = useQueryClient();
  const toast = useToast();
  const [period, setPeriod] = useState<string | undefined>(undefined);
  const q = useQuery({
    queryKey: ['performance', 'card', userId, period ?? 'now'],
    queryFn: () => api<{ data: Card_ }>(`/performance/scorecard/${userId}${period ? `?period=${period}` : ''}`).then((r) => r.data),
  });
  const [entry, setEntry] = useState<Line | null>(null);
  const [value, setValue] = useState('');
  const [month, setMonth] = useState('');
  const [targets, setTargets] = useState<Record<string, string> | null>(null);
  const [rating, setRating] = useState<Record<string, number> | null>(null);
  const [comment, setComment] = useState('');
  const [mode, setMode] = useState<'self' | 'rate' | 'ack' | 'review' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const d = q.data;
  const act = async (fn: () => Promise<any>, msg: string) => {
    setError(null);
    try {
      await fn();
      refresh(qc);
      toast(msg);
      setEntry(null);
      setTargets(null);
      setMode(null);
      setRating(null);
      setComment('');
    } catch (e: any) {
      setError(e.message);
    }
  };
  if (!d) return embedded ? null : <Screen>{q.error ? <Banner text={(q.error as any).message} /> : null}</Screen>;
  const ev = d.evaluation;
  const pending = d.lines.flatMap((l) => l.months.filter((m) => m.status === 'submitted').map((m) => ({ kpiId: l.kpiId, month: m.month })));
  const body = (
    <>
      <Banner text={error} />
      {!embedded ? (
        <View style={{ gap: 2 }}>
          <Txt v="title">{d.person.name}</Txt>
          <Txt v="muted">{[d.person.title, d.person.office].filter(Boolean).join(' · ')}</Txt>
        </View>
      ) : null}
      <Chips options={d.periods.map((p) => ({ value: p.key, label: p.label }))} value={d.period.key} onChange={setPeriod} />
      {!d.lines.length ? (
        <EmptyState icon="speedometer-outline" title="No KPIs for this position yet" body="Your organisation sets the KPIs of each position." />
      ) : (
        <>
          <Card style={{ gap: 6 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <Txt v="h3">{embedded ? 'My performance' : 'Performance'}</Txt>
              {ev?.total !== null && ev?.total !== undefined ? (
                <Badge text={`${ev.total}% · ${ev.band}`} tone="good" />
              ) : (
                <Badge text={translate(PMS_EVAL_STATUS_LABELS[ev?.status ?? 'open'])} />
              )}
            </View>
            <Txt v="title">{d.kpiScore === null ? '—' : `${d.kpiScore}%`}</Txt>
            <Txt v="small" color={t.c.muted}>
              {tx('KPI score so far ({0}% of the total; behaviour {1}%)', String(d.settings.resultsWeight), String(100 - d.settings.resultsWeight))}
            </Txt>
          </Card>
          <Section title="KPIs">
            {d.lines.map((l, i) => (
              <View key={l.kpiId} style={{ padding: 14, gap: 6, borderBottomWidth: i === d.lines.length - 1 ? 0 : 1, borderColor: t.c.border }}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
                  <Txt v="h3" style={{ flex: 1 }}>
                    {l.label}
                  </Txt>
                  <Txt v="small">{tx('weight {0}%', String(l.weight))}</Txt>
                </View>
                <Bar pct={l.achievement} />
                <Txt v="small">
                  {[
                    tx('actual {0}', fmt(l.actual, l.unit)),
                    tx('target {0}', fmt(l.target, l.unit)),
                    l.achievement !== null ? tx('{0}% achieved', String(l.achievement)) : null,
                    l.pending ? tx('{0} waiting for confirmation', String(l.pending)) : null,
                    l.source !== 'manual' ? translate(l.source === 'branch_data' ? 'from the branch data' : 'counted by the app') : null,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </Txt>
                {l.source === 'manual' && (d.can.enterOwn || d.can.confirm) ? (
                  <Button
                    title="Enter a month’s result"
                    small
                    variant="ghost"
                    onPress={() => {
                      setEntry(l);
                      const last = d.period.months.filter((m) => m <= new Date().toISOString().slice(0, 7)).pop() ?? d.period.months[0]!;
                      setMonth(last);
                      setValue(String(l.months.find((m) => m.month === last)?.value ?? ''));
                    }}
                  />
                ) : null}
              </View>
            ))}
          </Section>
        </>
      )}

      {d.can.confirm && pending.length ? (
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <View style={{ flex: 1 }}>
            <Button
              title={tx('Confirm {0} results', String(pending.length))}
              icon="checkmark"
              onPress={() => act(() => api('/performance/results/confirm', { body: { userId, items: pending, accept: true } }), 'Confirmed')}
            />
          </View>
          <View style={{ flex: 1 }}>
            <Button
              title="Return"
              variant="secondary"
              onPress={() => act(() => api('/performance/results/confirm', { body: { userId, items: pending, accept: false } }), 'Returned')}
            />
          </View>
        </View>
      ) : null}
      {d.can.setTargets && d.lines.length ? (
        <Button
          title="Set targets"
          icon="flag-outline"
          variant="secondary"
          onPress={() => setTargets(Object.fromEntries(d.lines.map((l) => [l.kpiId, l.targetSet && l.target !== null ? String(l.target) : ''])))}
        />
      ) : null}

      {ev && (ev.status === 'rated' || ev.status === 'acknowledged' || ev.status === 'reviewed') ? (
        <Section title="Evaluation">
          <View style={{ padding: 14, gap: 6 }}>
            <Txt v="h3">{`${ev.total}% · ${ev.band}`}</Txt>
            <Txt v="small">{tx('KPIs {0}% · behaviour {1}', String(ev.kpiScore ?? '—'), ev.behaviourScore === null ? '—' : `${ev.behaviourScore}%`)}</Txt>
            {ev.behaviours ? (
              <Txt v="small">
                {Object.entries(ev.behaviours)
                  .map(([k, v]) => `${translate(k)} ${v}/5`)
                  .join(' · ')}
              </Txt>
            ) : null}
            {ev.managerComment ? <Txt>{tx('Manager: {0}', ev.managerComment)}</Txt> : null}
            {ev.selfComment ? <Txt v="small">{tx('Self-review: {0}', ev.selfComment)}</Txt> : null}
            {ev.employeeComment ? <Txt v="small">{tx('Employee: {0}', ev.employeeComment)}</Txt> : null}
            {ev.reviewerComment ? <Txt v="small">{tx('Reviewer: {0}', ev.reviewerComment)}</Txt> : null}
          </View>
        </Section>
      ) : null}
      {d.can.selfReview && d.lines.length ? (
        <Button title={ev?.status === 'self_done' ? 'Change my self-review' : 'Write my self-review'} variant="secondary" onPress={() => setMode('self')} />
      ) : null}
      {d.can.rate && d.lines.length ? (
        <Button
          title={ev?.status === 'rated' ? 'Change the rating' : 'Rate this period'}
          icon="star-outline"
          onPress={() => {
            setRating(ev?.behaviours ?? {});
            setMode('rate');
          }}
        />
      ) : null}
      {d.can.acknowledge ? <Button title="I have seen my evaluation" icon="checkmark-done-outline" onPress={() => setMode('ack')} /> : null}
      {d.can.review ? <Button title="Review (second level)" variant="secondary" onPress={() => setMode('review')} /> : null}

      <Sheet visible={!!entry} onClose={() => setEntry(null)} title={entry?.label ?? ''}>
        {entry ? (
          <View style={{ padding: 16, gap: 10 }}>
            <Chips
              options={d.period.months.filter((m) => m <= new Date().toISOString().slice(0, 7)).map((m) => ({ value: m, label: monthLabel(m) }))}
              value={month}
              onChange={(m) => {
                setMonth(m);
                setValue(String(entry.months.find((x) => x.month === m)?.value ?? ''));
              }}
            />
            <Field label={tx('Result ({0})', entry.unit)} value={value} onChangeText={setValue} keyboardType="decimal-pad" />
            <Txt v="small">{d.can.confirm ? translate('Entered by the manager: confirmed at once.') : translate('Your manager is told and confirms it.')}</Txt>
            <Button
              title="Save"
              disabled={value.trim() === '' || isNaN(Number(value))}
              onPress={() =>
                act(() => api('/performance/results', { method: 'PUT', body: { userId, kpiId: entry.kpiId, month, value: Number(value) } }), 'Saved')
              }
            />
          </View>
        ) : null}
      </Sheet>

      <Sheet visible={!!targets} onClose={() => setTargets(null)} title={tx('Targets · {0}', d.period.label)}>
        {targets ? (
          <View style={{ padding: 16, gap: 10 }}>
            {d.lines.map((l) => (
              <Field
                key={l.kpiId}
                label={`${l.label} (${l.unit})`}
                value={targets[l.kpiId] ?? ''}
                onChangeText={(v) => setTargets({ ...targets, [l.kpiId]: v })}
                keyboardType="decimal-pad"
                optional
                hint={
                  l.source === 'branch_data' && !l.targetSet && l.target !== null
                    ? tx('Empty: the plan from the branch data ({0})', fmt(l.target, l.unit))
                    : undefined
                }
              />
            ))}
            <Button
              title="Save targets"
              onPress={() =>
                act(
                  () =>
                    api('/performance/targets', {
                      method: 'PUT',
                      body: {
                        userId,
                        period: d.period.key,
                        items: d.lines.map((l) => ({ kpiId: l.kpiId, target: targets[l.kpiId]?.trim() ? Number(targets[l.kpiId]) : null })),
                      },
                    }),
                  'Targets saved. The person has been told.',
                )
              }
            />
          </View>
        ) : null}
      </Sheet>

      <Sheet
        visible={!!mode}
        onClose={() => setMode(null)}
        title={mode === 'rate' ? 'Rate this period' : mode === 'self' ? 'My self-review' : mode === 'ack' ? 'My evaluation' : 'Second-level review'}
      >
        <View style={{ padding: 16, gap: 10 }}>
          {mode === 'rate' && d.settings.resultsWeight < 100 ? (
            <View style={{ gap: 8 }}>
              <Txt v="small">
                {tx('Rate each behaviour from 1 (poor) to 5 (outstanding). Behaviour is {0}% of the total.', String(100 - d.settings.resultsWeight))}
              </Txt>
              {d.settings.behaviours.map((b) => (
                <View key={b} style={{ gap: 4 }}>
                  <Txt v="label">{translate(b)}</Txt>
                  <Chips
                    options={['1', '2', '3', '4', '5'].map((n) => ({ value: n, label: n }))}
                    value={String(rating?.[b] ?? '')}
                    onChange={(n) => setRating({ ...(rating ?? {}), [b]: Number(n) })}
                  />
                </View>
              ))}
            </View>
          ) : null}
          <Field label="Comment" value={comment} onChangeText={setComment} optional multiline />
          <Button
            title={mode === 'rate' ? 'Save the rating' : mode === 'ack' ? 'I have seen it' : 'Save'}
            onPress={() =>
              act(
                () =>
                  mode === 'rate'
                    ? api('/performance/evaluations/rate', {
                        body: { userId, period: d.period.key, behaviours: d.settings.resultsWeight < 100 ? rating : null, comment: comment.trim() || null },
                      })
                    : mode === 'self'
                      ? api('/performance/evaluations/self', { body: { period: d.period.key, comment: comment.trim() || null } })
                      : mode === 'ack'
                        ? api('/performance/evaluations/acknowledge', { body: { period: d.period.key, comment: comment.trim() || null } })
                        : api('/performance/evaluations/review', { body: { userId, period: d.period.key, comment: comment.trim() || null } }),
                mode === 'rate' ? 'Rated. The person has been told.' : 'Saved',
              )
            }
          />
        </View>
      </Sheet>
    </>
  );
  if (embedded) return body;
  return <Screen refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} />}>{body}</Screen>;
}

export function ScorecardScreen({ route, navigation }: any) {
  return <Scorecard userId={route.params.userId} navigation={navigation} />;
}
