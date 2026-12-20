import React, { useState } from 'react';
import { RefreshControl, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { api } from '../../models/api';
import type { AdminUser } from '../../models/types';
import { useTheme } from '../../theme/theme';
import { Avatar, Badge, Button, Chips, EmptyState, Field, Row, Screen, Section, Txt } from '../../components/index';
import { useAdminMeta } from './hooks';

export function UsersScreen({ navigation }: any) {
  const t = useTheme();
  const [q, setQ] = useState('');
  const [role, setRole] = useState('all');
  const meta = useAdminMeta();
  const params = new URLSearchParams({ limit: '100', ...(q.trim() ? { q: q.trim() } : {}), ...(role !== 'all' ? { role } : {}) });
  const list = useQuery({ queryKey: ['users', q.trim(), role], queryFn: () => api<{ items: AdminUser[]; total: number }>(`/admin/users?${params}`) });
  const roles = Object.entries(meta.data?.roleLabels ?? {});

  return (
    <Screen
      refreshControl={<RefreshControl refreshing={list.isRefetching} onRefresh={() => void list.refetch()} />}
      footer={<Button title="Add user" icon="person-add-outline" onPress={() => navigation.navigate('UserForm')} />}
    >
      <Field label="Search" value={q} onChangeText={setQ} autoCapitalize="none" placeholder="Name or email" />
      <Chips value={role} onChange={setRole} options={[{ value: 'all', label: 'All' }, ...roles.map(([value, label]) => ({ value, label }))]} />
      <Txt v="small">{list.data ? `${list.data.total} ${list.data.total === 1 ? 'person' : 'people'}` : ' '}</Txt>
      {list.data?.items.length ? (
        <Section>
          {list.data.items.map((u, i) => (
            <Row
              key={u.id}
              title={u.fullName}
              subtitle={`${u.roleLabel}${u.unitName ? ` · ${u.unitName}` : ''}`}
              right={u.status === 'disabled' ? <Badge text="Disabled" tone="bad" /> : !u.lastLoginAt ? <Badge text="Not signed in" /> : undefined}
              chevron
              last={i === list.data!.items.length - 1}
              onPress={() => navigation.navigate('UserDetail', { id: u.id })}
            />
          ))}
        </Section>
      ) : list.isLoading ? null : (
        <EmptyState
          icon="people-outline"
          title={q || role !== 'all' ? 'No one matches' : 'No users yet'}
          body="Add directors, managers and staff, then give each the temporary password."
        />
      )}
    </Screen>
  );
}
