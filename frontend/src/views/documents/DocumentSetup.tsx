import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../models/api';
import { translate, tx } from '../../i18n/index';
import { useTheme } from '../../theme/theme';
import { Banner, Button, Field, IconButton, Screen, Section, Segmented, SwitchRow, Txt, useToast } from '../../components/index';

interface Kind {
  id?: string;
  name: string;
  description: string | null;
  needsSignoff: boolean;
  mustConfirm: boolean;
  active: boolean;
  remove?: boolean;
}
interface Setup {
  settings: { publishBy: 'admin' | 'admin_and_heads'; notifyReaders: boolean };
  types: Kind[];
}

/** Document library rules and kinds of document of one organisation. The organisation admin opens it from Settings; the Super Admin from the organisation. */
export function DocumentSetup({ route }: any) {
  const t = useTheme();
  const qc = useQueryClient();
  const toast = useToast();
  const bankId: string | undefined = route.params?.bankId;
  const base = bankId ? `/platform/banks/${bankId}/documents` : '/documents/setup';
  const q = useQuery({ queryKey: ['documents-setup', bankId ?? 'mine'], queryFn: () => api<{ data: Setup }>(base).then((r) => r.data) });
  const [s, setS] = useState<Setup['settings'] | null>(null);
  const [kinds, setKinds] = useState<Kind[]>([]);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (q.data) {
      setS(q.data.settings);
      setKinds(q.data.types);
    }
  }, [q.data]);
  if (!s) return <Screen>{q.error ? <Banner text={(q.error as any).message} /> : null}</Screen>;
  const run = async (fn: () => Promise<any>) => {
    setError(null);
    try {
      await fn();
      qc.invalidateQueries({ queryKey: ['documents-setup'] });
      qc.invalidateQueries({ queryKey: ['documents'] });
      toast('Saved');
    } catch (e: any) {
      setError(e.message);
    }
  };
  const set = (i: number, p: Partial<Kind>) => setKinds(kinds.map((x, j) => (j === i ? { ...x, ...p } : x)));
  return (
    <Screen>
      <Banner text={error} />
      <Section title="Rules">
        <View style={{ padding: 14, gap: 10 }}>
          <Txt v="label">Who publishes documents</Txt>
          <Segmented
            options={[
              { value: 'admin', label: translate('The admin only') },
              { value: 'admin_and_heads', label: translate('Also heads, for their offices') },
            ]}
            value={s.publishBy}
            onChange={(v) => setS({ ...s, publishBy: v })}
          />
        </View>
        <SwitchRow
          title="Tell readers about new documents"
          subtitle="A notification when a document or a new version is published"
          value={s.notifyReaders}
          onChange={(v) => setS({ ...s, notifyReaders: v })}
        />
        <View style={{ padding: 14 }}>
          <Button title="Save the rules" onPress={() => run(() => api(`${base}/settings`, { method: 'PUT', body: s }))} />
        </View>
      </Section>

      <Section title={tx('Kinds of document ({0})', String(kinds.filter((k) => k.active && !k.remove).length))}>
        <View style={{ padding: 14, gap: 12 }}>
          {kinds.map((k, i) =>
            k.remove ? null : (
              <View
                key={k.id ?? `new${i}`}
                style={{ gap: 4, padding: 10, borderWidth: 1, borderColor: t.c.border, borderRadius: 10, opacity: k.active ? 1 : 0.55 }}
              >
                <View style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-end' }}>
                  <View style={{ flex: 1 }}>
                    <Field label="Name" value={k.name} onChangeText={(v) => set(i, { name: v })} />
                  </View>
                  <IconButton
                    name={k.active ? 'eye-outline' : 'eye-off-outline'}
                    label={k.active ? 'Switch off' : 'Switch on'}
                    onPress={() => set(i, { active: !k.active })}
                  />
                  <IconButton
                    name="trash-outline"
                    label="Delete"
                    onPress={() => setKinds(k.id ? kinds.map((x, j) => (j === i ? { ...x, remove: true } : x)) : kinds.filter((_x, j) => j !== i))}
                  />
                </View>
                <Field label="" value={k.description ?? ''} placeholder="Description (optional)" onChangeText={(v) => set(i, { description: v })} />
                <SwitchRow
                  title="Needs sign-off"
                  subtitle="Goes through Approvals (Document sign-off) before it is published"
                  value={k.needsSignoff}
                  onChange={(v) => set(i, { needsSignoff: v })}
                />
                <SwitchRow title="Readers must confirm" value={k.mustConfirm} onChange={(v) => set(i, { mustConfirm: v })} last />
              </View>
            ),
          )}
          <Button
            title="Add a kind of document"
            small
            variant="ghost"
            icon="add"
            onPress={() => setKinds([...kinds, { name: '', description: null, needsSignoff: false, mustConfirm: false, active: true }])}
          />
          <Txt v="small">Switched off: no longer offered for new documents. Deleted: gone from the list; documents of that kind keep it.</Txt>
          <Button
            title="Save the kinds"
            onPress={() =>
              run(() =>
                api(`${base}/types`, {
                  method: 'PUT',
                  body: {
                    items: kinds
                      .filter((k) => k.id || k.name.trim().length >= 2)
                      .map((k) => ({
                        ...(k.id ? { id: k.id } : {}),
                        name: k.name.trim(),
                        description: k.description?.trim() || null,
                        needsSignoff: k.needsSignoff,
                        mustConfirm: k.mustConfirm,
                        active: k.active,
                        ...(k.remove ? { remove: true } : {}),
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
