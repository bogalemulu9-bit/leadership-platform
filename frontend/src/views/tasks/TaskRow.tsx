import { tx } from '../../i18n/index';
import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { TASK_STATUS_LABELS } from '@blp/shared';
import type { Task } from '../../models/types';
import { friendlyDate } from '../../utils/dates';
import { useTheme } from '../../theme/theme';
import { Badge, Icon, Txt } from '../../components/index';

/** One task line: tick circle (for your own tasks), title, due date and who it is from or for. */
export function TaskRow({ task, meId, onPress, onTick, last }: { task: Task; meId: string; onPress: () => void; onTick?: () => void; last?: boolean }) {
  const t = useTheme();
  const done = task.status === 'done';
  const mineToDo = task.assigneeId === meId;
  const who = task.isPrivate ? null : mineToDo ? tx('From {0}', task.creatorName) : tx('To {0}', task.assigneeName);
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => ({
        minHeight: 64,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        paddingHorizontal: 14,
        paddingVertical: 10,
        backgroundColor: pressed ? t.c.surfaceAlt : 'transparent',
        borderBottomWidth: last ? 0 : StyleSheet.hairlineWidth,
        borderBottomColor: t.c.border,
      })}
    >
      {mineToDo && onTick ? (
        <Pressable
          onPress={onTick}
          hitSlop={10}
          accessibilityRole="checkbox"
          accessibilityState={{ checked: done }}
          accessibilityLabel={done ? 'Mark as not done' : 'Mark as done'}
        >
          <Icon name={done ? 'checkmark-circle' : 'ellipse-outline'} size={28} color={done ? t.c.success : task.overdue ? t.c.danger : t.c.muted} />
        </Pressable>
      ) : (
        <Icon name={done ? 'checkmark-circle' : 'arrow-redo-outline'} size={24} color={done ? t.c.success : t.c.muted} />
      )}
      <View style={{ flex: 1, gap: 3 }}>
        <Txt numberOfLines={2} style={done ? { textDecorationLine: 'line-through', color: t.c.muted } : undefined}>
          {task.title}
        </Txt>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <Txt v="small" color={task.overdue ? t.c.danger : t.c.muted} style={task.overdue ? { fontWeight: '700' } : undefined}>
            {task.overdue ? `Overdue · ${friendlyDate(task.dueDate)}` : friendlyDate(task.dueDate)}
          </Txt>
          {who ? <Txt v="small">· {who}</Txt> : null}
          {task.priority === 'high' && !done ? <Badge text="High" tone="accent" /> : null}
          {task.status === 'in_progress' || task.status === 'need_help' ? (
            <Badge text={TASK_STATUS_LABELS[task.status]} tone={task.status === 'need_help' ? 'bad' : 'primary'} />
          ) : null}
        </View>
      </View>
    </Pressable>
  );
}
