import { dateTimeText } from '../../utils/dates';
import { translate } from '../../i18n/index';
import React, { useState } from 'react';
import { View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../models/api';
import type { AdminUser } from '../../models/types';
import { useAuth } from '../../controllers/AuthContext';
import { useTheme } from '../../theme/theme';
import { Avatar, Badge, Button, Card, Icon, Loading, Row, Screen, Section, Sheet, Txt, useToast } from '../../components/index';
import { TempPasswordSheet } from '../../components/TempPassword';

const CAN_HAVE_ASSISTANT = ['regional_director', 'area_manager', 'branch_manager'];

export function UserDetail({ navigation, route }: any) {
  const t = useTheme();
  const qc = useQueryClient();
  const toast = useToast();
  const { me } = useAuth();
  const id: string = route.params.id;
  const q = useQuery({ queryKey: ['user', id], queryFn: () => api<{ data: AdminUser }>(`/admin/users/${id}`).then((r) => r.data) });
  const assistants = useQuery({
    queryKey: ['assistants', id],
    enabled: !!q.data && CAN_HAVE_ASSISTANT.includes(q.data.roleKey),
    queryFn: () => api<{ items: { id: string; fullName: string }[] }>(`/admin/users/${id}/assistants`).then((r) => r.items),
  });
  const [temp, setTemp] = useState<{ name: string; email: string; password: string } | null>(null);
  const [confirm, setConfirm] = useState<'reset' | 'disable' | null>(null);
  const [pickAssistant, setPickAssistant] = useState(false);

  const reset = useMutation({
    mutationFn: () => api<{ data: { temporaryPassword: string } }>(`/admin/users/${id}/reset-password`, { method: 'POST' }),
    onSuccess: (r) => {
      setConfirm(null);
      setTemp({ name: q.data!.fullName, email: q.data!.email, password: r.data.temporaryPassword });
    },
    onError: (e: any) => toast(e.message),
  });
  const setStatus = useMutation({
    mutationFn: (status: 'active' | 'disabled') => api(`/admin/users/${id}`, { method: 'PATCH', body: { status } }),
    onSuccess: () => {
      setConfirm(null);
      qc.invalidateQueries({ queryKey: ['users'] });
      qc.invalidateQueries({ queryKey: ['user', id] });
      toast('Saved');
    },
    onError: (e: any) => toast(e.message),
  });

  if (q.isLoading) return <Loading />;
  const u = q.data;
  if (!u) return <Txt v="muted">User not found</Txt>;
  const self = u.id === me?.user.id;

  return (
    <Screen>
      <Card style={{ alignItems: 'center', gap: 8, paddingVertical: 24 }}>
        <Avatar name={u.fullName} size={64} />
        <Txt v="h2" center>
          {u.fullName}
        </Txt>
        <Txt v="muted" center>
          {u.roleLabel}
          {u.unitName ? ` · ${u.unitName}` : ''}
        </Txt>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Badge text={u.status === 'active' ? 'Active' : 'Disabled'} tone={u.status === 'active' ? 'good' : 'bad'} />
          <Badge text={u.lastLoginAt ? `${translate('Last sign-in')} ${dateTimeText(u.lastLoginAt)}` : 'Never signed in'} />
        </View>
      </Card>

      <Section title="Contact">
        <Row icon="mail-outline" title={u.email} />
        <Row icon="call-outline" title={u.phone ?? 'No phone'} last />
      </Section>

      {CAN_HAVE_ASSISTANT.includes(u.roleKey) ? (
        <Section title="Assistant (drafts letters)">
          {(assistants.data ?? []).map((a) => (
            <Row key={a.id} icon="person-outline" title={a.fullName} />
          ))}
          <Row icon="add" title={assistants.data?.length ? 'Change assistant' : 'Link an assistant'} chevron last onPress={() => setPickAssistant(true)} />
        </Section>
      ) : null}

      <Section title="Actions">
        <Row icon="create-outline" title="Edit details, role or unit" chevron onPress={() => navigation.navigate('UserForm', { user: u })} />
        <Row icon="key-outline" title="Reset password" subtitle="Gives a new temporary password" chevron onPress={() => setConfirm('reset')} last={self} />
        {!self ? (
          u.status === 'active' ? (
            <Row
              icon="close-circle-outline"
              title="Disable account"
              subtitle="Signs them out on every device"
              danger
              last
              onPress={() => setConfirm('disable')}
            />
          ) : (
            <Row icon="checkmark-circle-outline" title="Enable account" last onPress={() => setStatus.mutate('active')} />
          )
        ) : null}
      </Section>

      <Sheet visible={!!confirm} onClose={() => setConfirm(null)} title={confirm === 'reset' ? 'Reset password?' : 'Disable account?'}>
        <View style={{ padding: 16, gap: 10 }}>
          <Txt v="muted">
            {confirm === 'reset'
              ? `${u.fullName} will be signed out and must use a new temporary password.`
              : `${u.fullName} will be signed out and cannot sign in until you enable the account again.`}
          </Txt>
          {confirm === 'reset' ? (
            <Button title="Reset password" onPress={() => reset.mutate()} loading={reset.isPending} />
          ) : (
            <Button title="Disable account" variant="danger" onPress={() => setStatus.mutate('disabled')} loading={setStatus.isPending} />
          )}
          <Button title="Cancel" variant="ghost" onPress={() => setConfirm(null)} />
        </View>
      </Sheet>
      <AssistantPicker visible={pickAssistant} onClose={() => setPickAssistant(false)} principalId={id} current={assistants.data?.map((a) => a.id) ?? []} />
      <TempPasswordSheet data={temp} onClose={() => setTemp(null)} />
    </Screen>
  );
}

function AssistantPicker({ visible, onClose, principalId, current }: { visible: boolean; onClose: () => void; principalId: string; current: string[] }) {
  const t = useTheme();
  const qc = useQueryClient();
  const toast = useToast();
  const list = useQuery({
    enabled: visible,
    queryKey: ['users', 'assistants'],
    queryFn: () => api<{ items: AdminUser[] }>('/admin/users?role=assistant&status=active&limit=100').then((r) => r.items),
  });
  const save = useMutation({
    mutationFn: (ids: string[]) => api(`/admin/users/${principalId}/assistants`, { method: 'PUT', body: { assistantIds: ids } }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['assistants', principalId] });
      toast('Saved');
      onClose();
    },
    onError: (e: any) => toast(e.message),
  });
  return (
    <Sheet visible={visible} onClose={onClose} title="Choose assistant">
      <View style={{ paddingBottom: 12 }}>
        {(list.data ?? []).map((a) => (
          <Row
            key={a.id}
            title={a.fullName}
            subtitle={a.email}
            right={current.includes(a.id) ? <Icon name="checkmark" color={t.c.link} /> : undefined}
            onPress={() => save.mutate([a.id])}
          />
        ))}
        {current.length ? <Row title="Remove assistant" danger last onPress={() => save.mutate([])} /> : null}
        {list.data && !list.data.length ? (
          <View style={{ padding: 16 }}>
            <Txt v="muted">No users with the Assistant role yet. Add one in Users first.</Txt>
          </View>
        ) : null}
      </View>
    </Sheet>
  );
}
