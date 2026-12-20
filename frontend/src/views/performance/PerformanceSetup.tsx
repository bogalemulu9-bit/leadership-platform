import { KPI_AGGREGATE_LABELS, KPI_SOURCE_LABELS, KPI_UNITS, PMS_PERIOD_LABELS, type KpiAggregate, type KpiSource, type PmsPeriod } from '@blp/shared';
import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../models/api';
import { translate, tx } from '../../i18n/index';
import { useTheme } from '../../theme/theme';
import {
  Badge,
  Banner,
  Button,
  Chips,
  Field,
  IconButton,
  Row,
  Screen,
  Section,
  Segmented,
  Select,
  Sheet,
  SwitchRow,
  Txt,
  useToast,
} from '../../components/index';

interface Kpi {
  id: string;
  key: string;
  label: string;
  unit: string;
  higherIsBetter: boolean;
  source: KpiSource;
  aggregate: KpiAggregate;
  description: string | null;
  active: boolean;
}
interface Position {
  roleKey: string | null;
  positionId: string | null;
  name: string;
  items: { kpiId: string; weight: number }[];
}
interface Setup {
  settings: {
    period: PmsPeriod;
    fiscalStartMonth: number;
    resultsWeight: number;
    entry: 'self_then_manager' | 'manager_only';
    secondReview: boolean;
    bands: { min: number; label: string }[];
    behaviours: string[];
  };
  kpis: Kpi[];
  positions: Position[];
}
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/**
 * Performance management of one organisation: its KPIs, the KPIs and weights of each position, the evaluation period,
 * the results/behaviour split, the ratings. The organisation admin opens it from Performance; the Super Admin from the organisation.
 */
export function PerformanceSetup({ route }: any) {
  const t = useTheme();
  const qc = useQueryClient();
  const toast = useToast();
  const bankId: string | undefined = route.params?.bankId;
  const base = bankId ? `/platform/banks/${bankId}/performance` : '/performance';
  const q = useQuery({ queryKey: ['pms-setup', bankId ?? 'mine'], queryFn: () => api<{ data: Setup }>(bankId ? base : `${base}/setup`).then((r) => r.data) });
  const [settings, setSettings] = useState<Setup['settings'] | null>(null);
  const [kpi, setKpi] = useState<Partial<Kpi> | null>(null);
  const [pos, setPos] = useState<Position | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (q.data) setSettings(q.data.settings);
  }, [q.data]);
  const d = q.data;
  if (!d || !settings) return <Screen>{q.error ? <Banner text={(q.error as any).message} /> : null}</Screen>;
  const reload = () => {
    qc.invalidateQueries({ queryKey: ['pms-setup'] });
    qc.invalidateQueries({ queryKey: ['performance'] });
  };
  const run = async (fn: () => Promise<any>, msg: string, after?: () => void) => {
    setError(null);
    try {
      await fn();
      reload();
      toast(msg);
      after?.();
    } catch (e: any) {
      setError(e.message);
    }
  };
  const set = <K extends keyof Setup['settings']>(k: K, v: Setup['settings'][K]) => setSettings({ ...settings, [k]: v });
  const active = d.kpis.filter((k) => k.active);
  const kpiName = (id: string) => d.kpis.find((k) => k.id === id)?.label ?? '';
  const total = (pos?.items ?? []).reduce((a, i) => a + (Number(i.weight) || 0), 0);

  return (
    <Screen>
      <Banner text={error} />
      <Section title="Evaluation">
        <View style={{ padding: 14, gap: 10 }}>
          <Segmented
            options={(['quarter', 'half', 'year'] as PmsPeriod[]).map((p) => ({ value: p, label: translate(PMS_PERIOD_LABELS[p]) }))}
            value={settings.period}
            onChange={(v) => set('period', v)}
          />
          <Select
            label="Fiscal year starts in"
            value={String(settings.fiscalStartMonth)}
            options={MONTHS.map((m, i) => ({ value: String(i + 1), label: translate(m) }))}
            onChange={(v) => set('fiscalStartMonth', Number(v))}
          />
          <Field
            label="Results (KPIs) part of the total, %"
            value={String(settings.resultsWeight)}
            onChangeText={(v) => set('resultsWeight', Math.min(100, Number(v.replace(/\D/g, '')) || 0))}
            keyboardType="number-pad"
            hint={tx('The rest ({0}%) is the behaviour rating. 100: KPIs only.', String(100 - settings.resultsWeight))}
          />
          <Segmented
            options={[
              { value: 'self_then_manager', label: translate('Person enters, manager confirms') },
              { value: 'manager_only', label: translate('Manager enters') },
            ]}
            value={settings.entry}
            onChange={(v) => set('entry', v)}
          />
        </View>
        <SwitchRow
          title="Second-level review"
          subtitle="The manager’s manager (or HR) reviews after the employee has seen it"
          value={settings.secondReview}
          onChange={(v) => set('secondReview', v)}
          last
        />
      </Section>
      <Section title="Ratings">
        <View style={{ padding: 14, gap: 8 }}>
          {settings.bands.map((b, i) => (
            <View key={i} style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-end' }}>
              <View style={{ width: 90 }}>
                <Field
                  label="From %"
                  value={String(b.min)}
                  onChangeText={(v) =>
                    set(
                      'bands',
                      settings.bands.map((x, j) => (j === i ? { ...x, min: Number(v.replace(/\D/g, '')) || 0 } : x)),
                    )
                  }
                  keyboardType="number-pad"
                />
              </View>
              <View style={{ flex: 1 }}>
                <Field
                  label="Rating"
                  value={b.label}
                  onChangeText={(v) =>
                    set(
                      'bands',
                      settings.bands.map((x, j) => (j === i ? { ...x, label: v } : x)),
                    )
                  }
                />
              </View>
            </View>
          ))}
        </View>
      </Section>
      {settings.resultsWeight < 100 ? (
        <Section title="Behaviours rated by the manager (1 to 5)">
          <View style={{ padding: 14, gap: 8 }}>
            {settings.behaviours.map((b, i) => (
              <View key={i} style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-end' }}>
                <View style={{ flex: 1 }}>
                  <Field
                    label=""
                    value={b}
                    onChangeText={(v) =>
                      set(
                        'behaviours',
                        settings.behaviours.map((x, j) => (j === i ? v : x)),
                      )
                    }
                  />
                </View>
                <IconButton
                  name="trash-outline"
                  label="Remove"
                  onPress={() =>
                    set(
                      'behaviours',
                      settings.behaviours.filter((_x, j) => j !== i),
                    )
                  }
                />
              </View>
            ))}
            <Button title="Add a behaviour" small variant="ghost" onPress={() => set('behaviours', [...settings.behaviours, ''])} />
          </View>
        </Section>
      ) : null}
      <Button
        title="Save evaluation settings"
        onPress={() =>
          run(
            () =>
              api(`${base}/settings`, {
                method: 'PUT',
                body: { ...settings, behaviours: settings.behaviours.map((b) => b.trim()).filter((b) => b.length >= 2) },
              }),
            'Saved',
          )
        }
      />

      <Section title={tx('KPIs of this organisation ({0})', String(active.length))}>
        {d.kpis.map((k, i) => (
          <Row
            key={k.id}
            title={k.label}
            subtitle={[k.unit, k.higherIsBetter ? null : translate('lower is better'), translate(KPI_SOURCE_LABELS[k.source])].filter(Boolean).join(' · ')}
            right={k.active ? undefined : <Badge text={translate('Off')} />}
            chevron
            last={i === d.kpis.length - 1}
            onPress={() => setKpi({ ...k })}
          />
        ))}
      </Section>
      <Button
        title="Add a KPI"
        icon="add"
        variant="secondary"
        onPress={() => setKpi({ label: '', unit: 'count', higherIsBetter: true, source: 'manual', aggregate: 'sum', active: true })}
      />

      <Section title="KPIs of each position">
        {d.positions.map((p, i) => (
          <Row
            key={p.positionId ?? p.roleKey!}
            title={p.name}
            subtitle={p.items.length ? p.items.map((it) => `${kpiName(it.kpiId)} ${it.weight}%`).join(' · ') : translate('No KPIs')}
            chevron
            last={i === d.positions.length - 1}
            onPress={() => setPos({ ...p, items: p.items.map((x) => ({ ...x })) })}
          />
        ))}
      </Section>
      <Txt v="small" center color={t.c.muted}>
        A person with an own position uses its KPIs; otherwise the KPIs of the standard position.
      </Txt>

      <Sheet visible={!!kpi} onClose={() => setKpi(null)} title={kpi?.id ? (kpi.label ?? '') : 'Add a KPI'}>
        {kpi ? (
          <View style={{ padding: 16, gap: 10 }}>
            <Field label="Name" value={kpi.label ?? ''} onChangeText={(v) => setKpi({ ...kpi, label: v })} placeholder="For example: Land files closed" />
            <Field label="Description" value={kpi.description ?? ''} onChangeText={(v) => setKpi({ ...kpi, description: v })} optional multiline />
            <Chips options={KPI_UNITS.map((u) => ({ value: u, label: u }))} value={kpi.unit ?? 'count'} onChange={(v) => setKpi({ ...kpi, unit: v })} />
            <SwitchRow
              title="Higher is better"
              subtitle="Off for things like complaints or bad loans"
              value={kpi.higherIsBetter ?? true}
              onChange={(v) => setKpi({ ...kpi, higherIsBetter: v })}
            />
            <Select
              label="Where the result comes from"
              value={kpi.source ?? 'manual'}
              options={(Object.keys(KPI_SOURCE_LABELS) as KpiSource[]).map((s) => ({ value: s, label: translate(KPI_SOURCE_LABELS[s]) }))}
              onChange={(v) => setKpi({ ...kpi, source: v as KpiSource })}
            />
            {kpi.source === 'manual' ? (
              <Select
                label="Over a period"
                value={kpi.aggregate ?? 'sum'}
                options={(Object.keys(KPI_AGGREGATE_LABELS) as KpiAggregate[]).map((s) => ({ value: s, label: translate(KPI_AGGREGATE_LABELS[s]) }))}
                onChange={(v) => setKpi({ ...kpi, aggregate: v as KpiAggregate })}
              />
            ) : null}
            {kpi.id ? <SwitchRow title="In use" value={kpi.active ?? true} onChange={(v) => setKpi({ ...kpi, active: v })} /> : null}
            <Button
              title="Save"
              disabled={(kpi.label ?? '').trim().length < 2}
              onPress={() =>
                run(
                  () =>
                    api(kpi.id ? `${base}/kpis/${kpi.id}` : `${base}/kpis`, {
                      method: kpi.id ? 'PATCH' : 'POST',
                      body: {
                        label: kpi.label!.trim(),
                        unit: kpi.unit,
                        higherIsBetter: kpi.higherIsBetter,
                        source: kpi.source,
                        aggregate: kpi.aggregate,
                        description: kpi.description?.trim() || null,
                        ...(kpi.id ? { active: kpi.active } : {}),
                      },
                    }),
                  'Saved',
                  () => setKpi(null),
                )
              }
            />
            {kpi.id ? (
              <Button
                title="Delete this KPI"
                variant="danger"
                onPress={() =>
                  run(
                    () => api(`${base}/kpis/${kpi.id}`, { method: 'DELETE' }),
                    'Deleted',
                    () => setKpi(null),
                  )
                }
              />
            ) : null}
          </View>
        ) : null}
      </Sheet>

      <Sheet visible={!!pos} onClose={() => setPos(null)} title={pos?.name ?? ''}>
        {pos ? (
          <View style={{ padding: 16, gap: 10 }}>
            {pos.items.map((it, i) => (
              <View key={it.kpiId} style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-end' }}>
                <View style={{ flex: 1 }}>
                  <Txt v="label">{kpiName(it.kpiId)}</Txt>
                </View>
                <View style={{ width: 90 }}>
                  <Field
                    label="Weight %"
                    value={String(it.weight)}
                    onChangeText={(v) =>
                      setPos({ ...pos, items: pos.items.map((x, j) => (j === i ? { ...x, weight: Number(v.replace(/[^\d.]/g, '')) || 0 } : x)) })
                    }
                    keyboardType="decimal-pad"
                  />
                </View>
                <IconButton name="trash-outline" label="Remove" onPress={() => setPos({ ...pos, items: pos.items.filter((_x, j) => j !== i) })} />
              </View>
            ))}
            <Select
              label="Add a KPI"
              optional
              value={null}
              options={active.filter((k) => !pos.items.some((x) => x.kpiId === k.id)).map((k) => ({ value: k.id, label: k.label }))}
              onChange={(v) => v && setPos({ ...pos, items: [...pos.items, { kpiId: v, weight: 0 }] })}
            />
            <Txt v="small" color={Math.abs(total - 100) < 0.01 || !pos.items.length ? t.c.muted : t.c.danger}>
              {tx('Weights add up to {0}% (must be 100%)', String(total))}
            </Txt>
            <Button
              title="Save"
              disabled={!!pos.items.length && Math.abs(total - 100) > 0.01}
              onPress={() =>
                run(
                  () => api(`${base}/position-kpis`, { method: 'PUT', body: { roleKey: pos.roleKey, positionId: pos.positionId, items: pos.items } }),
                  'Saved',
                  () => setPos(null),
                )
              }
            />
          </View>
        ) : null}
      </Sheet>
    </Screen>
  );
}
