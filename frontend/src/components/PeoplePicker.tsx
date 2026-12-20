import React, { useState } from 'react';
import { Pressable, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { api } from '../models/api';
import type { Colleague } from '../models/types';
import { translate } from '../i18n/index';
import { Badge, Field, Icon, Row, Section, Txt } from './index';
import { useTheme } from '../theme/theme';

/**
 * Choose colleagues (for sharing a note or sending a contact). `withEdit` adds a "can edit" switch per person.
 * value: userId → canEdit.
 */
export function PeoplePicker({
  value,
  onChange,
  withEdit,
}: {
  value: Record<string, boolean>;
  onChange: (v: Record<string, boolean>) => void;
  withEdit?: boolean;
}) {
  const t = useTheme();
  const [q, setQ] = useState('');
  const people = useQuery({ queryKey: ['notes', 'people'], queryFn: () => api<{ items: Colleague[] }>('/notes/people').then((r) => r.items) });
  const text = q.trim().toLowerCase();
  const list = (people.data ?? []).filter((p) => !text || `${p.name} ${p.title} ${p.office}`.toLowerCase().includes(text));
  const chosen = (people.data ?? []).filter((p) => p.id in value);
  const toggle = (id: string) => {
    const v = { ...value };
    if (id in v) delete v[id];
    else v[id] = false;
    onChange(v);
  };
  return (
    <View style={{ gap: 10 }}>
      {chosen.length ? (
        <Section title={translate('Chosen')}>
          {chosen.map((p, i) => (
            <Row
              key={p.id}
              title={p.name}
              subtitle={p.title}
              last={i === chosen.length - 1}
              right={
                <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
                  {withEdit ? (
                    <Pressable accessibilityRole="button" onPress={() => onChange({ ...value, [p.id]: !value[p.id] })}>
                      <Badge text={translate(value[p.id] ? 'Can edit' : 'Can read')} tone={value[p.id] ? 'primary' : 'neutral'} />
                    </Pressable>
                  ) : null}
                  <Pressable accessibilityRole="button" accessibilityLabel={translate('Remove')} onPress={() => toggle(p.id)} hitSlop={8}>
                    <Icon name="close-circle" size={22} color={t.c.muted} />
                  </Pressable>
                </View>
              }
            />
          ))}
        </Section>
      ) : null}
      {withEdit && chosen.length ? <Txt v="small">Tap “Can read” to let a person edit too.</Txt> : null}
      <Field label="Find a person" value={q} onChangeText={setQ} optional placeholder="Name, position or office" />
      <Section>
        {list.slice(0, 40).map((p, i, a) => (
          <Row
            key={p.id}
            icon="person-circle-outline"
            title={p.name}
            subtitle={[p.title, p.office].filter(Boolean).join(' · ')}
            right={p.id in value ? <Icon name="checkmark-circle" size={22} color={t.c.primary} /> : null}
            last={i === a.length - 1}
            onPress={() => toggle(p.id)}
          />
        ))}
        {!list.length && !people.isLoading ? <Row title="Nobody found" last /> : null}
      </Section>
    </View>
  );
}
