import React, { useLayoutEffect, useState } from 'react';
import { RefreshControl, View } from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { STAFF_ACTION_LABELS, STAFF_ACTIONS, STAFF_STATUS_LABELS, STAFF_STATUSES, STAFF_TYPE_LABELS, STAFF_TYPES } from '@blp/shared';
import { api } from '../../models/api';
import type { StaffRecord, StaffSummary } from '../../models/types';
import { friendlyDate, todayISO } from '../../utils/dates';
import { useTheme } from '../../theme/theme';
import { DateField } from '../../components/DateTime';
import {
  Badge,
  Banner,
  Button,
  Card,
  Chips,
  EmptyState,
  Field,
  Loading,
  MoreDetails,
  Screen,
  Select,
  Txt,
  formErrors,
  useFormState,
  useToast,
} from '../../components/index';

const typeTone = (t: StaffRecord['type']) => (t === 'good_work' ? 'good' : t === 'mistake' || t === 'warning' ? 'bad' : 'neutral');

/** The leader's private notebook about people. Only the author ever sees it. */
export function StaffScreen({ navigation }: any) {
  const t = useTheme();
  const q = useQuery({ queryKey: ['staff'], queryFn: () => api<{ items: StaffSummary[] }>('/staff').then((r) => r.items) });
  return (
    <Screen
      refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} />}
      footer={<Button title="Record something" icon="add" onPress={() => navigation.navigate('StaffRecordForm', {})} />}
    >
      <Banner tone="info" text="Private: only you can see these records. Not your manager, not the person, not the Bank Admin." />
      {q.data?.length ? (
        q.data.map((e) => (
          <Card
            key={e.key}
            onPress={() => navigation.navigate('StaffPerson', { employeeUserId: e.employeeUserId, employeeName: e.employeeName })}
            style={{ gap: 6 }}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Txt v="h3" style={{ flex: 1 }}>
                {e.employeeName}
              </Txt>
              {e.followUpDue ? <Badge text="Follow up" tone="accent" /> : null}
            </View>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
              {STAFF_TYPES.filter((ty) => e.counts[ty]).map((ty) => (
                <Badge key={ty} text={`${STAFF_TYPE_LABELS[ty]} ${e.counts[ty]}`} tone={typeTone(ty) as any} />
              ))}
              {e.warnings ? <Badge text={`${e.warnings} warning${e.warnings === 1 ? '' : 's'} given`} tone="bad" /> : null}
            </View>
            <Txt v="small" color={t.c.muted}>
              Last: {friendlyDate(e.lastDate)}
            </Txt>
          </Card>
        ))
      ) : q.isLoading ? null : (
        <EmptyState
          icon="people-outline"
          title="No records yet"
          body="Write down mistakes, good work and warnings as they happen, so decisions rest on facts and dates."
        />
      )}
    </Screen>
  );
}

export function StaffPerson({ navigation, route }: any) {
  const t = useTheme();
  const { employeeUserId, employeeName } = route.params;
  useLayoutEffect(() => navigation.setOptions({ title: employeeName }), [navigation, employeeName]);
  const q = useQuery({
    queryKey: ['staffRecords', employeeUserId ?? employeeName],
    queryFn: () =>
      api<{ items: StaffRecord[] }>(
        `/staff/records?${employeeUserId ? `employeeUserId=${employeeUserId}` : `employeeName=${encodeURIComponent(employeeName)}`}`,
      ).then((r) => r.items),
  });
  if (!q.data) return <Loading />;
  return (
    <Screen footer={<Button title="Add a record" icon="add" onPress={() => navigation.navigate('StaffRecordForm', { employeeUserId, employeeName })} />}>
      {q.data.map((r) => (
        <Card
          key={r.id}
          onPress={() => navigation.navigate('StaffRecordForm', { record: r })}
          style={{ gap: 6, borderLeftWidth: 4, borderLeftColor: r.type === 'good_work' ? t.c.success : r.type === 'note' ? t.c.border : t.c.danger }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Txt v="small" style={{ flex: 1 }}>
              {friendlyDate(r.eventDate)}
            </Txt>
            <Badge text={STAFF_TYPE_LABELS[r.type]} tone={typeTone(r.type) as any} />
          </View>
          <Txt>{r.whatHappened}</Txt>
          {r.actionTaken || r.followUpDate ? (
            <Txt v="small">
              {r.actionTaken ? STAFF_ACTION_LABELS[r.actionTaken] : ''}
              {r.actionTaken && r.followUpDate ? ' · ' : ''}
              {r.followUpDate ? `follow up ${friendlyDate(r.followUpDate)}` : ''}
              {r.status !== 'open' ? ` · ${STAFF_STATUS_LABELS[r.status]}` : ''}
            </Txt>
          ) : null}
        </Card>
      ))}
    </Screen>
  );
}

/** Mandatory: who, what kind, what happened. Action, follow-up and status are optional. */
export function StaffRecordForm({ navigation, route }: any) {
  const editing: StaffRecord | undefined = route.params?.record;
  const qc = useQueryClient();
  const toast = useToast();
  const people = useQuery({
    queryKey: ['staffPeople'],
    queryFn: () => api<{ items: { id: string; fullName: string; unitName: string | null }[] }>('/staff/people').then((r) => r.items),
  });
  const [personId, setPersonId] = useState<string>(editing?.employeeUserId ?? route.params?.employeeUserId ?? (route.params?.employeeName ? '__other' : ''));
  const [otherName, setOtherName] = useState(
    editing && !editing.employeeUserId ? editing.employeeName : route.params?.employeeUserId ? '' : (route.params?.employeeName ?? ''),
  );
  const [type, setType] = useState<StaffRecord['type']>(editing?.type ?? 'mistake');
  const [what, setWhat] = useState(editing?.whatHappened ?? '');
  const [date, setDate] = useState<string | null>(editing?.eventDate ?? todayISO());
  const [action, setAction] = useState<string>(editing?.actionTaken ?? '__none');
  const [follow, setFollow] = useState<string | null>(editing?.followUpDate ?? null);
  const [status, setStatus] = useState<StaffRecord['status']>(editing?.status ?? 'open');
  const [busy, setBusy] = useState(false);
  const { err, setErr, bind } = useFormState();
  const save = async () => {
    const fields: Record<string, string> = {};
    if (!editing && !personId) fields.employeeUserId = 'Choose the person';
    if (!editing && personId === '__other' && otherName.trim().length < 2) fields.employeeName = 'Write the name';
    if (what.trim().length < 3) fields.whatHappened = 'Write what happened';
    if (Object.keys(fields).length) return setErr({ banner: '', fields });
    setBusy(true);
    try {
      const body: any = {
        type,
        whatHappened: what.trim(),
        eventDate: date ?? undefined,
        actionTaken: action === '__none' ? null : action,
        followUpDate: follow,
        status,
      };
      if (editing) await api(`/staff/records/${editing.id}`, { method: 'PATCH', body });
      else await api('/staff/records', { body: { ...body, ...(personId === '__other' ? { employeeName: otherName.trim() } : { employeeUserId: personId }) } });
      ['staff', 'staffRecords', 'today'].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
      toast('Saved privately');
      navigation.goBack();
    } catch (e) {
      setErr(formErrors(e));
    } finally {
      setBusy(false);
    }
  };
  const remove = async () => {
    await api(`/staff/records/${editing!.id}`, { method: 'DELETE' }).catch(() => null);
    ['staff', 'staffRecords', 'today'].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
    navigation.goBack();
  };
  return (
    <Screen footer={<Button title="Save" onPress={save} loading={busy} />}>
      <Banner text={err?.banner} />
      {editing ? (
        <Txt v="h3">{editing.employeeName}</Txt>
      ) : (
        <>
          <Select
            label="Employee"
            value={personId}
            onChange={bind('employeeUserId', setPersonId)}
            options={[
              ...(people.data ?? []).map((p) => ({ value: p.id, label: p.fullName, sub: p.unitName ?? undefined })),
              { value: '__other', label: 'Someone without an app account', sub: 'Type the name' },
            ]}
            error={err?.fields.employeeUserId}
          />
          {personId === '__other' ? (
            <Field label="Name" value={otherName} onChangeText={bind('employeeName', setOtherName)} autoCapitalize="words" error={err?.fields.employeeName} />
          ) : null}
        </>
      )}
      <Chips value={type} onChange={setType} options={STAFF_TYPES.map((x) => ({ value: x, label: STAFF_TYPE_LABELS[x] }))} />
      <Field label="What happened" value={what} onChangeText={bind('whatHappened', setWhat)} multiline error={err?.fields.whatHappened} />
      <MoreDetails>
        <DateField label="Date" value={date} onChange={setDate} />
        <Select
          label="Action taken"
          optional
          value={action}
          onChange={setAction}
          options={[{ value: '__none', label: 'None yet' }, ...STAFF_ACTIONS.map((a) => ({ value: a, label: STAFF_ACTION_LABELS[a] }))]}
        />
        <DateField label="Follow up on" value={follow} onChange={setFollow} optional />
        {editing ? <Chips value={status} onChange={setStatus} options={STAFF_STATUSES.map((s) => ({ value: s, label: STAFF_STATUS_LABELS[s] }))} /> : null}
      </MoreDetails>
      {editing ? <Button title="Delete record" variant="ghost" onPress={remove} /> : null}
    </Screen>
  );
}
