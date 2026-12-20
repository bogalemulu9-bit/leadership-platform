import React, { useState } from 'react';
import { RefreshControl, View } from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../models/api';
import type { Visit } from '../../models/types';
import { useAuth } from '../../controllers/AuthContext';
import { friendlyDate, todayISO } from '../../utils/dates';
import { useTheme } from '../../theme/theme';
import { Badge, Banner, Button, Card, Chips, EmptyState, Field, MoreDetails, Screen, Txt, formErrors, useFormState } from '../../components/index';
import { DateField } from '../../components/DateTime';
import { BranchSelect, pctColor } from './common';

export function VisitsScreen({ navigation, route }: any) {
  const t = useTheme();
  const { me } = useAuth();
  const [status, setStatus] = useState<'planned' | 'completed'>('planned');
  const unitId: string | undefined = route.params?.unitId;
  const q = useQuery({
    queryKey: ['visits', status, unitId],
    queryFn: () => api<{ items: Visit[] }>(`/visits?status=${status}${unitId ? `&unitId=${unitId}` : ''}`).then((r) => r.items),
  });
  const canVisit = !!me?.permissions.includes('visits.use');
  return (
    <Screen
      refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} />}
      footer={canVisit ? <Button title="Plan a visit" icon="add" onPress={() => navigation.navigate('VisitForm', { unitId })} /> : undefined}
    >
      <Chips
        value={status}
        onChange={setStatus}
        options={[
          { value: 'planned', label: 'Planned' },
          { value: 'completed', label: 'Done' },
        ]}
      />
      {q.data?.length ? (
        q.data.map((v) => (
          <Card key={v.id} onPress={() => navigation.navigate('VisitDetail', { id: v.id })} style={{ gap: 6 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Txt v="h3" style={{ flex: 1 }}>
                {v.unitName}
              </Txt>
              {v.status === 'completed' ? (
                <Txt v="h2" color={pctColor(t, v.score)}>
                  {v.score ?? '–'}%
                </Txt>
              ) : v.late ? (
                <Badge text="Late" tone="bad" />
              ) : null}
            </View>
            <Txt v="muted">
              {v.status === 'completed' ? `Done ${friendlyDate((v as any).completedAt?.slice(0, 10))}` : friendlyDate(v.plannedDate)} ·{' '}
              {v.visitorId === me?.user.id ? 'You' : v.visitorName}
              {v.issues ? ` · ${v.issues} issue${v.issues === 1 ? '' : 's'}` : ''}
            </Txt>
          </Card>
        ))
      ) : q.isLoading ? null : (
        <EmptyState
          icon="clipboard-outline"
          title={status === 'planned' ? 'No visits planned' : 'No visits done yet'}
          body="Plan a visit, then tick the checklist at the branch: OK, Issue or N/A."
        />
      )}
    </Screen>
  );
}

export function VisitForm({ navigation, route }: any) {
  const [unitId, setUnitId] = useState<string | null>(route.params?.unitId ?? null);
  const [date, setDate] = useState<string | null>(todayISO());
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const { err, setErr, bind } = useFormState();
  const qc = useQueryClient();
  const save = async () => {
    const fields: Record<string, string> = {};
    if (!unitId) fields.orgUnitId = 'Choose the branch';
    if (!date) fields.plannedDate = 'Choose the date';
    if (Object.keys(fields).length) return setErr({ banner: '', fields });
    setBusy(true);
    try {
      const r = await api<{ data: { id: string } }>('/visits', { body: { orgUnitId: unitId, plannedDate: date, note: note.trim() || null } });
      ['visits', 'today', 'branch'].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
      navigation.replace('VisitDetail', { id: r.data.id });
    } catch (e) {
      setErr(formErrors(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Screen footer={<Button title="Plan visit" onPress={save} loading={busy} />}>
      <Banner text={err?.banner} />
      <BranchSelect value={unitId} onChange={bind('orgUnitId', setUnitId)} error={err?.fields.orgUnitId} />
      <DateField label="Date" value={date} onChange={bind('plannedDate', setDate)} error={err?.fields.plannedDate} />
      <MoreDetails>
        <Field label="Purpose" value={note} onChangeText={setNote} optional multiline />
      </MoreDetails>
    </Screen>
  );
}
