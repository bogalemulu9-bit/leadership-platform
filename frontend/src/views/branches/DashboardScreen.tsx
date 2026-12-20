import React, { useState } from 'react';
import { RefreshControl, ScrollView, Pressable, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { api } from '../../models/api';
import type { DashboardData } from '../../models/types';
import { useAuth } from '../../controllers/AuthContext';
import { friendlyDate } from '../../utils/dates';
import { useTheme } from '../../theme/theme';
import { Badge, Button, Card, EmptyState, Loading, Screen, Select, Txt } from '../../components/index';
import { fmt, PctBar, pctColor } from './common';

function Pill<T extends string>({ value, on, label, onPress }: { value: T; on: boolean; label: string; onPress: (v: T) => void }) {
  const t = useTheme();
  return (
    <Pressable
      onPress={() => onPress(value)}
      accessibilityRole="button"
      accessibilityState={{ selected: on }}
      style={{
        minHeight: 36,
        paddingHorizontal: 12,
        borderRadius: 18,
        justifyContent: 'center',
        backgroundColor: on ? t.c.primary : t.c.surface,
        borderWidth: 1,
        borderColor: on ? t.c.primary : t.c.border,
      }}
    >
      <Txt v="label" color={on ? t.c.onPrimary : t.c.text}>
        {label}
      </Txt>
    </Pressable>
  );
}

/** Every branch in my area against plan, worst first, from the latest weekly upload. */
export function DashboardScreen({ navigation }: any) {
  const t = useTheme();
  const { me } = useAuth();
  const [period, setPeriod] = useState<string | null>(null);
  const [areaId, setAreaId] = useState<string>('all');
  const [sortKey, setSortKey] = useState<string>('score');
  const q = useQuery({
    queryKey: ['dashboard', period, areaId],
    queryFn: () =>
      api<{ data: DashboardData }>(
        `/dashboard/branches?${new URLSearchParams({ ...(period ? { period } : {}), ...(areaId !== 'all' ? { areaId } : {}) })}`,
      ).then((r) => r.data),
  });
  const canUpload = !!me?.permissions.includes('uploads.import');
  if (q.isLoading) return <Loading />;
  const d = q.data;
  if (!d || !d.hasData) {
    return (
      <Screen
        footer={canUpload ? <Button title="Upload weekly file" icon="cloud-upload-outline" onPress={() => navigation.navigate('Upload', {})} /> : undefined}
      >
        <EmptyState
          icon="stats-chart-outline"
          title="No branch figures yet"
          body={
            canUpload
              ? 'Upload the weekly Excel file with plan and actual per branch. Download the template from the upload screen.'
              : 'Figures appear after the weekly file is uploaded.'
          }
        />
      </Screen>
    );
  }
  const kpi = d.kpis.find((k) => k.key === sortKey);
  // Overall: branches below plan first, ordered by their worst miss; then the rest by overall score.
  const worst = (b: DashboardData['branches'][number]) => (b.flags.length ? Math.min(...b.flags.map((f) => b.values[f].pct ?? 100)) : 999);
  const rows = [...d.branches].sort((a, b) => {
    if (kpi) return (a.values[kpi.key].pct ?? 999) - (b.values[kpi.key].pct ?? 999);
    return worst(a) - worst(b) || (a.score ?? 999) - (b.score ?? 999);
  });

  return (
    <Screen
      refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} />}
      footer={
        canUpload ? (
          <Button title="Upload weekly file" icon="cloud-upload-outline" variant="secondary" onPress={() => navigation.navigate('Upload', {})} />
        ) : undefined
      }
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <View style={{ flex: 1 }}>
          <Select label="Week of" value={d.period} onChange={setPeriod} options={d.periods.map((p) => ({ value: p, label: friendlyDate(p), sub: p }))} />
        </View>
      </View>

      <Card style={{ gap: 12 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <Txt v="h3" style={{ flex: 1 }}>
            {areaId === 'all' ? 'Whole area' : d.areas.find((a) => a.id === areaId)?.name}
          </Txt>
          {d.flaggedCount ? <Badge text={`${d.flaggedCount} below ${d.threshold}%`} tone="bad" /> : <Badge text="All on track" tone="good" />}
        </View>
        {d.kpis.map((k) => {
          const v = d.totals[k.key];
          return (
            <View key={k.key} style={{ gap: 4 }}>
              <View style={{ flexDirection: 'row' }}>
                <Txt v="label" style={{ flex: 1 }}>
                  {k.label}
                </Txt>
                <Txt v="small">
                  {fmt(v.actual, k.unit)} / {fmt(v.plan, k.unit)} ·{' '}
                </Txt>
                <Txt v="label" color={pctColor(t, v.pct, d.threshold)}>
                  {v.pct == null ? '–' : `${v.pct}%`}
                </Txt>
              </View>
              <PctBar pct={v.pct} threshold={d.threshold} />
            </View>
          );
        })}
      </Card>

      {d.areas.length > 1 ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
          <Pill value="all" on={areaId === 'all'} label="All areas" onPress={setAreaId} />
          {d.areas.map((a) => (
            <Pill key={a.id} value={a.id} on={areaId === a.id} label={`${a.name}${a.flaggedCount ? ` (${a.flaggedCount})` : ''}`} onPress={setAreaId} />
          ))}
        </ScrollView>
      ) : null}

      <View style={{ gap: 6 }}>
        <Txt v="small">Sort by, worst first</Txt>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
          <Pill value="score" on={sortKey === 'score'} label="Overall" onPress={setSortKey} />
          {d.kpis.map((k) => (
            <Pill key={k.key} value={k.key} on={sortKey === k.key} label={k.label} onPress={setSortKey} />
          ))}
        </ScrollView>
      </View>

      {rows.map((b) => {
        const v = kpi ? b.values[kpi.key] : null;
        const ch = kpi ? b.change[kpi.key] : null;
        return (
          <Card
            key={b.id}
            onPress={() => navigation.navigate('BranchDetail', { id: b.id, name: b.name })}
            style={{ gap: 8, borderLeftWidth: 4, borderLeftColor: b.flagged ? t.c.danger : t.c.success }}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <View style={{ flex: 1 }}>
                <Txt v="h3">{b.name}</Txt>
                <Txt v="small">{[b.areaName, b.code].filter(Boolean).join(' · ')}</Txt>
              </View>
              <Txt v="h2" color={pctColor(t, v ? v.pct : b.score, d.threshold)}>
                {v ? (v.pct == null ? '–' : `${v.pct}%`) : b.score == null ? '–' : `${b.score}%`}
              </Txt>
            </View>
            {v ? (
              <>
                <PctBar pct={v.pct} threshold={d.threshold} />
                <Txt v="small">
                  {fmt(v.actual, kpi!.unit)} of {fmt(v.plan, kpi!.unit)}
                  {ch != null ? ` · ${ch >= 0 ? '▲' : '▼'} ${Math.abs(ch)} pts vs last week` : ''}
                </Txt>
              </>
            ) : null}
            {b.flags.length ? (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                {b.flags.map((f) => (
                  <Badge key={f} text={`${d.kpis.find((k) => k.key === f)?.label} ${b.values[f].pct}%`} tone="bad" />
                ))}
              </View>
            ) : null}
          </Card>
        );
      })}
    </Screen>
  );
}
