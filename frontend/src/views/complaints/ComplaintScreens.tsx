import {
  CASE_CHANNEL_LABELS,
  CASE_CHANNELS,
  CASE_SEVERITIES,
  CASE_SEVERITY_LABELS,
  CASE_STATUS_LABELS,
  type CaseChannel,
  type CaseKind,
  type CaseSeverity,
  type CaseStatus,
} from '@blp/shared';
import React, { useState } from 'react';
import { RefreshControl, View } from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../models/api';
import { translate, tx } from '../../i18n/index';
import { openFetchedUrl } from '../../services/open';
import { useTheme } from '../../theme/theme';
import { dateText, dateTimeText } from '../../utils/dates';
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
  Segmented,
  Select,
  Sheet,
  Txt,
  formErrors,
  useFormState,
  useToast,
} from '../../components/index';

interface Summary {
  id: string;
  number: string;
  kind: CaseKind;
  title: string;
  category: string;
  office: string;
  severity: CaseSeverity;
  status: CaseStatus;
  assigneeName: string | null;
  dueOn: string;
  overdue: boolean;
  confidential: boolean;
  createdAt: string;
}
interface Detail extends Summary {
  description: string | null;
  customerName: string | null;
  customerPhone: string | null;
  channel: CaseChannel;
  occurredAt: string | null;
  resolution: string | null;
  resolvedAt: string | null;
  escalatedAt: string | null;
  reportedBy: string;
  history: { id: string; kind: string; body: string | null; details: any; by: string | null; at: string }[];
  can: { handle: boolean; assign: boolean; close: boolean; reopen: boolean; note: boolean };
}
interface Category {
  id: string;
  kind: CaseKind;
  name: string;
  description: string | null;
  days: number | null;
  confidential: boolean;
}

const STATUS_TONE: Record<CaseStatus, 'accent' | 'good' | 'neutral' | 'bad'> = { open: 'bad', in_progress: 'accent', resolved: 'good', closed: 'neutral' };
const refresh = (qc: ReturnType<typeof useQueryClient>) => ['complaints', 'today', 'notifications'].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
type Box = 'mine' | 'office' | 'reported';

/** Cases I handle, cases of the offices I look after, and cases I reported. */
export function ComplaintsScreen({ navigation }: any) {
  const t = useTheme();
  const [box, setBox] = useState<Box>('mine');
  const [kind, setKind] = useState<'' | CaseKind>('');
  const [status, setStatus] = useState<'active' | 'resolved' | 'closed'>('active');
  const [search, setSearch] = useState('');
  const qs = new URLSearchParams({ box, status, ...(kind ? { kind } : {}), ...(search.trim().length >= 2 ? { q: search.trim() } : {}) });
  const q = useQuery({
    queryKey: ['complaints', 'list', qs.toString()],
    queryFn: () => api<{ data: { items: Summary[]; isHead: boolean } }>(`/complaints?${qs}`).then((r) => r.data),
  });
  const items = q.data?.items ?? [];
  return (
    <Screen
      refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} />}
      footer={
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <View style={{ flex: 1 }}>
            <Button title="Complaint" icon="add" onPress={() => navigation.navigate('ComplaintForm', { kind: 'complaint' })} />
          </View>
          <View style={{ flex: 1 }}>
            <Button title="Incident" icon="warning-outline" variant="secondary" onPress={() => navigation.navigate('ComplaintForm', { kind: 'incident' })} />
          </View>
        </View>
      }
    >
      <Chips
        options={[
          { value: 'mine', label: translate('I handle') },
          ...(q.data?.isHead ? [{ value: 'office', label: translate('My offices') }] : [{ value: 'office', label: translate('My office') }]),
          { value: 'reported', label: translate('I reported') },
        ]}
        value={box}
        onChange={(v) => setBox(v as Box)}
      />
      <Field label="" value={search} onChangeText={setSearch} placeholder="Search number, title or customer" />
      <Chips
        options={[
          { value: '', label: translate('All') },
          { value: 'complaint', label: translate('Complaints') },
          { value: 'incident', label: translate('Incidents') },
        ]}
        value={kind}
        onChange={(v) => setKind(v as any)}
      />
      <Segmented
        options={[
          { value: 'active', label: translate('Open') },
          { value: 'resolved', label: translate('Resolved') },
          { value: 'closed', label: translate('Closed') },
        ]}
        value={status}
        onChange={(v) => setStatus(v as any)}
      />
      <Section>
        {items.map((c, i) => (
          <Row
            key={c.id}
            icon={c.kind === 'incident' ? 'warning-outline' : 'chatbubble-ellipses-outline'}
            iconColor={c.overdue || c.severity === 'critical' ? t.c.danger : undefined}
            title={c.confidential ? `${c.number} · ${translate('Confidential')}` : `${c.number} · ${c.title}`}
            subtitle={[
              translate(c.category),
              c.office,
              c.assigneeName,
              c.overdue ? tx('overdue since {0}', dateText(c.dueOn, { month: 'short' })) : tx('due {0}', dateText(c.dueOn, { month: 'short' })),
            ]
              .filter(Boolean)
              .join(' · ')}
            right={<Badge text={translate(c.overdue ? 'Overdue' : CASE_STATUS_LABELS[c.status])} tone={c.overdue ? 'bad' : STATUS_TONE[c.status]} />}
            chevron
            last={i === items.length - 1}
            onPress={() => navigation.navigate('ComplaintDetail', { id: c.id })}
          />
        ))}
      </Section>
      {!items.length && !q.isLoading ? (
        <EmptyState icon="chatbubbles-outline" title="No cases here" body="Record a customer complaint or an incident at your office." />
      ) : null}
      {q.data?.isHead ? <Button title="Report" icon="stats-chart-outline" variant="ghost" onPress={() => navigation.navigate('ComplaintReport')} /> : null}
    </Screen>
  );
}

/** A new complaint or incident: category and what happened are required; customer, channel, severity and details are optional. */
export function ComplaintForm({ navigation, route }: any) {
  const qc = useQueryClient();
  const toast = useToast();
  const kind: CaseKind = route.params?.kind ?? 'complaint';
  const cats = useQuery({ queryKey: ['complaints', 'categories'], queryFn: () => api<{ items: Category[] }>('/complaints/categories').then((r) => r.items) });
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [channel, setChannel] = useState<CaseChannel>('in_person');
  const [severity, setSeverity] = useState<CaseSeverity>(kind === 'incident' ? 'high' : 'medium');
  const [busy, setBusy] = useState(false);
  const { err, setErr, bind } = useFormState();
  const options = (cats.data ?? []).filter((c) => c.kind === kind);
  const cat = options.find((c) => c.id === categoryId);
  const submit = async () => {
    if (!categoryId) return setErr({ banner: '', fields: { categoryId: 'Choose a category' } });
    if (title.trim().length < 3) return setErr({ banner: '', fields: { title: 'Say in a few words what happened' } });
    setBusy(true);
    try {
      const r = await api<{ data: { id: string; number: string } }>('/complaints', {
        body: {
          kind,
          categoryId,
          title: title.trim(),
          description: description.trim() || null,
          customerName: customerName.trim() || null,
          customerPhone: customerPhone.trim() || null,
          channel,
          severity,
        },
      });
      refresh(qc);
      toast(tx('Recorded as {0}', r.data.number));
      navigation.replace('ComplaintDetail', { id: r.data.id });
    } catch (e) {
      setErr(formErrors(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Screen footer={<Button title={kind === 'complaint' ? 'Record the complaint' : 'Report the incident'} onPress={submit} loading={busy} />}>
      <Banner text={err?.banner} />
      <Select
        label="Category"
        value={categoryId}
        options={options.map((c) => ({ value: c.id, label: translate(c.name), sub: c.description ?? undefined }))}
        onChange={bind('categoryId', setCategoryId)}
        error={err?.fields.categoryId}
      />
      {cat?.confidential ? <Txt v="small">Confidential: only the handler, the heads above and the admin see it.</Txt> : null}
      <Field
        label="What happened?"
        value={title}
        onChangeText={bind('title', setTitle)}
        error={err?.fields.title}
        placeholder={kind === 'complaint' ? 'For example: Waited 2 hours for a transfer' : 'For example: Network down since 9:00'}
      />
      {kind === 'complaint' ? (
        <>
          <Field label="Customer name" value={customerName} onChangeText={setCustomerName} optional />
          <Field
            label="Customer phone"
            value={customerPhone}
            onChangeText={bind('customerPhone', setCustomerPhone)}
            error={err?.fields.customerPhone}
            optional
            keyboardType="phone-pad"
          />
        </>
      ) : null}
      <MoreDetails label="Details, how it came in and severity">
        <Field label="Details" value={description} onChangeText={setDescription} optional multiline />
        {kind === 'complaint' ? (
          <Select
            label="How it came in"
            value={channel}
            options={CASE_CHANNELS.map((c) => ({ value: c, label: translate(CASE_CHANNEL_LABELS[c]) }))}
            onChange={(v) => setChannel(v as CaseChannel)}
          />
        ) : null}
        <Txt v="label">Severity</Txt>
        <Chips
          options={CASE_SEVERITIES.map((s) => ({ value: s, label: translate(CASE_SEVERITY_LABELS[s]) }))}
          value={severity}
          onChange={(v) => setSeverity(v as CaseSeverity)}
        />
      </MoreDetails>
    </Screen>
  );
}

const EVENT_TEXT: Record<string, string> = {
  created: 'Recorded',
  status: 'Work started',
  assigned: 'Given to',
  resolved: 'Resolved',
  closed: 'Closed',
  reopened: 'Opened again',
  escalated: 'Overdue: sent to the manager above',
  severity: 'Severity changed',
  note: 'Note',
  sms: 'SMS sent to the customer',
};

type SheetKind = 'resolve' | 'reopen' | 'assign' | 'note' | 'severity' | null;

export function ComplaintDetail({ route }: any) {
  const id: string = route.params.id;
  const t = useTheme();
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({ queryKey: ['complaints', 'one', id], queryFn: () => api<{ data: Detail }>(`/complaints/${id}`).then((r) => r.data) });
  const people = useQuery({
    queryKey: ['complaints', 'people'],
    queryFn: () => api<{ items: { id: string; name: string; office: string }[] }>('/complaints/people').then((r) => r.items),
  });
  const [sheet, setSheet] = useState<SheetKind>(null);
  const [text, setText] = useState('');
  const [pick, setPick] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const d = q.data;
  if (!d) return <Screen>{q.error ? <Banner text={(q.error as any).message} /> : null}</Screen>;
  const open = (s: SheetKind) => {
    setError(null);
    setText('');
    setPick(s === 'severity' ? d.severity : null);
    setSheet(s);
  };
  const act = async (body: object, msg: string) => {
    setError(null);
    setBusy(true);
    try {
      await api(`/complaints/${id}/actions`, { body });
      refresh(qc);
      toast(translate(msg));
      setSheet(null);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  const footer =
    d.can.handle && (d.status === 'open' || d.status === 'in_progress') ? (
      <View style={{ flexDirection: 'row', gap: 8 }}>
        {d.status === 'open' ? (
          <View style={{ flex: 1 }}>
            <Button title="Start" variant="secondary" onPress={() => act({ action: 'status', status: 'in_progress' }, 'Started')} />
          </View>
        ) : null}
        <View style={{ flex: 1 }}>
          <Button title="Resolve" icon="checkmark" onPress={() => open('resolve')} />
        </View>
      </View>
    ) : d.can.close ? (
      <Button title="Close the case" onPress={() => act({ action: 'close' }, 'Closed')} />
    ) : undefined;
  const facts = [
    [translate('Category'), translate(d.category)],
    [translate('Office'), d.office],
    [translate('Handled by'), d.assigneeName ?? '—'],
    [translate('Due'), dateText(d.dueOn)],
    [translate('Severity'), translate(CASE_SEVERITY_LABELS[d.severity])],
    d.kind === 'complaint' ? [translate('How it came in'), translate(CASE_CHANNEL_LABELS[d.channel])] : null,
    d.customerName || d.customerPhone ? [translate('Customer'), [d.customerName, d.customerPhone].filter(Boolean).join(' · ')] : null,
    [translate('Recorded by'), `${d.reportedBy} · ${dateTimeText(d.createdAt)}`],
  ].filter(Boolean) as [string, string][];
  return (
    <Screen refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} />} footer={footer}>
      <Card style={{ gap: 6 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
          <Txt v="muted">{d.number}</Txt>
          <Badge text={translate(d.overdue ? 'Overdue' : CASE_STATUS_LABELS[d.status])} tone={d.overdue ? 'bad' : STATUS_TONE[d.status]} />
        </View>
        <Txt v="title">{d.title}</Txt>
        {d.description ? <Txt>{d.description}</Txt> : null}
        {d.confidential ? <Badge text={translate('Confidential')} tone="bad" /> : null}
        {d.resolution ? (
          <View style={{ gap: 2, marginTop: 4 }}>
            <Txt v="label">Resolution</Txt>
            <Txt>{d.resolution}</Txt>
          </View>
        ) : null}
      </Card>
      <Banner text={error} />
      <Section>
        {facts.map(([k, v], i) => (
          <Row key={k} title={v} subtitle={k} last={i === facts.length - 1} />
        ))}
      </Section>
      <Section title="Actions">
        {d.can.assign && people.data?.length ? <Row icon="person-add-outline" title="Give to someone" chevron onPress={() => open('assign')} /> : null}
        {d.can.handle ? <Row icon="alert-circle-outline" title="Change the severity" chevron onPress={() => open('severity')} /> : null}
        {d.can.reopen ? <Row icon="refresh-outline" title="Open again" chevron onPress={() => open('reopen')} /> : null}
        <Row icon="chatbubble-outline" title="Add a note" chevron last onPress={() => open('note')} />
      </Section>
      <Section title="History">
        {d.history.map((e, i) => (
          <Row
            key={e.id}
            icon={e.kind === 'escalated' ? 'arrow-up-circle-outline' : e.kind === 'resolved' ? 'checkmark-circle-outline' : 'ellipse-outline'}
            iconColor={e.kind === 'escalated' ? t.c.danger : undefined}
            title={e.kind === 'assigned' ? tx('Given to {0}', e.details?.to ?? '') : translate(EVENT_TEXT[e.kind] ?? e.kind)}
            subtitle={[e.body, e.by, dateTimeText(e.at)].filter(Boolean).join(' · ')}
            last={i === d.history.length - 1}
          />
        ))}
      </Section>
      <Sheet
        visible={!!sheet}
        onClose={() => setSheet(null)}
        title={translate(
          sheet === 'resolve'
            ? 'Resolve'
            : sheet === 'reopen'
              ? 'Open again'
              : sheet === 'assign'
                ? 'Give to someone'
                : sheet === 'severity'
                  ? 'Severity'
                  : 'Add a note',
        )}
      >
        <View style={{ padding: 16, gap: 10 }}>
          <Banner text={error} />
          {sheet === 'assign' ? (
            <>
              <Select
                label="Person"
                value={pick}
                options={(people.data ?? []).map((p) => ({ value: p.id, label: p.name, sub: p.office }))}
                onChange={setPick}
              />
              <Button title="Give it to them" loading={busy} disabled={!pick} onPress={() => act({ action: 'assign', userId: pick }, 'Given')} />
            </>
          ) : sheet === 'severity' ? (
            <>
              <Chips options={CASE_SEVERITIES.map((s) => ({ value: s, label: translate(CASE_SEVERITY_LABELS[s]) }))} value={pick ?? ''} onChange={setPick} />
              <Button title="Save" loading={busy} disabled={!pick} onPress={() => act({ action: 'severity', severity: pick }, 'Saved')} />
            </>
          ) : (
            <>
              <Field
                label={sheet === 'resolve' ? 'How was it resolved?' : sheet === 'reopen' ? 'Why is it opened again?' : 'Note'}
                value={text}
                onChangeText={setText}
                multiline
              />
              <Button
                title={sheet === 'resolve' ? 'Resolve' : sheet === 'reopen' ? 'Open again' : 'Add'}
                loading={busy}
                disabled={text.trim().length < 3}
                onPress={() =>
                  act(
                    sheet === 'resolve'
                      ? { action: 'resolve', resolution: text.trim() }
                      : sheet === 'reopen'
                        ? { action: 'reopen', note: text.trim() }
                        : { action: 'note', note: text.trim() },
                    sheet === 'resolve' ? 'Resolved' : sheet === 'reopen' ? 'Opened again' : 'Added',
                  )
                }
              />
            </>
          )}
        </View>
      </Sheet>
    </Screen>
  );
}

interface ReportData {
  unit: { id: string; name: string };
  units: { id: string; name: string; depth: number }[];
  from: string;
  to: string;
  totals: { complaints: number; incidents: number; open: number; overdue: number; resolved: number; avgDays: number | null; onTime: number | null };
  byCategory: { name: string; total: number; open: number; overdue: number }[];
  byOffice: { name: string; total: number; open: number; overdue: number }[];
}

/** Last 90 days for the offices a head looks after: totals, by category and by office; download as Excel. */
export function ComplaintReport() {
  const toast = useToast();
  const [unitId, setUnitId] = useState<string | null>(null);
  const q = useQuery({
    queryKey: ['complaints', 'report', unitId],
    queryFn: () => api<{ data: ReportData }>(`/complaints/report${unitId ? `?unitId=${unitId}` : ''}`).then((r) => r.data),
  });
  const d = q.data;
  if (!d) return <Screen>{q.error ? <Banner text={(q.error as any).message} /> : null}</Screen>;
  const tile = (label: string, value: string) => (
    <Card style={{ flex: 1, minWidth: 100, gap: 2 }}>
      <Txt v="h2">{value}</Txt>
      <Txt v="small">{translate(label)}</Txt>
    </Card>
  );
  const group = (rows: ReportData['byCategory']) =>
    rows.map((r, i) => (
      <Row
        key={r.name}
        title={translate(r.name)}
        subtitle={[tx('{0} in all', String(r.total)), r.open ? tx('{0} open', String(r.open)) : null, r.overdue ? tx('{0} overdue', String(r.overdue)) : null]
          .filter(Boolean)
          .join(' · ')}
        last={i === rows.length - 1}
      />
    ));
  return (
    <Screen refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} />}>
      {d.units.length > 1 ? (
        <Select
          label="Office"
          value={d.unit.id}
          options={d.units.map((u) => ({ value: u.id, label: `${'  '.repeat(Math.max(0, u.depth - 1))}${u.name}` }))}
          onChange={setUnitId}
        />
      ) : null}
      <Txt v="small">{tx('{0} · {1} to {2}', d.unit.name, dateText(d.from, { month: 'short' }), dateText(d.to, { month: 'short' }))}</Txt>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {tile('Complaints', String(d.totals.complaints))}
        {tile('Incidents', String(d.totals.incidents))}
        {tile('Open', String(d.totals.open))}
        {tile('Overdue', String(d.totals.overdue))}
        {tile('Days to resolve', d.totals.avgDays === null ? '—' : String(d.totals.avgDays))}
        {tile('Resolved on time', d.totals.onTime === null ? '—' : `${d.totals.onTime}%`)}
      </View>
      {d.byCategory.length ? <Section title="By category">{group(d.byCategory)}</Section> : null}
      {d.byOffice.length ? <Section title="By office">{group(d.byOffice)}</Section> : null}
      <Button
        title="Download as Excel"
        variant="ghost"
        icon="download-outline"
        onPress={() =>
          openFetchedUrl(
            async () => (await api<{ data: { url: string } }>('/complaints/export-link', { body: { unitId: d.unit.id, from: d.from, to: d.to } })).data.url,
          ).catch((e) => toast(e.message))
        }
      />
    </Screen>
  );
}
