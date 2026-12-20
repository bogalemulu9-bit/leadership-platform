import { tx } from '../../i18n/index';
import React, { useState } from 'react';
import { RefreshControl, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { DIRECTIVE_STATUS_LABELS } from '@blp/shared';
import { api } from '../../models/api';
import type { Directive } from '../../models/types';
import { friendlyDate } from '../../utils/dates';
import { useTheme } from '../../theme/theme';
import { Badge, Button, Card, Chips, EmptyState, Screen, Txt } from '../../components/index';

export function DirectivesScreen({ navigation }: any) {
  const t = useTheme();
  const [status, setStatus] = useState<'open' | 'done'>('open');
  const q = useQuery({ queryKey: ['directives', status], queryFn: () => api<{ items: Directive[] }>(`/directives?status=${status}`).then((r) => r.items) });
  return (
    <Screen
      refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} />}
      footer={<Button title="Record a directive" icon="add" onPress={() => navigation.navigate('DirectiveForm', {})} />}
    >
      <Chips
        value={status}
        onChange={setStatus}
        options={[
          { value: 'open', label: 'Open' },
          { value: 'done', label: 'Done' },
        ]}
      />
      {q.data?.length ? (
        q.data.map((d) => (
          <Card
            key={d.id}
            onPress={() => navigation.navigate('DirectiveDetail', { id: d.id })}
            style={{ gap: 6, borderLeftWidth: 4, borderLeftColor: d.overdue ? t.c.danger : t.c.link }}
          >
            <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
              <Txt v="small" style={{ flex: 1 }} color={d.overdue ? t.c.danger : t.c.muted}>
                {d.overdue ? `Overdue · ${friendlyDate(d.dueDate)}` : tx('Due {0}', friendlyDate(d.dueDate))}
              </Txt>
              <Badge text={DIRECTIVE_STATUS_LABELS[d.status]} tone={d.status === 'done' || d.status === 'reported' ? 'good' : 'primary'} />
            </View>
            <Txt v="h3" numberOfLines={2}>
              {d.title}
            </Txt>
            <Txt v="muted">
              From {d.fromName}
              {d.memoNumber ? ` · ${d.memoNumber}` : ''}
            </Txt>
            <Txt v="small">
              {d.assigneeName ? `With ${d.assigneeName}` : 'Not assigned'}
              {d.taskCount ? ` · ${d.tasksDone}/${d.taskCount} tasks done` : ''}
            </Txt>
          </Card>
        ))
      ) : q.isLoading ? null : (
        <EmptyState
          icon="flag-outline"
          title={status === 'open' ? 'No open directives' : 'Nothing finished yet'}
          body="Record each letter or instruction from Head Office with its due date."
        />
      )}
    </Screen>
  );
}
