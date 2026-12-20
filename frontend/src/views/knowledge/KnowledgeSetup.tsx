import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../models/api';
import { translate, tx } from '../../i18n/index';
import { Banner, Button, Field, IconButton, Screen, Section, Segmented, SwitchRow, Txt, useToast } from '../../components/index';

interface TopicItem {
  id?: string;
  name: string;
  description: string | null;
  active: boolean;
  remove?: boolean;
}
interface Setup {
  settings: { writeBy: 'everyone' | 'heads' | 'admin'; reviewRequired: boolean };
  topics: TopicItem[];
}

/** Knowledge base rules and topics of one organisation. The organisation admin opens it from Settings; the Super Admin from the organisation. */
export function KnowledgeSetup({ route }: any) {
  const qc = useQueryClient();
  const toast = useToast();
  const bankId: string | undefined = route.params?.bankId;
  const base = bankId ? `/platform/banks/${bankId}/knowledge` : '/knowledge/setup';
  const q = useQuery({ queryKey: ['knowledge-setup', bankId ?? 'mine'], queryFn: () => api<{ data: Setup }>(base).then((r) => r.data) });
  const [s, setS] = useState<Setup['settings'] | null>(null);
  const [topics, setTopics] = useState<TopicItem[]>([]);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (q.data) {
      setS(q.data.settings);
      setTopics(q.data.topics);
    }
  }, [q.data]);
  if (!s) return <Screen>{q.error ? <Banner text={(q.error as any).message} /> : null}</Screen>;
  const run = async (fn: () => Promise<any>) => {
    setError(null);
    try {
      await fn();
      qc.invalidateQueries({ queryKey: ['knowledge-setup'] });
      qc.invalidateQueries({ queryKey: ['knowledge'] });
      toast('Saved');
    } catch (e: any) {
      setError(e.message);
    }
  };
  const set = (i: number, p: Partial<TopicItem>) => setTopics(topics.map((x, j) => (j === i ? { ...x, ...p } : x)));
  return (
    <Screen>
      <Banner text={error} />
      <Section title="Rules">
        <View style={{ padding: 14, gap: 10 }}>
          <Txt v="label">Who writes articles</Txt>
          <Segmented
            options={[
              { value: 'everyone', label: translate('Everyone') },
              { value: 'heads', label: translate('Heads only') },
              { value: 'admin', label: translate('The admin only') },
            ]}
            value={s.writeBy}
            onChange={(v) => setS({ ...s, writeBy: v })}
          />
        </View>
        <SwitchRow
          title="Articles by staff are checked first"
          subtitle="A head above them, or the admin, publishes it or sends it back"
          value={s.reviewRequired}
          onChange={(v) => setS({ ...s, reviewRequired: v })}
        />
        <View style={{ padding: 14 }}>
          <Button title="Save the rules" onPress={() => run(() => api(`${base}/settings`, { method: 'PUT', body: s }))} />
        </View>
      </Section>
      <Section title={tx('Topics ({0})', String(topics.filter((t) => t.active && !t.remove).length))}>
        <View style={{ padding: 14, gap: 8 }}>
          {topics.map((t, i) =>
            t.remove ? null : (
              <View key={t.id ?? `new${i}`} style={{ gap: 4, opacity: t.active ? 1 : 0.55 }}>
                <View style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-end' }}>
                  <View style={{ flex: 1 }}>
                    <Field label="" value={t.name} onChangeText={(v) => set(i, { name: v })} />
                  </View>
                  <IconButton
                    name={t.active ? 'eye-outline' : 'eye-off-outline'}
                    label={t.active ? 'Switch off' : 'Switch on'}
                    onPress={() => set(i, { active: !t.active })}
                  />
                  <IconButton
                    name="trash-outline"
                    label="Delete"
                    onPress={() => setTopics(t.id ? topics.map((x, j) => (j === i ? { ...x, remove: true } : x)) : topics.filter((_x, j) => j !== i))}
                  />
                </View>
                <Field label="" value={t.description ?? ''} placeholder="Description (optional)" onChangeText={(v) => set(i, { description: v })} />
              </View>
            ),
          )}
          <Button title="Add a topic" small variant="ghost" icon="add" onPress={() => setTopics([...topics, { name: '', description: null, active: true }])} />
          <Txt v="small">Switched off: no longer offered for new articles. Deleted: gone from the list; its articles keep it.</Txt>
          <Button
            title="Save the topics"
            onPress={() =>
              run(() =>
                api(`${base}/topics`, {
                  method: 'PUT',
                  body: {
                    items: topics
                      .filter((t) => t.id || t.name.trim().length >= 2)
                      .map((t) => ({
                        ...(t.id ? { id: t.id } : {}),
                        name: t.name.trim(),
                        description: t.description?.trim() || null,
                        active: t.active,
                        ...(t.remove ? { remove: true } : {}),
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
