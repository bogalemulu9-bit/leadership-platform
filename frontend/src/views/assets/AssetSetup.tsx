import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../models/api';
import { translate, tx } from '../../i18n/index';
import { Banner, Button, Field, IconButton, Screen, Section, Segmented, SwitchRow, Txt, useToast } from '../../components/index';

interface Setup {
  settings: { manageBy: 'admin' | 'admin_and_heads'; repairApproval: boolean };
  categories: { id?: string; name: string; description?: string | null; serviceMonths: number | null; active: boolean; remove?: boolean }[];
}

/** Asset rules and categories of one organisation. The organisation admin opens it from Settings; the Super Admin from the organisation. */
export function AssetSetup({ route }: any) {
  const qc = useQueryClient();
  const toast = useToast();
  const bankId: string | undefined = route.params?.bankId;
  const base = bankId ? `/platform/banks/${bankId}/assets` : '/assets/setup';
  const q = useQuery({ queryKey: ['assets-setup', bankId ?? 'mine'], queryFn: () => api<{ data: Setup }>(base).then((r) => r.data) });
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
      qc.invalidateQueries({ queryKey: ['assets-setup'] });
      qc.invalidateQueries({ queryKey: ['assets'] });
      toast('Saved');
    } catch (e: any) {
      setError(e.message);
    }
  };
  const set = (i: number, p: Partial<Setup['categories'][number]>) => setCats(cats.map((x, j) => (j === i ? { ...x, ...p } : x)));
  return (
    <Screen>
      <Banner text={error} />
      <Section title="Rules">
        <View style={{ padding: 14, gap: 10 }}>
          <Txt v="label">Who adds and changes assets</Txt>
          <Segmented
            options={[
              { value: 'admin', label: translate('The admin only') },
              { value: 'admin_and_heads', label: translate('Also heads, for their offices') },
            ]}
            value={s.manageBy}
            onChange={(v) => setS({ ...s, manageBy: v })}
          />
        </View>
        <SwitchRow
          title="Repairs need approval"
          subtitle="A problem reported with a cost goes to Approvals as a Repair request"
          value={s.repairApproval}
          onChange={(v) => setS({ ...s, repairApproval: v })}
        />
        <View style={{ padding: 14 }}>
          <Button title="Save the rules" onPress={() => run(() => api(`${base}/settings`, { method: 'PUT', body: s }))} />
        </View>
      </Section>

      <Section title={tx('Categories ({0})', String(cats.filter((c) => c.active).length))}>
        <View style={{ padding: 14, gap: 8 }}>
          <Txt v="small">Service every … months: the next service date is set from it. Leave it empty for no regular service.</Txt>
          {cats.map((c, i) =>
            c.remove ? null : (
              <View key={c.id ?? `new${i}`} style={{ gap: 4, opacity: c.active ? 1 : 0.5 }}>
                <View style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-end' }}>
                  <View style={{ flex: 3 }}>
                    <Field label={i === 0 ? 'Category' : ''} value={c.name} onChangeText={(v) => set(i, { name: v })} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Field
                      label={i === 0 ? 'Months' : ''}
                      value={c.serviceMonths ? String(c.serviceMonths) : ''}
                      onChangeText={(v) => set(i, { serviceMonths: Math.min(60, Number(v.replace(/\D/g, ''))) || null })}
                      keyboardType="number-pad"
                    />
                  </View>
                  <IconButton
                    name={c.active ? 'eye-outline' : 'eye-off-outline'}
                    label={c.active ? 'Switch off' : 'Switch on'}
                    onPress={() => set(i, { active: !c.active })}
                  />
                  <IconButton
                    name="trash-outline"
                    label="Delete"
                    onPress={() => setCats(c.id ? cats.map((x, j) => (j === i ? { ...x, remove: true } : x)) : cats.filter((_x, j) => j !== i))}
                  />
                </View>
                <Field label="" value={c.description ?? ''} placeholder="Description (optional)" onChangeText={(v) => set(i, { description: v })} />
              </View>
            ),
          )}
          <Button title="Add a category" small variant="ghost" icon="add" onPress={() => setCats([...cats, { name: '', serviceMonths: null, active: true }])} />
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
                        serviceMonths: c.serviceMonths,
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
