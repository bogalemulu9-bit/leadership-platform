import { tx } from '../../i18n/index';
import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../models/api';
import { Banner, Button, Card, Chips, Field, Loading, Row, Screen, Section, Segmented, Sheet, SwitchRow, Txt, useToast } from '../../components/index';

interface Settings {
  kpis: { id: string; key: string; label: string; unit: 'ETB' | '%' | 'count'; higherIsBetter: boolean; isActive: boolean }[];
  threshold: number;
  mappings: Record<'kpi' | 'watchlist', { key: string; label: string; header: string; required?: boolean }[]>;
  checklist: { key: string; section: string; text: string }[];
}

const toText = (items: Settings['checklist']) => {
  let out = '';
  let section = '';
  for (const it of items) {
    if (it.section !== section) {
      section = it.section;
      out += `${out ? '\n' : ''}# ${section}\n`;
    }
    out += `${it.text}\n`;
  }
  return out.trim();
};
const fromText = (text: string) => {
  let section = 'General';
  const items: { section: string; text: string }[] = [];
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith('#')) section = line.replace(/^#+\s*/, '') || 'General';
    else items.push({ section, text: line.replace(/^[-*•]\s*/, '') });
  }
  return items;
};

/** Bank Admin: KPIs, flag level, the bank's own column names, and the visit checklist. */
export function BranchSettings({ navigation }: any) {
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({ queryKey: ['branchSettings'], queryFn: () => api<{ data: Settings }>('/branch-settings').then((r) => r.data) });
  const [kind, setKind] = useState<'kpi' | 'watchlist'>('kpi');
  const [headers, setHeaders] = useState<Record<string, string>>({});
  const [checklist, setChecklist] = useState('');
  const [edit, setEdit] = useState<null | { id?: string; label: string; unit: 'ETB' | '%' | 'count'; higherIsBetter: boolean; isActive: boolean }>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!q.data) return;
    setChecklist(toText(q.data.checklist));
  }, [q.data?.checklist]);
  useEffect(() => {
    if (!q.data) return;
    setHeaders(Object.fromEntries(q.data.mappings[kind].map((f) => [f.key, f.header])));
  }, [q.data, kind]);

  if (!q.data) return <Loading />;
  const s = q.data;
  const reload = () => qc.invalidateQueries({ queryKey: ['branchSettings'] });
  const run = async (fn: () => Promise<any>, msg: string) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      reload();
      ['dashboard', 'uploads'].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
      toast(msg);
      return true;
    } catch (e: any) {
      setError(e.message);
      return false;
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <Banner text={error} />
      <Button title="Upload weekly file" icon="cloud-upload-outline" onPress={() => navigation.navigate('Upload', {})} />

      <Card style={{ gap: 10 }}>
        <Txt v="h3">Flag branches below this % of plan</Txt>
        <Chips
          value={String(s.threshold)}
          onChange={(v) => run(() => api('/branch-settings/threshold', { method: 'PUT', body: { threshold: Number(v) } }), `Flag level ${v}%`)}
          options={['80', '85', '90', '95'].map((v) => ({ value: v, label: `${v}%` }))}
        />
      </Card>

      <Section
        title="KPIs"
        action={
          <Button title="Add" small variant="ghost" icon="add" onPress={() => setEdit({ label: '', unit: 'count', higherIsBetter: true, isActive: true })} />
        }
      >
        {s.kpis.map((k, i) => (
          <Row
            key={k.id}
            icon={k.isActive ? 'stats-chart-outline' : 'eye-off-outline'}
            title={k.label}
            subtitle={`${k.unit === 'ETB' ? 'Birr' : k.unit === '%' ? 'Percent' : 'Count'} · ${k.higherIsBetter ? 'higher is better' : 'lower is better'}${k.isActive ? '' : ' · hidden'}`}
            chevron
            last={i === s.kpis.length - 1}
            onPress={() => setEdit({ id: k.id, label: k.label, unit: k.unit, higherIsBetter: k.higherIsBetter, isActive: k.isActive })}
          />
        ))}
      </Section>

      <Card style={{ gap: 10 }}>
        <Txt v="h3">Column names in your file</Txt>
        <Txt v="muted">If your core banking report uses other column names, write them here once. Empty means the default name.</Txt>
        <Segmented
          value={kind}
          onChange={setKind}
          options={[
            { value: 'kpi', label: 'Branch KPIs' },
            { value: 'watchlist', label: 'Overdue loans' },
          ]}
        />
        {s.mappings[kind].map((f) => (
          <Field
            key={f.key}
            label={f.label}
            value={headers[f.key] ?? ''}
            onChangeText={(v) => setHeaders((h) => ({ ...h, [f.key]: v }))}
            optional
            placeholder={tx('Default: {0}', f.label)}
          />
        ))}
        <Button
          title="Save column names"
          variant="secondary"
          onPress={() => run(() => api(`/branch-settings/mappings/${kind}`, { method: 'PUT', body: { mapping: headers } }), 'Column names saved')}
          loading={busy}
        />
      </Card>

      <Card style={{ gap: 10 }}>
        <Txt v="h3">Visit checklist</Txt>
        <Txt v="muted">One item per line. Start a line with # for a section. Visits already started keep their own list.</Txt>
        <Field label="Checklist" value={checklist} onChangeText={setChecklist} multiline />
        <Txt v="small">{fromText(checklist).length} items</Txt>
        <Button
          title="Save checklist"
          variant="secondary"
          onPress={() => run(() => api('/branch-settings/checklist', { method: 'PUT', body: { items: fromText(checklist) } }), 'Checklist saved')}
          loading={busy}
        />
      </Card>

      <Sheet visible={!!edit} onClose={() => setEdit(null)} title={edit?.id ? 'Edit KPI' : 'Add KPI'}>
        {edit ? (
          <View style={{ padding: 16, paddingBottom: 28, gap: 12 }}>
            <Field label="Name" value={edit.label} onChangeText={(label) => setEdit({ ...edit, label })} placeholder="For example: Remittance inflow" />
            <Segmented
              label="Unit"
              value={edit.unit}
              onChange={(unit) => setEdit({ ...edit, unit })}
              options={[
                { value: 'ETB', label: 'Birr' },
                { value: '%', label: 'Percent' },
                { value: 'count', label: 'Count' },
              ]}
            />
            <Segmented
              label="Good direction"
              value={edit.higherIsBetter ? 'up' : 'down'}
              onChange={(v) => setEdit({ ...edit, higherIsBetter: v === 'up' })}
              options={[
                { value: 'up', label: 'Higher is better' },
                { value: 'down', label: 'Lower is better' },
              ]}
            />
            {edit.id ? (
              <SwitchRow title="Show on dashboard and in files" value={edit.isActive} onChange={(isActive) => setEdit({ ...edit, isActive })} last />
            ) : null}
            <Button
              title="Save"
              loading={busy}
              disabled={edit.label.trim().length < 2}
              onPress={async () => {
                const body = {
                  label: edit.label.trim(),
                  unit: edit.unit,
                  higherIsBetter: edit.higherIsBetter,
                  ...(edit.id ? { isActive: edit.isActive } : {}),
                };
                if (
                  await run(
                    () => (edit.id ? api(`/branch-settings/kpis/${edit.id}`, { method: 'PATCH', body }) : api('/branch-settings/kpis', { body })),
                    'KPI saved',
                  )
                )
                  setEdit(null);
              }}
            />
          </View>
        ) : null}
      </Sheet>
    </Screen>
  );
}
