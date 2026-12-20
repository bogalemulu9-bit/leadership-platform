import React, { useState } from 'react';
import { RefreshControl, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { api } from '../../models/api';
import type { WatchItem } from '../../models/types';
import { useAuth } from '../../controllers/AuthContext';
import { friendlyDate } from '../../utils/dates';
import { useTheme } from '../../theme/theme';
import { Badge, Button, Card, Chips, EmptyState, Field, Screen, Txt } from '../../components/index';
import { money, Stat, useBranches } from './common';

interface Data {
  items: WatchItem[];
  total: { count: number; amount: number; over90: number };
  branches: { unitId: string; unitName: string; count: number; amount: number }[];
}

export const daysTone = (d: number | null) => (d == null ? 'neutral' : d > 90 ? 'bad' : d > 30 ? 'accent' : 'neutral');

export function WatchlistScreen({ navigation, route }: any) {
  const t = useTheme();
  const { me } = useAuth();
  const [unitId, setUnitId] = useState<string>(route.params?.unitId ?? 'all');
  const [status, setStatus] = useState<'active' | 'resolved'>('active');
  const [search, setSearch] = useState('');
  const branches = useBranches();
  const q = useQuery({
    queryKey: ['watchlist', unitId, status, search],
    queryFn: () =>
      api<{ data: Data }>(
        `/watchlist?${new URLSearchParams({ status, ...(unitId !== 'all' ? { unitId } : {}), ...(search.trim() ? { q: search.trim() } : {}) })}`,
      ).then((r) => r.data),
  });
  const d = q.data;
  const canUpload = !!me?.permissions.includes('uploads.import');
  const branchName = branches.data?.find((b) => b.id === unitId)?.name;

  return (
    <Screen
      refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} />}
      footer={
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <View style={{ flex: 1 }}>
            <Button title="Add a loan" icon="add" onPress={() => navigation.navigate('WatchlistForm', { unitId: unitId !== 'all' ? unitId : undefined })} />
          </View>
          {canUpload ? (
            <View style={{ flex: 1 }}>
              <Button
                title="Upload file"
                icon="cloud-upload-outline"
                variant="secondary"
                onPress={() => navigation.navigate('Upload', { kind: 'watchlist' })}
              />
            </View>
          ) : null}
        </View>
      }
    >
      {d ? (
        <Card style={{ flexDirection: 'row', gap: 8 }}>
          <Stat label="Overdue loans" value={String(d.total.count)} />
          <Stat label="Amount" value={money(d.total.amount)} />
          <Stat label="Over 90 days" value={String(d.total.over90)} color={d.total.over90 ? t.c.danger : undefined} />
        </Card>
      ) : null}
      <Chips
        value={status}
        onChange={setStatus}
        options={[
          { value: 'active', label: 'Overdue' },
          { value: 'resolved', label: 'Resolved' },
        ]}
      />
      {unitId !== 'all' ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Txt v="label" style={{ flex: 1 }}>
            {branchName ?? 'One branch'}
          </Txt>
          <Button title="All branches" small variant="ghost" onPress={() => setUnitId('all')} />
        </View>
      ) : d && d.branches.length > 1 ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
          {d.branches.slice(0, 8).map((b) => (
            <Button key={b.unitId} small variant="secondary" title={`${b.unitName} (${b.count})`} onPress={() => setUnitId(b.unitId)} />
          ))}
        </View>
      ) : null}
      <Field label="Search borrower" value={search} onChangeText={setSearch} optional />
      {d?.items.length ? (
        d.items.map((w) => (
          <Card
            key={w.id}
            onPress={() => navigation.navigate('WatchlistForm', { item: w })}
            style={{ gap: 6, borderLeftWidth: 4, borderLeftColor: (w.daysOverdue ?? 0) > 90 ? t.c.danger : t.c.accent }}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Txt v="h3" style={{ flex: 1 }} numberOfLines={1}>
                {w.borrowerName}
              </Txt>
              {w.daysOverdue != null ? <Badge text={`${w.daysOverdue} days`} tone={daysTone(w.daysOverdue) as any} /> : null}
            </View>
            <Txt v="muted">
              {money(w.amount)} · {w.unitName}
            </Txt>
            {status === 'active' ? (
              <Txt v="small" color={w.actionDue ? t.c.danger : undefined}>
                {w.nextAction ? `Next: ${w.nextAction}${w.nextActionDate ? ` · ${friendlyDate(w.nextActionDate)}` : ''}` : 'No next action yet'}
              </Txt>
            ) : null}
          </Card>
        ))
      ) : q.isLoading ? null : (
        <EmptyState
          icon="trending-down-outline"
          title={status === 'active' ? 'No overdue loans' : 'Nothing resolved yet'}
          body="Loans come from the weekly file, or add one by hand."
        />
      )}
    </Screen>
  );
}
