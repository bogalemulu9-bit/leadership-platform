import { MODULE_KEYS, MODULE_LABELS, type ModuleKey } from '@blp/shared';
import React, { useState } from 'react';
import { View } from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../models/api';
import { tx } from '../../i18n/index';
import { Banner, Button, Field, Row, Screen, Section, Sheet, Txt, useToast } from '../../components/index';

type Texts = Partial<Record<ModuleKey, { label: string | null; description: string | null }>>;

/** The Super Admin names each module for one organisation (e.g. "Front desk" for Visitors) and writes the line under it. */
export function ModuleTexts({ route }: any) {
  const bankId: string = route.params.bankId;
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({
    queryKey: ['bank', bankId],
    queryFn: () => api<{ data: { name: string; moduleTexts?: Texts } }>(`/platform/banks/${bankId}`).then((r) => r.data),
  });
  const [edit, setEdit] = useState<{ key: ModuleKey; label: string; description: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const texts = q.data?.moduleTexts ?? {};
  const save = async (reset = false) => {
    if (!edit) return;
    setBusy(true);
    setError(null);
    try {
      await api(`/platform/banks/${bankId}/modules/${edit.key}/text`, {
        method: 'PUT',
        body: reset ? { label: null, description: null } : { label: edit.label.trim() || null, description: edit.description.trim() || null },
      });
      qc.invalidateQueries({ queryKey: ['bank', bankId] });
      toast('Saved');
      setEdit(null);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Screen>
      <Txt v="small">{tx('Changes apply to {0} only. Leave a field empty to use the standard name.', q.data?.name ?? '')}</Txt>
      <Section>
        {MODULE_KEYS.map((k, i) => (
          <Row
            key={k}
            title={texts[k]?.label ?? MODULE_LABELS[k]}
            subtitle={[texts[k]?.label ? `${MODULE_LABELS[k]}` : null, texts[k]?.description].filter(Boolean).join(' · ') || undefined}
            chevron
            last={i === MODULE_KEYS.length - 1}
            onPress={() => {
              setError(null);
              setEdit({ key: k, label: texts[k]?.label ?? '', description: texts[k]?.description ?? '' });
            }}
          />
        ))}
      </Section>
      <Sheet visible={!!edit} onClose={() => setEdit(null)} title={edit ? MODULE_LABELS[edit.key] : ''}>
        {edit ? (
          <View style={{ padding: 16, gap: 10 }}>
            <Banner text={error} />
            <Field
              label="Name in this organisation"
              value={edit.label}
              onChangeText={(v) => setEdit({ ...edit, label: v })}
              optional
              placeholder={MODULE_LABELS[edit.key]}
            />
            <Field
              label="Description"
              value={edit.description}
              onChangeText={(v) => setEdit({ ...edit, description: v })}
              optional
              multiline
              placeholder="Shown under the name in the menu"
            />
            <Button title="Save" onPress={() => save()} loading={busy} />
            {texts[edit.key] ? <Button title="Use the standard name" variant="ghost" onPress={() => save(true)} /> : null}
          </View>
        ) : null}
      </Sheet>
    </Screen>
  );
}
