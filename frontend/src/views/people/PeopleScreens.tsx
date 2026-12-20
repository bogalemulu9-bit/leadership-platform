import { ATTENDANCE_STATUS_LABELS, LEAVE_STATUS_LABELS, type AttendanceStatus, type LeaveStatus } from '@blp/shared';
import * as Location from 'expo-location';
import React, { useState } from 'react';
import { RefreshControl, View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../models/api';
import { useAuth } from '../../controllers/AuthContext';
import { translate, tx } from '../../i18n/index';
import { openFetchedUrl } from '../../services/open';
import { useTheme } from '../../theme/theme';
import { dateText, timeOf, todayISO } from '../../utils/dates';
import { DateField } from '../../components/DateTime';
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
  Txt,
  formErrors,
  useFormState,
  useToast,
} from '../../components/index';

// ---------------------------------------------------------------- types

interface Balance {
  typeId: string;
  name: string;
  paid: boolean;
  needsDocument: boolean;
  entitled: number | null;
  used: number;
  waiting: number;
  left: number | null;
}
interface LeaveReq {
  id: string;
  userId: string;
  name: string;
  title: string;
  office: string | null;
  type: string;
  startDate: string;
  endDate: string;
  days: number;
  reason: string | null;
  status: LeaveStatus;
  managerName: string | null;
  decisionNote: string | null;
  leftBefore?: number | null;
  asHr?: boolean;
}
interface MyAttendance {
  today: string;
  methods: string[];
  workStart: string;
  workEnd: string;
  record: { status: AttendanceStatus; checkIn: string | null; checkOut: string | null; atOffice: boolean | null; method: string } | null;
  month: { workDays: number; present: number; late: number; absent: number; leave: number };
}
interface DayView {
  date: string;
  isWorkDay: boolean;
  methods: string[];
  canMark: boolean;
  summary: { total: number; present: number; late: number; leave: number; absent: number; notIn: number };
  rows: {
    userId: string;
    name: string;
    title: string;
    office: string | null;
    status: AttendanceStatus | 'not_in';
    checkIn: string | null;
    checkOut: string | null;
    atOffice: boolean | null;
    leaveType?: string;
    note: string | null;
  }[];
}

const LEAVE_TONE: Record<LeaveStatus, 'neutral' | 'good' | 'bad' | 'accent' | 'primary'> = {
  pending: 'accent',
  pending_hr: 'accent',
  approved: 'good',
  declined: 'bad',
  cancelled: 'neutral',
};
const ATT_TONE: Record<string, 'neutral' | 'good' | 'bad' | 'accent' | 'primary'> = {
  present: 'good',
  field: 'good',
  late: 'accent',
  absent: 'bad',
  leave: 'primary',
  holiday: 'neutral',
  not_in: 'neutral',
};
const attLabel = (s: string) => translate(s === 'not_in' ? 'Not in yet' : ATTENDANCE_STATUS_LABELS[s as AttendanceStatus]);
const range = (a: string, b: string) => (a === b ? dateText(a, { month: 'short' }) : `${dateText(a, { month: 'short' })} – ${dateText(b, { month: 'short' })}`);
const refresh = (qc: ReturnType<typeof useQueryClient>) => ['people', 'today', 'notifications'].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));

// ---------------------------------------------------------------- check in (used on Today too)

/** The big check-in / check-out button. On "at the office" organisations it asks the phone for its location once. */
export function CheckInCard({ compact }: { compact?: boolean }) {
  const t = useTheme();
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({ queryKey: ['people', 'attendance', 'mine'], queryFn: () => api<{ data: MyAttendance }>('/people/attendance/mine').then((r) => r.data) });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const out = useMutation({
    mutationFn: () => api('/people/attendance/check-out', { body: {} }),
    onSuccess: () => {
      refresh(qc);
      toast('Checked out');
    },
    onError: (e: any) => setError(e.message),
  });
  const d = q.data;
  if (!d || !d.methods.some((m) => m === 'phone' || m === 'phone_location')) return null;
  const located = d.methods.includes('phone_location');
  const checkIn = async (field = false) => {
    setBusy(true);
    setError(null);
    try {
      let pos: { latitude?: number; longitude?: number; accuracy?: number } = {};
      if (located && !field) {
        const perm = await Location.requestForegroundPermissionsAsync();
        if (perm.status === 'granted') {
          const p = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
          pos = { latitude: p.coords.latitude, longitude: p.coords.longitude, accuracy: p.coords.accuracy ?? undefined };
        }
      }
      const r = await api<{ data: { status: string; atOffice: boolean | null } }>('/people/attendance/check-in', { body: { ...pos, field } });
      refresh(qc);
      toast(r.data.status === 'late' ? 'Checked in (late)' : r.data.status === 'field' ? 'Checked in for field work' : 'Checked in');
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  const r = d.record;
  return (
    <Card style={{ gap: 8 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <Txt v="h3">Attendance today</Txt>
        {r ? <Badge text={attLabel(r.status)} tone={ATT_TONE[r.status]} /> : <Badge text={tx('Starts {0}', d.workStart)} />}
      </View>
      <Banner text={error} />
      {r?.checkIn ? (
        <Txt v="muted">
          {tx('In at {0}', timeOf(r.checkIn))}
          {r.checkOut ? ` · ${tx('out at {0}', timeOf(r.checkOut))}` : ''}
          {r.atOffice === false ? ` · ${translate('outside the office')}` : ''}
        </Txt>
      ) : null}
      {!r?.checkIn ? (
        <View style={{ gap: 6 }}>
          <Button title="Check in" icon="log-in-outline" loading={busy} onPress={() => checkIn(false)} />
          {located && !compact ? <Button title="Check in for field work" variant="ghost" small onPress={() => checkIn(true)} /> : null}
          {located ? (
            <Txt v="small" color={t.c.muted}>
              Your location is used once, to see whether you are at your office. It is not stored.
            </Txt>
          ) : null}
        </View>
      ) : !r.checkOut ? (
        <Button title="Check out" icon="log-out-outline" variant="secondary" loading={out.isPending} onPress={() => out.mutate()} />
      ) : null}
    </Card>
  );
}

// ---------------------------------------------------------------- home

/** My leave and attendance; for managers, the team and what waits for them. */
export function PeopleHome({ navigation }: any) {
  const { me } = useAuth();
  const leave = useQuery({
    queryKey: ['people', 'leave', 'mine'],
    queryFn: () => api<{ data: { requests: LeaveReq[]; balances: Balance[]; manager: { name: string } | null } }>('/people/leave/mine').then((r) => r.data),
  });
  const inbox = useQuery({
    queryKey: ['people', 'leave', 'inbox'],
    queryFn: () => api<{ data: { items: LeaveReq[]; isHr: boolean } }>('/people/leave/inbox').then((r) => r.data),
  });
  const team = useQuery({ queryKey: ['people', 'day', todayISO()], queryFn: () => api<{ data: DayView }>('/people/attendance/day').then((r) => r.data) });
  const admin = me?.user.role === 'bank_admin';
  const isManager = (team.data?.summary.total ?? 0) > 0 || admin;
  // The yearly leave (the first with days that grow with service, or the first with days), and any type in use.
  const all = leave.data?.balances ?? [];
  const yearly = all.find((b) => b.entitled !== null);
  const tracked = all.filter((b) => b === yearly || b.used > 0 || b.waiting > 0);
  return (
    <Screen
      refreshControl={
        <RefreshControl
          refreshing={leave.isRefetching}
          onRefresh={() => {
            void leave.refetch();
            void inbox.refetch();
            void team.refetch();
          }}
        />
      }
    >
      {!admin ? <CheckInCard /> : null}

      {inbox.data?.items.length ? (
        <Section>
          <Row
            icon="checkmark-circle-outline"
            title={tx('Leave to approve ({0})', String(inbox.data.items.length))}
            chevron
            last
            onPress={() => navigation.navigate('LeaveInbox')}
          />
        </Section>
      ) : null}

      {isManager && team.data ? (
        <Card onPress={() => navigation.navigate('TeamDay')} style={{ gap: 6 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
            <Txt v="h3">{admin ? 'Everyone today' : 'My team today'}</Txt>
            <Txt v="small">{tx('{0} people', String(team.data.summary.total))}</Txt>
          </View>
          <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
            <Badge text={tx('{0} in', String(team.data.summary.present))} tone="good" />
            <Badge text={tx('{0} late', String(team.data.summary.late))} tone="accent" />
            <Badge text={tx('{0} on leave', String(team.data.summary.leave))} tone="primary" />
            <Badge text={tx('{0} absent', String(team.data.summary.absent))} tone="bad" />
            <Badge text={tx('{0} not in yet', String(team.data.summary.notIn))} />
          </View>
        </Card>
      ) : null}

      {!admin ? (
        <Section title="My leave">
          {tracked.map((b) => (
            <Row
              key={b.typeId}
              title={b.name}
              subtitle={tx('{0} used · {1} waiting', String(b.used), String(b.waiting))}
              right={<Txt v="h3">{tx('{0} days left', String(b.left))}</Txt>}
            />
          ))}
          <Row
            icon="add-circle-outline"
            title="Ask for leave"
            subtitle={leave.data?.manager ? tx('Goes to {0}', leave.data.manager.name) : undefined}
            chevron
            last
            onPress={() => navigation.navigate('LeaveForm')}
          />
        </Section>
      ) : null}
      {leave.data?.requests.length ? (
        <Section title="My requests">
          {leave.data.requests.slice(0, 8).map((r, i, a) => (
            <LeaveRow key={r.id} r={r} last={i === a.length - 1} />
          ))}
        </Section>
      ) : null}

      <Section title="More">
        {isManager ? <Row icon="people-outline" title="Employees" chevron onPress={() => navigation.navigate('Employees')} /> : null}
        {isManager ? <Row icon="calendar-number-outline" title="Monthly timesheet" chevron onPress={() => navigation.navigate('Timesheet')} /> : null}
        <Row icon="person-circle-outline" title="My profile" chevron last={!admin} onPress={() => navigation.navigate('EmployeeDetail', { id: me?.user.id })} />
        {admin ? <Row icon="options-outline" title="Leave and attendance settings" chevron last onPress={() => navigation.navigate('PeopleSettings')} /> : null}
      </Section>
    </Screen>
  );
}

function LeaveRow({ r, last, onPress }: { r: LeaveReq; last?: boolean; onPress?: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const cancel = useMutation({
    mutationFn: () => api(`/people/leave/${r.id}/cancel`, { body: {} }),
    onSuccess: () => {
      refresh(qc);
      toast('Cancelled');
    },
    onError: (e: any) => toast(e.message),
  });
  const canCancel = ['pending', 'pending_hr'].includes(r.status) || (r.status === 'approved' && r.startDate > todayISO());
  return (
    <Row
      title={`${r.type} · ${tx('{0} days', String(r.days))}`}
      subtitle={[range(r.startDate, r.endDate), r.decisionNote].filter(Boolean).join(' · ')}
      right={<Badge text={translate(LEAVE_STATUS_LABELS[r.status])} tone={LEAVE_TONE[r.status]} />}
      last={last}
      onPress={onPress ?? (canCancel ? () => cancel.mutate() : undefined)}
    />
  );
}

/** Ask for leave: type, first and last day. Working days are counted by the organisation's calendar. */
export function LeaveForm({ navigation }: any) {
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({
    queryKey: ['people', 'leave', 'mine'],
    queryFn: () => api<{ data: { balances: Balance[]; manager: { name: string } | null } }>('/people/leave/mine').then((r) => r.data),
  });
  const [typeId, setTypeId] = useState<string | null>(null);
  const [start, setStart] = useState<string | null>(null);
  const [end, setEnd] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const { err, setErr, bind } = useFormState();
  const b = q.data?.balances.find((x) => x.typeId === typeId);
  const submit = async () => {
    const fields: Record<string, string> = {};
    if (!typeId) fields.typeId = 'Choose a type of leave';
    if (!start) fields.startDate = 'Choose the first day';
    if (!end) fields.endDate = 'Choose the last day';
    if (Object.keys(fields).length) return setErr({ banner: '', fields });
    setBusy(true);
    try {
      const r = await api<{ data: { days: number; approver: string | null } }>('/people/leave', {
        body: { typeId, startDate: start, endDate: end, reason: reason.trim() || null },
      });
      refresh(qc);
      toast(r.data.approver ? tx('Sent to {0} ({1} working days)', r.data.approver, String(r.data.days)) : tx('Sent ({0} working days)', String(r.data.days)));
      navigation.goBack();
    } catch (e) {
      setErr(formErrors(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Screen footer={<Button title="Send request" onPress={submit} loading={busy} />}>
      <Banner text={err?.banner} />
      <Select
        label="Type of leave"
        value={typeId}
        options={(q.data?.balances ?? []).map((x) => ({
          value: x.typeId,
          label: x.name,
          sub: x.left !== null ? tx('{0} days left', String(x.left)) : undefined,
        }))}
        onChange={bind('typeId', setTypeId)}
        error={err?.fields.typeId}
      />
      {b?.needsDocument ? <Txt v="small">Bring a supporting document (for example a doctor’s certificate) to HR.</Txt> : null}
      <DateField
        label="First day"
        value={start}
        onChange={(v) => {
          bind('startDate', setStart)(v);
          if (!end || end < v) setEnd(v);
        }}
        error={err?.fields.startDate}
      />
      <DateField label="Last day" value={end} onChange={bind('endDate', setEnd)} error={err?.fields.endDate} />
      <MoreDetails>
        <Field label="Reason" value={reason} onChangeText={setReason} optional multiline />
      </MoreDetails>
      {q.data?.manager ? <Txt v="small">{tx('Your manager {0} is told and decides.', q.data.manager.name)}</Txt> : null}
    </Screen>
  );
}

/** Leave waiting for me (as manager, or as HR). */
export function LeaveInbox() {
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({
    queryKey: ['people', 'leave', 'inbox'],
    queryFn: () => api<{ data: { items: LeaveReq[]; isHr: boolean } }>('/people/leave/inbox').then((r) => r.data),
  });
  const [open, setOpen] = useState<LeaveReq | null>(null);
  const [note, setNote] = useState('');
  const decide = useMutation({
    mutationFn: (approve: boolean) => api(`/people/leave/${open!.id}/decide`, { body: { approve, note: note.trim() || null } }),
    onSuccess: (_r, approve) => {
      refresh(qc);
      setOpen(null);
      setNote('');
      toast(approve ? 'Approved' : 'Declined');
    },
    onError: (e: any) => toast(e.message),
  });
  const items = q.data?.items ?? [];
  return (
    <Screen refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} />}>
      {items.length ? (
        <Section>
          {items.map((r, i) => (
            <Row
              key={r.id}
              title={`${r.name} · ${r.type}`}
              subtitle={`${range(r.startDate, r.endDate)} · ${tx('{0} days', String(r.days))}${r.asHr ? ` · ${translate('approved by the manager')}` : ''}`}
              chevron
              last={i === items.length - 1}
              onPress={() => setOpen(r)}
            />
          ))}
        </Section>
      ) : q.isLoading ? null : (
        <EmptyState icon="checkmark-done-outline" title="Nothing to approve" body="Leave requests from your team appear here." />
      )}
      <Sheet visible={!!open} onClose={() => setOpen(null)} title={open?.name ?? ''}>
        {open ? (
          <View style={{ padding: 16, gap: 10 }}>
            <Txt v="muted">{[open.title, open.office].filter(Boolean).join(' · ')}</Txt>
            <Txt v="h3">{`${open.type}: ${range(open.startDate, open.endDate)} (${tx('{0} days', String(open.days))})`}</Txt>
            {open.reason ? <Txt>{open.reason}</Txt> : null}
            {open.leftBefore !== null && open.leftBefore !== undefined ? (
              <Txt v="small">{tx('{0} days left before this request', String(open.leftBefore))}</Txt>
            ) : null}
            <Field label="Note" value={note} onChangeText={setNote} optional placeholder="Shown to the person" />
            <Button title={open.asHr ? 'Confirm (HR)' : 'Approve'} icon="checkmark" loading={decide.isPending} onPress={() => decide.mutate(true)} />
            <Button title="Decline" variant="danger" onPress={() => decide.mutate(false)} />
          </View>
        ) : null}
      </Sheet>
    </Screen>
  );
}

// ---------------------------------------------------------------- team attendance

/** Who of my team is in, late, away or not in yet. The supervisor can mark people. */
export function TeamDay() {
  const qc = useQueryClient();
  const toast = useToast();
  const [date, setDate] = useState(todayISO());
  const q = useQuery({ queryKey: ['people', 'day', date], queryFn: () => api<{ data: DayView }>(`/people/attendance/day?date=${date}`).then((r) => r.data) });
  const [open, setOpen] = useState<DayView['rows'][number] | null>(null);
  const [note, setNote] = useState('');
  const mark = useMutation({
    mutationFn: (status: AttendanceStatus) =>
      api('/people/attendance/mark', { method: 'PUT', body: { userId: open!.userId, date, status, note: note.trim() || null } }),
    onSuccess: () => {
      refresh(qc);
      setOpen(null);
      setNote('');
      toast('Saved');
    },
    onError: (e: any) => toast(e.message),
  });
  const d = q.data;
  return (
    <Screen refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} />}>
      <DateField label="Day" value={date} onChange={setDate} />
      {d && !d.isWorkDay ? <Banner text={translate('This is not a working day.')} /> : null}
      {d ? (
        <Section>
          {d.rows.map((r, i) => (
            <Row
              key={r.userId}
              title={r.name}
              subtitle={[
                r.title,
                r.checkIn ? tx('in {0}', timeOf(r.checkIn)) : null,
                r.checkOut ? tx('out {0}', timeOf(r.checkOut)) : null,
                r.atOffice === false ? translate('outside the office') : null,
                r.leaveType ?? null,
                r.note,
              ]
                .filter(Boolean)
                .join(' · ')}
              right={<Badge text={attLabel(r.status)} tone={ATT_TONE[r.status]} />}
              last={i === d.rows.length - 1}
              onPress={d.canMark ? () => setOpen(r) : undefined}
            />
          ))}
          {!d.rows.length ? <Row title="Nobody in your team" last /> : null}
        </Section>
      ) : null}
      {d?.canMark ? (
        <Txt v="small" center>
          Tap a person to mark them.
        </Txt>
      ) : null}
      <Sheet visible={!!open} onClose={() => setOpen(null)} title={open?.name ?? ''}>
        <View style={{ padding: 16, gap: 10 }}>
          <Field label="Note" value={note} onChangeText={setNote} optional />
          <Chips
            options={(['present', 'late', 'absent', 'field', 'leave'] as AttendanceStatus[]).map((s) => ({
              value: s,
              label: translate(ATTENDANCE_STATUS_LABELS[s]),
            }))}
            value=""
            onChange={(v) => mark.mutate(v as AttendanceStatus)}
          />
        </View>
      </Sheet>
    </Screen>
  );
}

/** One month per person: present, late, on leave, absent. Download as Excel. */
export function Timesheet() {
  const toast = useToast();
  const [month, setMonth] = useState(todayISO().slice(0, 7));
  const months = [0, 1, 2].map((n) => {
    const d = new Date(`${todayISO().slice(0, 7)}-15T12:00:00Z`);
    d.setUTCMonth(d.getUTCMonth() - n);
    return d.toISOString().slice(0, 7);
  });
  const q = useQuery({
    queryKey: ['people', 'month', month],
    queryFn: () =>
      api<{
        data: {
          workDays: number;
          rows: { userId: string; name: string; title: string; present: number; late: number; leave: number; absent: number; noRecord: number }[];
        };
      }>(`/people/attendance/month?month=${month}`).then((r) => r.data),
  });
  return (
    <Screen
      footer={
        <Button
          title="Download Excel"
          icon="download-outline"
          variant="secondary"
          onPress={() =>
            openFetchedUrl(async () => (await api<{ data: { url: string } }>('/people/attendance/timesheet-link', { body: { month } })).data.url).catch((e) =>
              toast(e.message),
            )
          }
        />
      }
    >
      <Chips
        options={months.map((m) => ({
          value: m,
          label: new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${m}-15T12:00:00Z`)),
        }))}
        value={month}
        onChange={setMonth}
      />
      {q.data ? <Txt v="small">{tx('{0} working days so far', String(q.data.workDays))}</Txt> : null}
      <Section>
        {(q.data?.rows ?? []).map((r, i, a) => (
          <Row
            key={r.userId}
            title={r.name}
            subtitle={[
              tx('{0} present · {1} late · {2} on leave · {3} absent', String(r.present), String(r.late), String(r.leave), String(r.absent)),
              r.noRecord ? tx('{0} days with no record', String(r.noRecord)) : null,
            ]
              .filter(Boolean)
              .join(' · ')}
            last={i === a.length - 1}
          />
        ))}
      </Section>
    </Screen>
  );
}

// ---------------------------------------------------------------- employees

interface Emp {
  id: string;
  name: string;
  title: string;
  office: string | null;
  managerId: string | null;
  managerName: string | null;
  managerTitle: string | null;
  managerSetByHand: boolean;
  email: string | null;
  phone: string | null;
  employeeNo?: string | null;
  startDate?: string | null;
  workPhone?: string | null;
  emergencyName?: string | null;
  emergencyPhone?: string | null;
  note?: string | null;
  canEdit?: boolean;
  canEditOwn?: boolean;
}

export function EmployeesScreen({ navigation }: any) {
  const [q, setQ] = useState('');
  const list = useQuery({ queryKey: ['people', 'list'], queryFn: () => api<{ items: Emp[] }>('/people').then((r) => r.items) });
  const text = q.trim().toLowerCase();
  const items = (list.data ?? []).filter((p) => !text || `${p.name} ${p.title} ${p.office ?? ''}`.toLowerCase().includes(text));
  return (
    <Screen refreshControl={<RefreshControl refreshing={list.isRefetching} onRefresh={() => void list.refetch()} />}>
      <Field label="Search" value={q} onChangeText={setQ} placeholder="Name, position or office" />
      <Section>
        {items.map((p, i) => (
          <Row
            key={p.id}
            icon="person-circle-outline"
            title={p.name}
            subtitle={[p.title, p.office].filter(Boolean).join(' · ')}
            chevron
            last={i === items.length - 1}
            onPress={() => navigation.navigate('EmployeeDetail', { id: p.id })}
          />
        ))}
        {!items.length && !list.isLoading ? <Row title="Nobody found" last /> : null}
      </Section>
    </Screen>
  );
}

export function EmployeeDetail({ route }: any) {
  const id: string = route.params.id;
  const qc = useQueryClient();
  const toast = useToast();
  const { me } = useAuth();
  const q = useQuery({ queryKey: ['people', 'one', id], queryFn: () => api<{ data: Emp }>(`/people/${id}`).then((r) => r.data) });
  const lv = useQuery({
    queryKey: ['people', 'one-leave', id],
    queryFn: () => api<{ data: { balances: Balance[]; requests: LeaveReq[] } }>(`/people/${id}/leave`).then((r) => r.data),
    enabled: !!q.data,
  });
  const all = useQuery({ queryKey: ['people', 'list'], queryFn: () => api<{ items: Emp[] }>('/people').then((r) => r.items), enabled: !!q.data?.canEdit });
  const [edit, setEdit] = useState<Partial<Emp> | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const p = q.data;
  if (!p) return <Screen>{q.error ? <Banner text={(q.error as any).message} /> : null}</Screen>;
  const save = async () => {
    setErr(null);
    try {
      const body = p.canEdit
        ? {
            employeeNo: edit?.employeeNo ?? null,
            startDate: edit?.startDate ?? null,
            managerId: edit?.managerId ?? null,
            workPhone: edit?.workPhone ?? null,
            emergencyName: edit?.emergencyName ?? null,
            emergencyPhone: edit?.emergencyPhone ?? null,
            note: edit?.note ?? null,
          }
        : { workPhone: edit?.workPhone ?? null, emergencyName: edit?.emergencyName ?? null, emergencyPhone: edit?.emergencyPhone ?? null };
      await api(`/people/${id}`, { method: 'PATCH', body });
      qc.invalidateQueries({ queryKey: ['people'] });
      setEdit(null);
      toast('Saved');
    } catch (e) {
      setErr(formErrors(e).banner || (e as any).message);
    }
  };
  const canEdit = p.canEdit || p.canEditOwn;
  return (
    <Screen>
      <Card style={{ gap: 4 }}>
        <Txt v="title">{p.name}</Txt>
        <Txt v="muted">{[p.title, p.office].filter(Boolean).join(' · ')}</Txt>
        {p.managerName ? <Txt v="small">{tx('Reports to {0}', `${p.managerName} (${p.managerTitle})`)}</Txt> : null}
      </Card>
      <Section title="Details">
        {p.employeeNo !== undefined ? <Row title="Employee number" subtitle={p.employeeNo ?? '—'} /> : null}
        {p.startDate !== undefined ? <Row title="Started" subtitle={p.startDate ? dateText(p.startDate) : '—'} /> : null}
        <Row title="Phone" subtitle={p.workPhone ?? p.phone ?? '—'} />
        <Row title="Email" subtitle={p.email ?? '—'} />
        {p.emergencyName !== undefined ? (
          <Row title="Emergency contact" subtitle={[p.emergencyName, p.emergencyPhone].filter(Boolean).join(' · ') || '—'} last />
        ) : (
          <Row title=" " last />
        )}
      </Section>
      {lv.data?.balances.filter((b) => b.entitled !== null).length ? (
        <Section title="Leave this year">
          {lv.data.balances
            .filter((b) => b.entitled !== null)
            .map((b, i, a) => (
              <Row
                key={b.typeId}
                title={b.name}
                subtitle={tx('{0} used · {1} waiting', String(b.used), String(b.waiting))}
                right={<Txt v="h3">{tx('{0} days left', String(b.left))}</Txt>}
                last={i === a.length - 1}
              />
            ))}
        </Section>
      ) : null}
      {canEdit ? (
        <Button title={p.canEdit ? 'Edit details' : 'Edit my phone and emergency contact'} variant="secondary" onPress={() => setEdit({ ...p })} />
      ) : null}
      <Sheet visible={!!edit} onClose={() => setEdit(null)} title="Edit">
        {edit ? (
          <View style={{ padding: 16, gap: 10 }}>
            <Banner text={err} />
            {p.canEdit ? (
              <>
                <Field
                  label="Employee number"
                  value={edit.employeeNo ?? ''}
                  onChangeText={(v) => setEdit({ ...edit, employeeNo: v })}
                  optional
                  autoCapitalize="characters"
                />
                <DateField label="Start date" value={edit.startDate ?? null} onChange={(v) => setEdit({ ...edit, startDate: v })} optional />
                <Select
                  label="Reports to"
                  optional
                  value={edit.managerSetByHand ? (edit.managerId ?? null) : null}
                  options={(all.data ?? []).filter((x) => x.id !== id).map((x) => ({ value: x.id, label: `${x.name} · ${x.title}` }))}
                  onChange={(v) => setEdit({ ...edit, managerId: v, managerSetByHand: !!v })}
                />
                <Txt v="small">{tx('Leave empty to use the head of the office: {0}', p.managerSetByHand ? '' : (p.managerName ?? '—'))}</Txt>
              </>
            ) : null}
            <Field label="Work phone" value={edit.workPhone ?? ''} onChangeText={(v) => setEdit({ ...edit, workPhone: v })} optional keyboardType="phone-pad" />
            <Field label="Emergency contact name" value={edit.emergencyName ?? ''} onChangeText={(v) => setEdit({ ...edit, emergencyName: v })} optional />
            <Field
              label="Emergency contact phone"
              value={edit.emergencyPhone ?? ''}
              onChangeText={(v) => setEdit({ ...edit, emergencyPhone: v })}
              optional
              keyboardType="phone-pad"
            />
            {p.canEdit ? <Field label="HR note" value={edit.note ?? ''} onChangeText={(v) => setEdit({ ...edit, note: v })} optional multiline /> : null}
            <Button title="Save" onPress={save} />
          </View>
        ) : null}
      </Sheet>
      {me?.user.id === id ? (
        <Txt v="small" center>
          Your manager and HR can see these details. Others cannot, unless your organisation chose otherwise.
        </Txt>
      ) : null}
    </Screen>
  );
}
