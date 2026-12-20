import { VISIT_STATUS_LABELS, type VisitStatus } from '@blp/shared';
import { translate, tx } from '../../i18n/index';
import React, { useState } from 'react';
import { RefreshControl, View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../models/api';
import { useAuth } from '../../controllers/AuthContext';
import { useTheme } from '../../theme/theme';
import { addDaysISO, combine, dateText, timeOf, todayISO } from '../../utils/dates';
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
  Select,
  Sheet,
  SwitchRow,
  Txt,
  formErrors,
  useFormState,
  useToast,
} from '../../components/index';
import { DateField, TimeField } from '../../components/DateTime';
import { CheckInCard } from '../people/PeopleScreens';

// ---------------------------------------------------------------- types

export interface Host {
  id: string;
  name: string;
  title: string;
  office: string;
}
export interface Visit {
  id: string;
  hostId: string;
  hostName: string;
  hostTitle: string;
  withAppointment: boolean;
  name: string;
  phone: string;
  caseType: string | null;
  purpose: string | null;
  partySize: number;
  status: VisitStatus;
  queueNo: number | null;
  arrivedAt: string;
  calledAt: string | null;
  reason: string | null;
  registeredByName: string | null;
  note?: string | null;
}
export interface VisitorAppointment {
  id: string;
  hostId: string;
  hostName: string;
  hostTitle: string;
  startsAt: string;
  visitorName: string;
  visitorPhone: string;
  caseType: string | null;
  subject?: string;
  arrived: boolean;
}
interface Meta {
  caseTypes: { id: string; name: string }[];
  gateDevice: 'phone' | 'tablet' | 'both';
  canBook: boolean;
  smsAppointment: boolean;
  handlesHosts: boolean;
  isHost: boolean;
}

const useMeta = () => useQuery({ queryKey: ['visitors', 'meta'], queryFn: () => api<{ data: Meta }>('/visitors/meta').then((r) => r.data) });
const useHosts = () => useQuery({ queryKey: ['visitors', 'hosts'], queryFn: () => api<{ items: Host[] }>('/visitors/hosts').then((r) => r.items) });

const OPEN: VisitStatus[] = ['waiting', 'queued', 'called', 'in_meeting'];
const TONE: Record<VisitStatus, 'neutral' | 'good' | 'bad' | 'accent' | 'primary'> = {
  waiting: 'accent',
  queued: 'primary',
  called: 'primary',
  in_meeting: 'good',
  done: 'good',
  redirected: 'neutral',
  rescheduled: 'neutral',
  declined: 'bad',
  left: 'neutral',
};
const minutesSince = (at: string) => Math.max(0, Math.round((Date.now() - new Date(at).getTime()) / 60_000));
const waitText = (at: string) => tx('waiting {0} min', String(minutesSince(at)));
const refreshAll = (qc: ReturnType<typeof useQueryClient>) => ['visitors', 'today', 'notifications'].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));

function StatusBadge({ s }: { s: VisitStatus }) {
  return <Badge text={translate(VISIT_STATUS_LABELS[s])} tone={TONE[s]} />;
}

// ---------------------------------------------------------------- the gate (Reception)

/** The gate officer's screen: who is expected today and who has come. Updates by itself every 15 seconds. */
export function GateScreen({ navigation }: any) {
  const t = useTheme();
  const qc = useQueryClient();
  const toast = useToast();
  const meta = useMeta();
  const q = useQuery({
    queryKey: ['visitors', 'gate'],
    queryFn: () => api<{ data: { date: string; appointments: VisitorAppointment[]; visits: Visit[] } }>('/visitors/gate').then((r) => r.data),
    refetchInterval: 15_000,
  });
  const left = useMutation({
    mutationFn: (id: string) => api(`/visitors/${id}/left`, { method: 'POST' }),
    onSuccess: () => {
      refreshAll(qc);
      toast('Marked as left');
    },
  });
  const d = q.data;
  const expected = d?.appointments.filter((a) => !a.arrived) ?? [];
  const called = d?.visits.filter((v) => v.status === 'called') ?? [];
  const inside = d?.visits.filter((v) => OPEN.includes(v.status) && v.status !== 'called') ?? [];
  const finished = d?.visits.filter((v) => !OPEN.includes(v.status)) ?? [];
  return (
    <Screen
      refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} />}
      footer={
        <View style={{ gap: 8 }}>
          <Button title="New visitor" icon="person-add-outline" onPress={() => navigation.navigate('VisitorForm', {})} />
          {meta.data?.canBook ? (
            <Button title="Book an appointment" icon="calendar-outline" variant="secondary" onPress={() => navigation.navigate('BookVisitor', {})} />
          ) : null}
        </View>
      }
    >
      <CheckInCard compact />
      <View style={{ flexDirection: 'row', gap: 12 }}>
        {[
          { label: 'Expected', value: expected.length },
          { label: 'Waiting inside', value: inside.length + called.length },
          { label: 'Finished', value: finished.length },
        ].map((x) => (
          <Card key={x.label} style={{ flex: 1, gap: 4, alignItems: 'center' }}>
            <Txt v="title">{d ? String(x.value) : '–'}</Txt>
            <Txt v="small" center>
              {x.label}
            </Txt>
          </Card>
        ))}
      </View>

      {called.length ? (
        <Section title="Send in now">
          {called.map((v, i) => (
            <Row
              key={v.id}
              icon="arrow-forward-circle"
              iconColor={t.c.success}
              title={`${v.queueNo ? `${v.queueNo}. ` : ''}${v.name}`}
              subtitle={tx('To {0}', `${v.hostTitle} ${v.hostName}`)}
              last={i === called.length - 1}
            />
          ))}
        </Section>
      ) : null}

      <Section title="Expected today">
        {expected.length ? (
          expected.map((a, i) => (
            <Row
              key={a.id}
              icon="time-outline"
              title={`${timeOf(a.startsAt)} · ${a.visitorName}`}
              subtitle={[`${a.hostTitle} ${a.hostName}`, a.caseType].filter(Boolean).join(' · ')}
              last={i === expected.length - 1}
              chevron
              onPress={() => navigation.navigate('VisitorForm', { name: a.visitorName, phone: a.visitorPhone, hostId: a.hostId })}
            />
          ))
        ) : (
          <Row title="No more appointments today" subtitle="Visitors with an appointment appear here." last />
        )}
      </Section>

      <Section title="Inside">
        {inside.length ? (
          inside.map((v, i) => (
            <Row
              key={v.id}
              title={`${v.queueNo ? `${v.queueNo}. ` : ''}${v.name}`}
              subtitle={`${v.hostTitle} ${v.hostName} · ${waitText(v.arrivedAt)}`}
              right={<StatusBadge s={v.status} />}
              last={i === inside.length - 1}
              onPress={() => left.mutate(v.id)}
            />
          ))
        ) : (
          <Row title="Nobody is waiting" last />
        )}
      </Section>
      {inside.length ? (
        <Txt v="small" center>
          Tap a visitor who went away to mark them as left.
        </Txt>
      ) : null}

      {finished.length ? (
        <Section title="Finished today">
          {finished.map((v, i) => (
            <Row key={v.id} title={v.name} subtitle={`${v.hostTitle} ${v.hostName}`} right={<StatusBadge s={v.status} />} last={i === finished.length - 1} />
          ))}
        </Section>
      ) : null}
    </Screen>
  );
}

/** Register a visitor who has arrived. Required: name, phone, who to see, and that they were told what is recorded. */
export function VisitorForm({ navigation, route }: any) {
  const qc = useQueryClient();
  const toast = useToast();
  const meta = useMeta();
  const hosts = useHosts();
  const p = route.params ?? {};
  const [name, setName] = useState<string>(p.name ?? '');
  const [phone, setPhone] = useState<string>(p.phone ?? '');
  const [hostId, setHostId] = useState<string | null>(p.hostId ?? null);
  const [told, setTold] = useState(false);
  const [caseTypeId, setCaseTypeId] = useState<string | null>(null);
  const [purpose, setPurpose] = useState('');
  const [party, setParty] = useState('1');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<string | null>(null);
  const { err, setErr, bind } = useFormState();

  const submit = async () => {
    const fields: Record<string, string> = {};
    if (name.trim().length < 2) fields.name = 'Enter the visitor’s name';
    if (!/^[+0-9 ()-]{9,}$/.test(phone.trim())) fields.phone = 'Enter a phone number';
    if (!hostId) fields.hostId = 'Choose who to see';
    if (!told) fields.told = 'Tell the visitor what is recorded, then tick the box';
    if (Object.keys(fields).length) return setErr({ banner: fields.told ?? '', fields });
    setBusy(true);
    try {
      const r = await api<{ data: { status: string; queueNo: number | null; appointmentTime: string | null } }>('/visitors', {
        body: {
          name: name.trim(),
          phone: phone.trim(),
          hostId,
          told,
          caseTypeId,
          purpose: purpose.trim() || null,
          partySize: Math.max(1, Number(party) || 1),
        },
      });
      refreshAll(qc);
      const host = hosts.data?.find((h) => h.id === hostId);
      const who = host ? `${host.title} ${host.name}` : '';
      setResult(
        r.data.status === 'queued'
          ? tx('Expected at {0}. Number {1} in the queue for {2}.', r.data.appointmentTime ?? '', String(r.data.queueNo), who)
          : tx('No appointment found. {0}’s office has been told; please ask the visitor to wait.', who),
      );
      toast('Registered');
    } catch (e) {
      setErr(formErrors(e));
    } finally {
      setBusy(false);
    }
  };

  if (result)
    return (
      <Screen
        footer={
          <View style={{ gap: 8 }}>
            <Button
              title="Next visitor"
              icon="person-add-outline"
              onPress={() => {
                setResult(null);
                setName('');
                setPhone('');
                setTold(false);
                setPurpose('');
                setCaseTypeId(null);
              }}
            />
            <Button title="Done" variant="secondary" onPress={() => navigation.goBack()} />
          </View>
        }
      >
        <EmptyState icon="checkmark-circle-outline" title={name} body={result} />
      </Screen>
    );

  return (
    <Screen footer={<Button title="Register visitor" onPress={submit} loading={busy} />}>
      <Banner text={err?.banner} />
      <Field label="Visitor’s name" value={name} onChangeText={bind('name', setName)} autoCapitalize="words" error={err?.fields.name} />
      <Field label="Phone" value={phone} onChangeText={bind('phone', setPhone)} keyboardType="phone-pad" placeholder="09…" error={err?.fields.phone} />
      <Select
        label="Who do they want to see?"
        value={hostId}
        options={(hosts.data ?? []).map((h) => ({ value: h.id, label: `${h.title} · ${h.name}`, sub: h.office }))}
        onChange={bind('hostId', setHostId)}
        error={err?.fields.hostId}
      />
      <Section>
        <SwitchRow
          title="The visitor was told"
          subtitle="Their name and phone are recorded for this visit and SMS messages, and deleted later."
          value={told}
          onChange={bind('told', setTold)}
          last
        />
      </Section>
      <MoreDetails>
        <Select
          label="Case"
          optional
          value={caseTypeId}
          options={(meta.data?.caseTypes ?? []).map((c) => ({ value: c.id, label: c.name }))}
          onChange={setCaseTypeId}
        />
        <Field label="Short note" value={purpose} onChangeText={setPurpose} optional multiline placeholder="What it is about, in a few words" />
        <Field label="Number of people" value={party} onChangeText={setParty} optional keyboardType="number-pad" />
      </MoreDetails>
    </Screen>
  );
}

// ---------------------------------------------------------------- the queue (assistant and leader)

/** The assistant's (or leader's) queue: requests to decide, the queue to call in, and today's visitor appointments. */
export function VisitorsScreen({ navigation }: any) {
  const t = useTheme();
  const { me } = useAuth();
  const [hostFilter, setHostFilter] = useState('all');
  const [open, setOpen] = useState<Visit | null>(null);
  const q = useQuery({
    queryKey: ['visitors', 'queue'],
    queryFn: () => api<{ data: { date: string; hosts: Host[]; visits: Visit[]; appointments: VisitorAppointment[] } }>('/visitors/queue').then((r) => r.data),
    refetchInterval: 15_000,
  });
  const d = q.data;
  const pick = <T extends { hostId: string }>(xs: T[] | undefined) => (xs ?? []).filter((x) => hostFilter === 'all' || x.hostId === hostFilter);
  const visits = pick(d?.visits);
  const waiting = visits.filter((v) => v.status === 'waiting');
  const queue = visits.filter((v) => ['queued', 'called', 'in_meeting'].includes(v.status)).sort((a, b) => (a.queueNo ?? 99) - (b.queueNo ?? 99));
  const finished = visits.filter((v) => !OPEN.includes(v.status));
  const expected = pick(d?.appointments).filter((a) => !a.arrived);
  const many = (d?.hosts.length ?? 0) > 1;
  const showHost = many && hostFilter === 'all';
  const visitRow = (v: Visit, i: number, n: number) => (
    <Row
      key={v.id}
      title={`${v.queueNo ? `${v.queueNo}. ` : ''}${v.name}`}
      subtitle={[
        showHost ? v.hostName : null,
        v.caseType,
        v.withAppointment ? translate('Appointment') : null,
        OPEN.includes(v.status) ? waitText(v.arrivedAt) : null,
      ]
        .filter(Boolean)
        .join(' · ')}
      right={<StatusBadge s={v.status} />}
      chevron
      last={i === n - 1}
      onPress={() => setOpen(v)}
    />
  );
  return (
    <Screen
      refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} />}
      footer={
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <View style={{ flex: 1 }}>
            <Button
              title="Book"
              icon="calendar-outline"
              onPress={() => navigation.navigate('BookVisitor', hostFilter !== 'all' ? { hostId: hostFilter } : {})}
            />
          </View>
          <View style={{ flex: 1 }}>
            <Button title="Walk-in" icon="person-add-outline" variant="secondary" onPress={() => navigation.navigate('VisitorForm', {})} />
          </View>
        </View>
      }
    >
      {many ? (
        <Chips
          options={[
            { value: 'all', label: translate('Everyone') },
            ...(d?.hosts ?? []).map((h) => ({ value: h.id, label: h.id === me?.user.id ? translate('Me') : h.name })),
          ]}
          value={hostFilter}
          onChange={setHostFilter}
        />
      ) : null}

      <Section title={tx('To decide ({0})', String(waiting.length))}>
        {waiting.length ? waiting.map((v, i) => visitRow(v, i, waiting.length)) : <Row title="No new requests" last />}
      </Section>
      <Section title={tx('Queue ({0})', String(queue.length))}>
        {queue.length ? queue.map((v, i) => visitRow(v, i, queue.length)) : <Row title="Nobody in the queue" last />}
      </Section>
      <Section title="Expected today">
        {expected.length ? (
          expected.map((a, i) => (
            <Row
              key={a.id}
              icon="time-outline"
              title={`${timeOf(a.startsAt)} · ${a.visitorName}`}
              subtitle={[showHost ? a.hostName : null, a.subject].filter(Boolean).join(' · ')}
              last={i === expected.length - 1}
              chevron={a.hostId === me?.user.id}
              onPress={a.hostId === me?.user.id ? () => navigation.navigate('AppointmentDetail', { id: a.id }) : undefined}
            />
          ))
        ) : (
          <Row title="No more visitor appointments today" last />
        )}
      </Section>
      {finished.length ? <Section title="Finished today">{finished.map((v, i) => visitRow(v, i, finished.length))}</Section> : null}
      <Button title="Report: people served" icon="bar-chart-outline" variant="ghost" onPress={() => navigation.navigate('VisitorReport')} />
      <Txt v="small" center color={t.c.muted}>
        The list updates by itself.
      </Txt>
      <VisitSheet visit={open} onClose={() => setOpen(null)} hosts={d?.hosts ?? []} navigation={navigation} />
    </Screen>
  );
}

/** Everything the assistant or leader can do with one visitor. */
function VisitSheet({ visit, onClose, navigation }: { visit: Visit | null; onClose: () => void; hosts: Host[]; navigation: any }) {
  const qc = useQueryClient();
  const toast = useToast();
  const { me } = useAuth();
  const allHosts = useQuery({
    queryKey: ['visitors', 'all-hosts'],
    queryFn: () => api<{ items: Host[] }>('/visitors/hosts?all=1').then((r) => r.items),
    enabled: !!visit,
  });
  const [mode, setMode] = useState<'main' | 'done' | 'date' | 'send' | 'decline'>('main');
  const [note, setNote] = useState('');
  const [date, setDate] = useState<string | null>(addDaysISO(todayISO(), 1));
  const [time, setTime] = useState<string | null>(null);
  const [to, setTo] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const history = useQuery({
    queryKey: ['visitors', 'history', visit?.phone],
    queryFn: () => api<{ items: Visit[] }>(`/visitors/history?phone=${encodeURIComponent(visit!.phone)}`).then((r) => r.items),
    enabled: !!visit?.phone,
  });
  const act = useMutation({
    mutationFn: ({ path, body }: { path: string; body?: any }) => api(`/visitors/${visit!.id}/${path}`, { method: 'POST', body: body ?? {} }),
    onSuccess: (_r, v) => {
      refreshAll(qc);
      toast(
        {
          accept: 'In the queue',
          call: 'Called in. The gate has been told.',
          start: 'Meeting started',
          done: 'Served',
          reschedule: 'New date given',
          redirect: 'Sent',
          decline: 'Declined',
          left: 'Marked as left',
        }[v.path] ?? 'Saved',
      );
      close();
    },
    onError: (e: any) => setError(e?.message ?? 'Something went wrong'),
  });
  const close = () => {
    setMode('main');
    setNote('');
    setReason('');
    setTo(null);
    setTime(null);
    setError(null);
    onClose();
  };
  if (!visit) return null;
  const isHost = visit.hostId === me?.user.id;
  const earlier = (history.data ?? []).filter((h) => h.id !== visit.id);
  const s = visit.status;
  return (
    <Sheet visible={!!visit} onClose={close} title={visit.name}>
      <View style={{ padding: 16, gap: 12 }}>
        <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <StatusBadge s={s} />
          {visit.queueNo ? <Badge text={tx('Number {0}', String(visit.queueNo))} tone="primary" /> : null}
          {visit.withAppointment ? <Badge text={translate('Appointment')} /> : <Badge text={translate('Walk-in')} />}
        </View>
        <Txt v="muted">
          {[`${visit.hostTitle} ${visit.hostName}`, visit.caseType, visit.partySize > 1 ? tx('{0} people', String(visit.partySize)) : null]
            .filter(Boolean)
            .join(' · ')}
        </Txt>
        {visit.purpose ? <Txt>{visit.purpose}</Txt> : null}
        <Txt v="small">
          {visit.phone} · {tx('Arrived {0}', timeOf(visit.arrivedAt))}
          {visit.registeredByName ? ` · ${tx('by {0}', visit.registeredByName)}` : ''}
        </Txt>
        {visit.reason ? <Txt v="small">{visit.reason}</Txt> : null}
        {isHost && visit.note ? (
          <Card>
            <Txt v="label">Your private note</Txt>
            <Txt>{visit.note}</Txt>
          </Card>
        ) : null}
        {earlier.length ? (
          <Txt v="small">
            {tx(
              'Came before: {0}',
              earlier
                .slice(0, 3)
                .map((h) => `${dateText(h.arrivedAt.slice(0, 10), { month: 'short' })} (${translate(VISIT_STATUS_LABELS[h.status])})`)
                .join(', '),
            )}
          </Txt>
        ) : null}
        <Banner text={error} />

        {mode === 'main' ? (
          <View style={{ gap: 8 }}>
            {s === 'waiting' ? (
              <Button title="Accept into the queue" icon="checkmark" loading={act.isPending} onPress={() => act.mutate({ path: 'accept' })} />
            ) : null}
            {s === 'queued' ? (
              <Button title="Call in now" icon="megaphone-outline" loading={act.isPending} onPress={() => act.mutate({ path: 'call' })} />
            ) : null}
            {s === 'called' ? (
              <Button title="Meeting started" icon="play-outline" loading={act.isPending} onPress={() => act.mutate({ path: 'start' })} />
            ) : null}
            {['queued', 'called', 'in_meeting'].includes(s) ? (
              <Button
                title="Served"
                icon="checkmark-done-outline"
                variant={s === 'in_meeting' ? 'primary' : 'secondary'}
                onPress={() => (isHost ? setMode('done') : act.mutate({ path: 'done' }))}
              />
            ) : null}
            {['waiting', 'queued', 'called'].includes(s) ? (
              <>
                <Button title="Give another date" icon="calendar-outline" variant="secondary" onPress={() => setMode('date')} />
                <Button title="Send to someone else" icon="arrow-redo-outline" variant="secondary" onPress={() => setMode('send')} />
                <Button title="Decline" icon="close-circle-outline" variant="ghost" onPress={() => setMode('decline')} />
              </>
            ) : null}
            {OPEN.includes(s) ? <Button title="The visitor left" variant="ghost" small onPress={() => act.mutate({ path: 'left' })} /> : null}
            {isHost && !OPEN.includes(s) ? <NoteEditor visit={visit} onSaved={close} /> : null}
            {isHost ? (
              <Button
                title="Make a follow-up task"
                icon="checkmark-done-outline"
                variant="ghost"
                small
                onPress={() => {
                  close();
                  navigation.navigate('TaskForm', { title: tx('Follow up: {0}', `${visit.name}${visit.caseType ? ` (${visit.caseType})` : ''}`) });
                }}
              />
            ) : null}
          </View>
        ) : null}

        {mode === 'done' ? (
          <View style={{ gap: 8 }}>
            <Field label="Private note" value={note} onChangeText={setNote} optional multiline placeholder="Only you will see this" />
            <Button
              title="Served"
              icon="checkmark-done-outline"
              loading={act.isPending}
              onPress={() => act.mutate({ path: 'done', body: { note: note.trim() || null } })}
            />
            <Button title="Back" variant="ghost" small onPress={() => setMode('main')} />
          </View>
        ) : null}

        {mode === 'date' ? (
          <View style={{ gap: 8 }}>
            <DateField label="Date" value={date} onChange={setDate} />
            <TimeField label="Time" value={time} onChange={setTime} />
            <Txt v="small">The visitor gets an SMS with the date, time and office, and it goes into the calendar.</Txt>
            <Button
              title="Give this date"
              loading={act.isPending}
              disabled={!date || !time}
              onPress={() => act.mutate({ path: 'reschedule', body: { startsAt: combine(date!, time!) } })}
            />
            <Button title="Back" variant="ghost" small onPress={() => setMode('main')} />
          </View>
        ) : null}

        {mode === 'send' ? (
          <View style={{ gap: 8 }}>
            <Select
              label="Send to"
              value={to}
              options={(allHosts.data ?? []).filter((h) => h.id !== visit.hostId).map((h) => ({ value: h.id, label: `${h.title} · ${h.name}`, sub: h.office }))}
              onChange={setTo}
            />
            <Field label="Reason" value={reason} onChangeText={setReason} optional placeholder="For example: a branch matter" />
            <Button
              title="Send"
              loading={act.isPending}
              disabled={!to}
              onPress={() => act.mutate({ path: 'redirect', body: { hostId: to, reason: reason.trim() || null } })}
            />
            <Button title="Back" variant="ghost" small onPress={() => setMode('main')} />
          </View>
        ) : null}

        {mode === 'decline' ? (
          <View style={{ gap: 8 }}>
            <Field label="Reason" value={reason} onChangeText={setReason} placeholder="Shown in the visit history" />
            <Button
              title="Decline"
              variant="danger"
              loading={act.isPending}
              disabled={reason.trim().length < 2}
              onPress={() => act.mutate({ path: 'decline', body: { reason: reason.trim() } })}
            />
            <Button title="Back" variant="ghost" small onPress={() => setMode('main')} />
          </View>
        ) : null}
      </View>
    </Sheet>
  );
}

function NoteEditor({ visit, onSaved }: { visit: Visit; onSaved: () => void }) {
  const qc = useQueryClient();
  const [note, setNote] = useState(visit.note ?? '');
  const save = useMutation({
    mutationFn: () => api(`/visitors/${visit.id}/note`, { method: 'PATCH', body: { note: note.trim() || null } }),
    onSuccess: () => {
      refreshAll(qc);
      onSaved();
    },
  });
  return (
    <View style={{ gap: 6 }}>
      <Field label="Private note" value={note} onChangeText={setNote} optional multiline placeholder="Only you will see this" />
      <Button title="Save note" variant="secondary" small loading={save.isPending} onPress={() => save.mutate()} />
    </View>
  );
}

/** The assistant books a visitor into a leader's calendar; the visitor gets an SMS. */
export function BookVisitor({ navigation, route }: any) {
  const qc = useQueryClient();
  const toast = useToast();
  const meta = useMeta();
  const hosts = useHosts();
  const [hostId, setHostId] = useState<string | null>(route.params?.hostId ?? null);
  const [visitorName, setVisitorName] = useState('');
  const [visitorPhone, setVisitorPhone] = useState('');
  const [subject, setSubject] = useState('');
  const [date, setDate] = useState<string | null>(todayISO());
  const [time, setTime] = useState<string | null>(null);
  const [caseTypeId, setCaseTypeId] = useState<string | null>(null);
  const [place, setPlace] = useState('');
  const [sms, setSms] = useState(true);
  const [busy, setBusy] = useState(false);
  const { err, setErr, bind } = useFormState();
  const onlyHost = hosts.data?.length === 1 ? hosts.data[0]!.id : null;
  const host = hostId ?? onlyHost;

  const submit = async () => {
    const fields: Record<string, string> = {};
    if (!host) fields.hostId = 'Choose who they will see';
    if (visitorName.trim().length < 2) fields.visitorName = 'Enter the visitor’s name';
    if (!/^[+0-9 ()-]{9,}$/.test(visitorPhone.trim())) fields.visitorPhone = 'Enter a phone number';
    if (subject.trim().length < 2) fields.subject = 'Enter the subject';
    if (!date) fields.date = 'Choose a date';
    if (!time) fields.time = 'Choose a time';
    if (Object.keys(fields).length) return setErr({ banner: '', fields });
    setBusy(true);
    try {
      const r = await api<{ data: { smsSent: boolean } }>('/visitors/appointments', {
        body: {
          hostId: host,
          visitorName: visitorName.trim(),
          visitorPhone: visitorPhone.trim(),
          subject: subject.trim(),
          startsAt: combine(date!, time!),
          caseTypeId,
          place: place.trim() || null,
          sendSms: sms,
        },
      });
      refreshAll(qc);
      qc.invalidateQueries({ queryKey: ['appointments'] });
      toast(r.data.smsSent ? 'Booked. The visitor will get an SMS.' : 'Booked');
      navigation.goBack();
    } catch (e) {
      setErr(formErrors(e));
    } finally {
      setBusy(false);
    }
  };
  const chosen = hosts.data?.find((h) => h.id === host);
  return (
    <Screen footer={<Button title="Book appointment" onPress={submit} loading={busy} />}>
      <Banner text={err?.banner} />
      {onlyHost ? null : (
        <Select
          label="With"
          value={hostId}
          options={(hosts.data ?? []).map((h) => ({ value: h.id, label: `${h.title} · ${h.name}`, sub: h.office }))}
          onChange={bind('hostId', setHostId)}
          error={err?.fields.hostId}
        />
      )}
      <Field
        label="Visitor’s name"
        value={visitorName}
        onChangeText={bind('visitorName', setVisitorName)}
        autoCapitalize="words"
        error={err?.fields.visitorName}
      />
      <Field
        label="Phone"
        value={visitorPhone}
        onChangeText={bind('visitorPhone', setVisitorPhone)}
        keyboardType="phone-pad"
        placeholder="09…"
        error={err?.fields.visitorPhone}
      />
      <Field label="Subject" value={subject} onChangeText={bind('subject', setSubject)} error={err?.fields.subject} placeholder="For example: loan request" />
      <DateField label="Date" value={date} onChange={bind('date', setDate)} error={err?.fields.date} />
      <TimeField label="Time" value={time} onChange={bind('time', setTime)} error={err?.fields.time ?? err?.fields.startsAt} />
      {meta.data?.smsAppointment ? (
        <Section>
          <SwitchRow
            title="Send SMS to the visitor"
            subtitle={chosen ? tx('Date, time, subject and office ({0})', chosen.office || chosen.title) : 'Date, time, subject and office'}
            value={sms}
            onChange={setSms}
            last
          />
        </Section>
      ) : null}
      <MoreDetails>
        <Select
          label="Case"
          optional
          value={caseTypeId}
          options={(meta.data?.caseTypes ?? []).map((c) => ({ value: c.id, label: c.name }))}
          onChange={setCaseTypeId}
        />
        <Field label="Place" value={place} onChangeText={setPlace} optional placeholder="For example: 3rd floor meeting room" />
      </MoreDetails>
    </Screen>
  );
}

// ---------------------------------------------------------------- report

interface ReportData {
  from: string;
  to: string;
  totals: { registered: number; served: number; left: number; declined: number; redirected: number; rescheduled: number };
  leaders: {
    hostId: string;
    name: string;
    title: string;
    office: string;
    registered: number;
    served: number;
    people: number;
    left: number;
    declined: number;
    redirected: number;
    rescheduled: number;
    withAppointment: number;
    walkIn: number;
    avgWaitMin: number | null;
    maxWaitMin: number | null;
  }[];
  caseTypes: { name: string; count: number }[];
}

/** How many people each leader served, for which cases, and how long they waited. Counts only, no names. */
export function VisitorReport() {
  const t = useTheme();
  const today = todayISO();
  const [range, setRange] = useState<'today' | 'week' | 'month'>('week');
  const from = range === 'today' ? today : addDaysISO(today, range === 'week' ? -6 : -29);
  const q = useQuery({
    queryKey: ['visitors', 'report', from, today],
    queryFn: () => api<{ data: ReportData }>(`/visitors/report?from=${from}&to=${today}`).then((r) => r.data),
  });
  const d = q.data;
  const top = Math.max(1, ...(d?.leaders.map((l) => l.registered) ?? [1]));
  const busy = d?.leaders.filter((l) => l.registered > 0) ?? [];
  const quiet = (d?.leaders.length ?? 0) - busy.length;
  return (
    <Screen refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} />}>
      <Chips
        options={[
          { value: 'today', label: translate('Today') },
          { value: 'week', label: translate('Last 7 days') },
          { value: 'month', label: translate('Last 30 days') },
        ]}
        value={range}
        onChange={setRange}
      />
      <View style={{ flexDirection: 'row', gap: 12 }}>
        {[
          { label: 'Came', value: d?.totals.registered },
          { label: 'Served', value: d?.totals.served },
          { label: 'Left before being served', value: d?.totals.left },
        ].map((x) => (
          <Card key={x.label} style={{ flex: 1, gap: 4, alignItems: 'center' }}>
            <Txt v="title">{x.value ?? '–'}</Txt>
            <Txt v="small" center>
              {x.label}
            </Txt>
          </Card>
        ))}
      </View>
      <Section title="By leader">
        {busy.length ? (
          busy.map((l, i) => (
            <View key={l.hostId} style={{ padding: 14, gap: 6, borderBottomWidth: i === busy.length - 1 ? 0 : 1, borderColor: t.c.border }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
                <View style={{ flex: 1 }}>
                  <Txt v="h3">{l.name}</Txt>
                  <Txt v="small">{[l.title, l.office].filter(Boolean).join(' · ')}</Txt>
                </View>
                <Txt v="h3">{tx('{0} served', String(l.served))}</Txt>
              </View>
              <View
                accessible={true}
                accessibilityLabel={tx('{0} served, {1} not served', String(l.served), String(l.registered - l.served))}
                style={{ height: 8, borderRadius: 4, backgroundColor: t.c.border, overflow: 'hidden', flexDirection: 'row' }}
              >
                <View style={{ width: `${(l.served / top) * 100}%`, backgroundColor: t.c.success }} importantForAccessibility="no" />
                <View style={{ width: `${((l.registered - l.served) / top) * 100}%`, backgroundColor: t.c.accent }} importantForAccessibility="no" />
              </View>
              <Txt v="small">
                {[
                  tx('{0} came', String(l.registered)),
                  tx('{0} with appointment', String(l.withAppointment)),
                  l.avgWaitMin !== null ? tx('average wait {0} min', String(l.avgWaitMin)) : null,
                  l.left ? tx('{0} left', String(l.left)) : null,
                  l.redirected + l.rescheduled ? tx('{0} sent on or given a date', String(l.redirected + l.rescheduled)) : null,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </Txt>
            </View>
          ))
        ) : (
          <Row title="No visitors in this period" last />
        )}
      </Section>
      {quiet > 0 && busy.length ? (
        <Txt v="small" center>
          {tx('{0} other leaders had no visitors in this period.', String(quiet))}
        </Txt>
      ) : null}
      {d?.caseTypes.length ? (
        <Section title="Cases">
          {d.caseTypes.map((c, i) => (
            <Row key={c.name} title={c.name} right={<Txt v="h3">{c.count}</Txt>} last={i === d.caseTypes.length - 1} />
          ))}
        </Section>
      ) : null}
      <Txt v="small" center color={t.c.muted}>
        Reports show counts only. Visitors’ names and phone numbers are not included.
      </Txt>
    </Screen>
  );
}

// ---------------------------------------------------------------- Today card

/** On the leader's Today screen: who is waiting at the gate. */
export function VisitorsTodayCard({
  data,
  onPress,
}: {
  data:
    | {
        waiting: number;
        served: number;
        total: number;
        next: { name: string; caseType: string | null; queueNo: number | null; arrivedAt: string; status: string } | null;
      }
    | null
    | undefined;
  onPress: () => void;
}) {
  const t = useTheme();
  if (!data) return null;
  return (
    <Card onPress={onPress} style={{ gap: 6 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <Txt v="h3">Visitors today</Txt>
        <Badge text={tx('{0} waiting', String(data.waiting))} tone={data.waiting ? 'accent' : 'neutral'} />
      </View>
      {data.next ? (
        <Txt>
          {tx('Next: {0}', `${data.next.queueNo ? `${data.next.queueNo}. ` : ''}${data.next.name}`)}
          {data.next.caseType ? ` · ${data.next.caseType}` : ''} · {waitText(data.next.arrivedAt)}
        </Txt>
      ) : (
        <Txt v="muted">Nobody is waiting.</Txt>
      )}
      <Txt v="small" color={t.c.muted}>
        {tx('{0} served of {1} today', String(data.served), String(data.total))}
      </Txt>
    </Card>
  );
}
