import React from 'react';
import { View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { api } from '../../models/api';
import type { BranchUnit, KpiDef } from '../../models/types';
import { useTheme } from '../../theme/theme';
import { Select, Txt } from '../../components/index';

/** 1,250,000 -> "1.25M"; percentages with one decimal; counts with separators. */
export function fmt(v: number | null | undefined, unit: KpiDef['unit'] | 'ETB' = 'count'): string {
  if (v == null) return '–';
  if (unit === '%') return `${v.toFixed(1)}%`;
  if (unit === 'ETB') {
    const a = Math.abs(v);
    if (a >= 1e9) return `${(v / 1e9).toFixed(2)}B`;
    if (a >= 1e6) return `${(v / 1e6).toFixed(1)}M`;
    if (a >= 1e3) return `${(v / 1e3).toFixed(0)}K`;
    return v.toFixed(0);
  }
  return Math.round(v).toLocaleString('en-US');
}

export const money = (v: number | null | undefined) => (v == null ? '–' : `${fmt(v, 'ETB')} birr`);

export function pctColor(t: ReturnType<typeof useTheme>, pct: number | null | undefined, threshold = 90) {
  if (pct == null) return t.c.muted;
  if (pct < threshold) return t.c.danger;
  if (pct < 100) return t.c.accent;
  return t.c.success;
}

/** A thin bar showing % of plan, capped at 120%, with a marker at 100%. */
export function PctBar({ pct, threshold = 90 }: { pct: number | null; threshold?: number }) {
  const t = useTheme();
  const w = pct == null ? 0 : Math.max(2, Math.min(pct, 120) / 1.2);
  return (
    <View
      style={{ height: 8, borderRadius: 4, backgroundColor: t.c.border, overflow: 'hidden' }}
      accessibilityLabel={pct == null ? 'No data' : `${pct}% of plan`}
    >
      <View style={{ width: `${w}%`, height: 8, borderRadius: 4, backgroundColor: pctColor(t, pct, threshold) }} />
      <View style={{ position: 'absolute', left: `${100 / 1.2}%`, top: 0, bottom: 0, width: 2, backgroundColor: t.c.text, opacity: 0.35 }} />
    </View>
  );
}

export function useBranches() {
  return useQuery({ queryKey: ['myBranches'], queryFn: () => api<{ items: BranchUnit[] }>('/me/branches').then((r) => r.items), staleTime: 5 * 60_000 });
}

export function BranchSelect({
  value,
  onChange,
  error,
  label = 'Branch',
  optional,
}: {
  value: string | null;
  onChange: (v: string) => void;
  error?: string;
  label?: string;
  optional?: boolean;
}) {
  const q = useBranches();
  return (
    <Select
      label={label}
      optional={optional}
      value={value ?? ''}
      onChange={onChange}
      placeholder="Choose a branch"
      options={(q.data ?? []).map((b) => ({ value: b.id, label: b.name, sub: [b.parentName, b.code].filter(Boolean).join(' · ') }))}
      error={error}
    />
  );
}

export function Stat({ label, value, color }: { label: string; value: string; color?: string }) {
  return (
    <View style={{ flex: 1, gap: 2 }}>
      <Txt v="h2" color={color}>
        {value}
      </Txt>
      <Txt v="small">{label}</Txt>
    </View>
  );
}
