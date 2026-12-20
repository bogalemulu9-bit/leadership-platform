import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../models/api';
import { translate, tx } from '../../i18n/index';
import { Banner, Button, Field, IconButton, Screen, Section, Segmented, Select, SwitchRow, Txt, useToast } from '../../components/index';

interface Setup {
  settings: { approvalRequired: boolean; setBy: 'admin' | 'admin_and_heads'; fiscalStartMonth: number; warnAt: number };
  categories: { id?: string; name: string; description?: string | null; active: boolean; remove?: boolean }[];
}
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** Budget rules and expense categories of one organisation. The organisation admin opens it from Settings; the Super Admin from the organisation. */
export function BudgetSetup({ route }: any) {
  const qc = useQueryClient();
  const toast = useToast();
  const bankId: string | undefined = route.params?.bankId;
  const base = bankId ? `/platform/banks/${bankId}/budget` : '/budget/setup';
  const q = useQuery({ queryKey: ['budget-setup', bankId ?? 'mine'], queryFn: () => api<{ data: Setup }>(base).then((r) => r.data) });
  const [s, setS] = useState<Setup['settings'] | null>(null);
  const [cats, setCats] = useState<Setup['categories']>([]);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (q.data) {
      setS(q.data.settings);
      setCats(q.data.categories);
    }
  }, [q.data]);
  if (!s) return <Screen>{q.error ? <Banner text={(q.error as any).message} /> : null}</Screen>;
  const run = async (fn: () => Promise<any>) => {
    setError(null);
    try {
      await fn();
      qc.invalidateQueries({ queryKey: ['budget-setup'] });
      qc.invalidateQueries({ queryKey: ['budget'] });
      toast('Saved');
    } catch (e: any) {
      setError(e.message);
    }
  };
  return (
    <Screen>
      <Banner text={error} />
      <Section title="Rules">
        <SwitchRow
          title="Expenses need approval"
          subtitle="They go through Approvals (Expense claim) and count as spent once approved"
          value={s.approvalRequired}
          onChange={(v) => setS({ ...s, approvalRequired: v })}
        />
        <View style={{ padding: 14, gap: 10 }}>
          <Txt v="label">Who sets budgets</Txt>
          <Segmented
            options={[
              { value: 'admin', label: translate('The admin only') },
              { value: 'admin_and_heads', label: translate('Also heads, for offices under them') },
            ]}
            value={s.setBy}
            onChange={(v) => setS({ ...s, setBy: v })}
          />
          <Select
            label="Budget year starts in"
            value={String(s.fiscalStartMonth)}
            options={MONTHS.map((m, i) => ({ value: String(i + 1), label: translate(m) }))}
            onChange={(v) => setS({ ...s, fiscalStartMonth: Number(v) })}
          />
          <Field
            label="Warn when this much is used, %"
            value={String(s.warnAt)}
            onChangeText={(v) => setS({ ...s, warnAt: Math.min(100, Number(v.replace(/\D/g, '')) || 0) })}
            keyboardType="number-pad"
            hint="Between 50 and 100. The office head is told, and approvers see it."
          />
          <Button title="Save the rules" onPress={() => run(() => api(`${base}/settings`, { method: 'PUT', body: s }))} />
        </View>
      </Section>

      <Section title={tx('Expense categories ({0})', String(cats.filter((c) => c.active).length))}>
        <View style={{ padding: 14, gap: 8 }}>
          {cats.map((c, i) =>
            c.remove ? null : (
              <View key={c.id ?? `new${i}`} style={{ gap: 4 }}>
                <View style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-end' }}>
                  <View style={{ flex: 1, opacity: c.active ? 1 : 0.5 }}>
                    <Field label="" value={c.name} onChangeText={(v) => setCats(cats.map((x, j) => (j === i ? { ...x, name: v } : x)))} />
                  </View>
                  <IconButton
                    name={c.active ? 'eye-outline' : 'eye-off-outline'}
                    label={c.active ? 'Switch off' : 'Switch on'}
                    onPress={() => setCats(cats.map((x, j) => (j === i ? { ...x, active: !x.active } : x)))}
                  />
                  <IconButton
                    name="trash-outline"
                    label="Delete"
                    onPress={() => setCats(c.id ? cats.map((x, j) => (j === i ? { ...x, remove: true } : x)) : cats.filter((_x, j) => j !== i))}
                  />
                </View>
                <Field
                  label=""
                  value={c.description ?? ''}
                  placeholder="Description (optional)"
                  onChangeText={(v) => setCats(cats.map((x, j) => (j === i ? { ...x, description: v } : x)))}
                />
              </View>
            ),
          )}
          <Txt v="small">Switched off: no longer offered. Deleted: gone from the list; past spending in it stays in the reports.</Txt>
          <Button title="Add a category" small variant="ghost" icon="add" onPress={() => setCats([...cats, { name: '', active: true }])} />
          <Button
            title="Save the categories"
            onPress={() =>
              run(() =>
                api(`${base}/categories`, {
                  method: 'PUT',
                  body: {
                    items: cats
                      .filter((c) => c.id || c.name.trim().length >= 2)
                      .map((c) => ({
                        ...(c.id ? { id: c.id } : {}),
                        name: c.name.trim(),
                        description: c.description?.trim() || null,
                        active: c.active,
                        ...(c.remove ? { remove: true } : {}),
                      })),
                  },
                }),
              )
            }
          />
        </View>
      </Section>
    </Screen>
  );
}
