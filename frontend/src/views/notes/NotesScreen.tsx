import { friendlyDate, isoOf } from '../../utils/dates';
import React, { useState } from 'react';
import { RefreshControl, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { NOTE_TYPE_LABELS } from '@blp/shared';
import { api } from '../../models/api';
import type { Note } from '../../models/types';
import { useTheme } from '../../theme/theme';
import { Badge, Button, Card, Chips, EmptyState, Field, Icon, Screen, Segmented, Txt } from '../../components/index';
import { translate, tx } from '../../i18n/index';

export function NotesScreen({ navigation }: any) {
  const t = useTheme();
  const [q, setQ] = useState('');
  const [type, setType] = useState('all');
  const [scope, setScope] = useState<'mine' | 'shared'>('mine');
  const params = new URLSearchParams({ ...(q.trim() ? { q: q.trim() } : {}), ...(type !== 'all' ? { type } : {}), scope });
  const list = useQuery({ queryKey: ['notes', q.trim(), type, scope], queryFn: () => api<{ items: Note[] }>(`/notes?${params}`).then((r) => r.items) });
  return (
    <Screen
      refreshControl={<RefreshControl refreshing={list.isRefetching} onRefresh={() => void list.refetch()} />}
      footer={<Button title="New note" icon="add" onPress={() => navigation.navigate('NoteEditor', {})} />}
    >
      <Segmented
        options={[
          { value: 'mine', label: translate('My notes') },
          { value: 'shared', label: translate('Shared with me') },
        ]}
        value={scope}
        onChange={setScope}
      />
      <Field label="Search" value={q} onChangeText={setQ} autoCapitalize="none" placeholder="Words or a tag" />
      <Chips
        value={type}
        onChange={setType}
        options={[{ value: 'all', label: 'All' }, ...Object.entries(NOTE_TYPE_LABELS).map(([value, label]) => ({ value, label }))]}
      />
      {list.data?.length ? (
        list.data.map((n) => (
          <Card key={n.id} onPress={() => navigation.navigate('NoteEditor', { id: n.id })} style={{ gap: 6 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              {n.pinned ? <Icon name="pin" size={16} color={t.c.accent} /> : null}
              <Txt v="h3" style={{ flex: 1 }} numberOfLines={1}>
                {n.title || n.body.split('\n')[0]}
              </Txt>
              {n.type !== 'quick' ? <Badge text={NOTE_TYPE_LABELS[n.type]} tone={n.type === 'personal' ? 'accent' : 'primary'} /> : null}
            </View>
            <Txt v="muted" numberOfLines={3}>
              {n.title ? n.body : n.body.split('\n').slice(1).join(' ') || ' '}
            </Txt>
            <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
              {n.ownerName ? <Badge text={tx('From {0}', n.ownerName)} tone="accent" /> : null}
              {n.source ? <Badge text={tx('Source: {0}', n.source)} /> : null}
              {n.sharedWith ? <Badge text={tx('Shared with {0}', String(n.sharedWith))} tone="primary" /> : null}
              {n.tags.map((tag) => (
                <Badge key={tag} text={`#${tag}`} />
              ))}
              <Txt v="small" style={{ marginLeft: 'auto' }}>
                {friendlyDate(isoOf(new Date(n.updatedAt)))}
              </Txt>
            </View>
          </Card>
        ))
      ) : list.isLoading ? null : (
        <EmptyState
          icon="reader-outline"
          title={q || type !== 'all' ? 'No notes match' : scope === 'shared' ? 'Nothing shared with you yet' : 'No notes yet'}
          body={
            scope === 'shared'
              ? 'Notes and meeting minutes that colleagues share with you appear here.'
              : 'Write quick notes, ideas and meeting notes. Only you can read them, unless you share one.'
          }
        />
      )}
    </Screen>
  );
}
