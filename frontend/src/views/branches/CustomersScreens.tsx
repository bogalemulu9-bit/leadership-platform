import { tx } from '../../i18n/index';
import React, { useState } from 'react';
import { Linking, RefreshControl, View } from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CUSTOMER_RELATIONSHIPS, RELATIONSHIP_LABELS } from '@blp/shared';
import { api } from '../../models/api';
import type { KeyCustomer } from '../../models/types';
import { friendlyDate } from '../../utils/dates';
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
  IconButton,
  MoreDetails,
  Screen,
  Sheet,
  Txt,
  formErrors,
  useFormState,
  useToast,
} from '../../components/index';
import { BranchSelect } from './common';

export function CustomersScreen({ navigation, route }: any) {
  const t = useTheme();
  const toast = useToast();
  const qc = useQueryClient();
  const unitId: string | undefined = route.params?.unitId;
  const [box, setBox] = useState<'all' | 'due'>('all');
  const [called, setCalled] = useState<KeyCustomer | null>(null);
  const [days, setDays] = useState<'7' | '14' | '30' | '90'>('30');
  const [note, setNote] = useState('');
  const q = useQuery({
    queryKey: ['customers', box, unitId],
    queryFn: () => api<{ items: KeyCustomer[] }>(`/customers?${box === 'due' ? 'due=1&' : ''}${unitId ? `unitId=${unitId}` : ''}`).then((r) => r.items),
  });
  const logCall = async () => {
    try {
      await api(`/customers/${called!.id}/contacted`, { body: { nextInDays: Number(days), ...(note.trim() ? { note: note.trim() } : {}) } });
      ['customers', 'today'].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
      toast(`Next contact in ${days} days`);
      setCalled(null);
      setNote('');
    } catch (e: any) {
      toast(e.message);
    }
  };
  return (
    <Screen
      refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} />}
      footer={<Button title="Add key customer" icon="add" onPress={() => navigation.navigate('CustomerForm', { unitId })} />}
    >
      <Chips
        value={box}
        onChange={setBox}
        options={[
          { value: 'all', label: 'All' },
          { value: 'due', label: 'To contact' },
        ]}
      />
      {q.data?.length ? (
        q.data.map((c) => (
          <Card key={c.id} onPress={() => navigation.navigate('CustomerForm', { customer: c })} style={{ gap: 6 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <View style={{ flex: 1, gap: 2 }}>
                <Txt v="h3">{c.name}</Txt>
                <Txt v="small">
                  {c.unitName}
                  {c.relationship ? ` · ${RELATIONSHIP_LABELS[c.relationship]}` : ''}
                </Txt>
              </View>
              {c.phone ? (
                <IconButton name="call-outline" label={tx('Call {0}', c.name)} onPress={() => Linking.openURL(`tel:${c.phone!.replace(/[^+0-9]/g, '')}`)} />
              ) : null}
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Txt v="small" style={{ flex: 1 }} color={c.contactDue ? t.c.danger : undefined}>
                {c.nextContactDate ? `Next contact ${friendlyDate(c.nextContactDate)}` : 'No next contact set'}
                {c.lastContactDate ? ` · last ${friendlyDate(c.lastContactDate)}` : ''}
              </Txt>
              {c.contactDue ? <Badge text="Due" tone="bad" /> : null}
            </View>
            <Button title="I contacted them" small variant="secondary" icon="checkmark" onPress={() => setCalled(c)} />
          </Card>
        ))
      ) : q.isLoading ? null : (
        <EmptyState
          icon="star-outline"
          title={box === 'due' ? 'Nobody to contact now' : 'No key customers yet'}
          body="Keep the region's biggest depositors and borrowers close. No account numbers: name, phone and a note."
        />
      )}
      <Sheet visible={!!called} onClose={() => setCalled(null)} title={called ? `Contacted ${called.name}` : ''}>
        <View style={{ padding: 16, paddingBottom: 28, gap: 12 }}>
          <Txt v="label">Contact again in</Txt>
          <Chips
            value={days}
            onChange={setDays}
            options={[
              { value: '7', label: '1 week' },
              { value: '14', label: '2 weeks' },
              { value: '30', label: '1 month' },
              { value: '90', label: '3 months' },
            ]}
          />
          <Field label="Note" value={note} onChangeText={setNote} optional multiline placeholder="What was discussed" />
          <Button title="Save" onPress={logCall} />
        </View>
      </Sheet>
    </Screen>
  );
}

export function CustomerForm({ navigation, route }: any) {
  const editing: KeyCustomer | undefined = route.params?.customer;
  const qc = useQueryClient();
  const toast = useToast();
  const [unitId, setUnitId] = useState<string | null>(editing?.orgUnitId ?? route.params?.unitId ?? null);
  const [name, setName] = useState(editing?.name ?? '');
  const [phone, setPhone] = useState(editing?.phone ?? '');
  const [rel, setRel] = useState<string>(editing?.relationship ?? 'depositor');
  const [next, setNext] = useState<string | null>(editing?.nextContactDate ?? null);
  const [note, setNote] = useState(editing?.note ?? '');
  const [busy, setBusy] = useState(false);
  const { err, setErr, bind } = useFormState();
  const save = async () => {
    const fields: Record<string, string> = {};
    if (!unitId) fields.orgUnitId = 'Choose the branch';
    if (name.trim().length < 2) fields.name = 'Write the customer name';
    if (Object.keys(fields).length) return setErr({ banner: '', fields });
    setBusy(true);
    try {
      const body = { orgUnitId: unitId, name: name.trim(), phone: phone.trim() || null, relationship: rel, nextContactDate: next, note: note.trim() || null };
      if (editing) await api(`/customers/${editing.id}`, { method: 'PATCH', body });
      else await api('/customers', { body });
      ['customers', 'today', 'branch'].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
      toast('Saved');
      navigation.goBack();
    } catch (e) {
      setErr(formErrors(e));
    } finally {
      setBusy(false);
    }
  };
  const remove = async () => {
    await api(`/customers/${editing!.id}`, { method: 'DELETE' }).catch(() => null);
    ['customers', 'today'].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
    navigation.goBack();
  };
  return (
    <Screen footer={<Button title={editing ? 'Save' : 'Add customer'} onPress={save} loading={busy} />}>
      <Banner text={err?.banner} />
      <Field
        label="Customer name"
        value={name}
        onChangeText={bind('name', setName)}
        autoCapitalize="words"
        error={err?.fields.name}
        hint="Name only. Never account numbers."
      />
      <BranchSelect value={unitId} onChange={bind('orgUnitId', setUnitId)} error={err?.fields.orgUnitId} />
      <MoreDetails>
        <Field label="Phone" value={phone} onChangeText={bind('phone', setPhone)} optional keyboardType="phone-pad" error={err?.fields.phone} />
        <Txt v="label">Relationship</Txt>
        <Chips value={rel} onChange={setRel} options={CUSTOMER_RELATIONSHIPS.map((r) => ({ value: r, label: RELATIONSHIP_LABELS[r] }))} />
        <DateField label="Next contact" value={next} onChange={setNext} optional />
        <Field label="Note" value={note} onChangeText={setNote} optional multiline error={err?.fields.note} />
      </MoreDetails>
      {editing ? <Button title="Remove from key customers" variant="ghost" onPress={remove} /> : null}
    </Screen>
  );
}
