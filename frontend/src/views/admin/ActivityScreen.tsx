import { dateTimeText } from '../../utils/dates';
import React from 'react';
import { RefreshControl } from 'react-native';
import { useInfiniteQuery } from '@tanstack/react-query';
import { api } from '../../models/api';
import { Button, EmptyState, Row, Screen, Section } from '../../components/index';

const ACTION: Record<string, string> = {
  create: 'Created',
  update: 'Changed',
  permission: 'Changed role of',
  reset_password: 'Reset password of',
  login: 'Signed in',
  login_failed: 'Failed sign-in',
  password_changed: 'Changed own password',
  pin_set: 'Set a PIN',
};
const ENTITY: Record<string, string> = {
  user: 'user',
  org_unit: 'unit',
  level_labels: 'level names',
  assistant_links: 'assistant link',
  label_request: 'role name request',
};

export function ActivityScreen() {
  const q = useInfiniteQuery({
    queryKey: ['audit'],
    initialPageParam: '' as string,
    queryFn: ({ pageParam }) => api<{ items: any[]; nextCursor: string | null }>(`/admin/audit-log?limit=40${pageParam ? `&before=${pageParam}` : ''}`),
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
  const items = q.data?.pages.flatMap((p) => p.items) ?? [];
  return (
    <Screen refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} />}>
      {items.length ? (
        <Section>
          {items.map((a, i) => (
            <Row
              key={a.id}
              icon={a.action.startsWith('login') ? 'log-in-outline' : 'time-outline'}
              title={`${a.userName ?? 'System'}: ${ACTION[a.action] ?? a.action} ${['login', 'login_failed', 'password_changed', 'pin_set'].includes(a.action) ? '' : (ENTITY[a.entity] ?? a.entity)}`.trim()}
              subtitle={dateTimeText(a.createdAt)}
              last={i === items.length - 1}
            />
          ))}
        </Section>
      ) : q.isLoading ? null : (
        <EmptyState icon="time-outline" title="No activity yet" />
      )}
      {q.hasNextPage ? <Button title="Show older" variant="secondary" onPress={() => q.fetchNextPage()} loading={q.isFetchingNextPage} /> : null}
    </Screen>
  );
}
