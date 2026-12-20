import React, { useLayoutEffect } from 'react';
import { View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { api } from '../../models/api';
import { useAuth } from '../../controllers/AuthContext';
import { friendlyDate } from '../../utils/dates';
import { useTheme } from '../../theme/theme';
import { Badge, Button, Card, Loading, Row, Screen, Section, Txt } from '../../components/index';
import { fmt, money, pctColor } from './common';

interface Point {
  period: string;
  plan: number | null;
  actual: number | null;
  pct: number | null;
}
interface Detail {
  unit: { id: string; name: string; code: string | null; areaName: string | null };
  threshold: number;
  series: { key: string; label: string; unit: 'ETB' | '%' | 'count'; latest: Point | null; flagged: boolean; points: Point[] }[];
  watchlist?: { count: number; amount: number };
  findings?: { open: number; overdue: number };
  lastVisit?: { id: string; score: number | null; completedAt: string } | null;
  customers?: number;
}

/** Small bar chart of % of plan per week, with the flag line. */
function Trend({ points, threshold }: { points: Point[]; threshold: number }) {
  const t = useTheme();
  const H = 56;
  const max = Math.max(120, ...points.map((p) => p.pct ?? 0));
  return (
    <View
      style={{ height: H, flexDirection: 'row', alignItems: 'flex-end', gap: 4 }}
      accessibilityLabel={`Trend: ${points.map((p) => (p.pct == null ? 'no data' : `${p.pct}%`)).join(', ')}`}
    >
      <View style={{ position: 'absolute', left: 0, right: 0, bottom: (threshold / max) * H, height: 1, backgroundColor: t.c.danger, opacity: 0.5 }} />
      {points.map((p) => (
        <View
          key={p.period}
          style={{ flex: 1, height: Math.max(2, ((p.pct ?? 0) / max) * H), borderRadius: 3, backgroundColor: pctColor(t, p.pct, threshold), opacity: 0.85 }}
        />
      ))}
    </View>
  );
}

export function BranchDetail({ navigation, route }: any) {
  const t = useTheme();
  const { me } = useAuth();
  const id: string = route.params.id;
  useLayoutEffect(() => navigation.setOptions({ title: route.params.name ?? 'Branch' }), [navigation, route.params.name]);
  const q = useQuery({ queryKey: ['branch', id], queryFn: () => api<{ data: Detail }>(`/dashboard/branches/${id}`).then((r) => r.data) });
  if (!q.data) return <Loading />;
  const d = q.data;
  const can = (p: string) => !!me?.permissions.includes(p as any);

  return (
    <Screen>
      <Txt v="muted">
        {[d.unit.areaName, d.unit.code].filter(Boolean).join(' · ')}
        {d.series[0]?.latest ? ` · week of ${friendlyDate(d.series[0].latest.period)}` : ''}
      </Txt>
      {d.series.map((s) => (
        <Card key={s.key} style={{ gap: 8 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Txt v="h3" style={{ flex: 1 }}>
              {s.label}
            </Txt>
            {s.flagged ? <Badge text="Below plan" tone="bad" /> : null}
            <Txt v="h2" color={pctColor(t, s.latest?.pct, d.threshold)}>
              {s.latest?.pct == null ? '–' : `${s.latest.pct}%`}
            </Txt>
          </View>
          <Txt v="small">
            Actual {fmt(s.latest?.actual, s.unit)} · plan {fmt(s.latest?.plan, s.unit)}
          </Txt>
          {s.points.length > 1 ? <Trend points={s.points} threshold={d.threshold} /> : null}
        </Card>
      ))}

      <Section title="At this branch">
        {d.watchlist ? (
          <Row
            icon="trending-down-outline"
            title={`${d.watchlist.count} overdue loans`}
            subtitle={money(d.watchlist.amount)}
            chevron
            onPress={() => navigation.navigate('Watchlist', { unitId: id })}
          />
        ) : null}
        {d.findings ? (
          <Row
            icon="shield-checkmark-outline"
            iconColor={d.findings.overdue ? t.c.danger : undefined}
            title={`${d.findings.open} open findings`}
            subtitle={d.findings.overdue ? `${d.findings.overdue} overdue` : 'None overdue'}
            chevron
            onPress={() => navigation.navigate('Findings', { unitId: id })}
          />
        ) : null}
        {d.lastVisit !== undefined ? (
          <Row
            icon="clipboard-outline"
            title={d.lastVisit ? `Last visit: ${d.lastVisit.score ?? '–'}%` : 'No visit yet'}
            subtitle={d.lastVisit ? friendlyDate(d.lastVisit.completedAt.slice(0, 10)) : undefined}
            chevron={!!d.lastVisit}
            onPress={d.lastVisit ? () => navigation.navigate('VisitDetail', { id: d.lastVisit!.id }) : undefined}
          />
        ) : null}
        {d.customers !== undefined ? (
          <Row icon="star-outline" title={`${d.customers} key customers`} chevron last onPress={() => navigation.navigate('Customers', { unitId: id })} />
        ) : null}
      </Section>

      <View style={{ gap: 10 }}>
        {can('visits.use') ? <Button title="Plan a visit" icon="clipboard-outline" onPress={() => navigation.navigate('VisitForm', { unitId: id })} /> : null}
        {can('findings.use') ? (
          <Button
            title="Record a finding"
            icon="shield-checkmark-outline"
            variant="secondary"
            onPress={() => navigation.navigate('FindingForm', { unitId: id })}
          />
        ) : null}
      </View>
    </Screen>
  );
}
