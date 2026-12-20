import { isQueued, sendOrQueue } from '../../services/offline';
import React, { useState } from 'react';
import { RefreshControl } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../models/api';
import type { Task } from '../../models/types';
import { useAuth } from '../../controllers/AuthContext';
import { Button, Chips, EmptyState, Screen, Section, Segmented, useToast } from '../../components/index';
import { TaskRow } from './TaskRow';

type View = 'mine' | 'received' | 'assigned';

export function TasksScreen({ navigation }: any) {
  const { me } = useAuth();
  const qc = useQueryClient();
  const toast = useToast();
  const canAssign = !!me?.permissions.includes('tasks.assign');
  const [view, setView] = useState<View>('mine');
  const [status, setStatus] = useState<'open' | 'done'>('open');
  const q = useQuery({ queryKey: ['tasks', view, status], queryFn: () => api<{ items: Task[] }>(`/tasks?view=${view}&status=${status}`).then((r) => r.items) });
  const tick = useMutation({
    mutationFn: (task: Task) =>
      sendOrQueue(
        `/tasks/${task.id}/status`,
        { body: { status: task.status === 'done' ? 'in_progress' : 'done' } },
        `${task.status === 'done' ? 'Open again' : 'Done'}: ${task.title}`,
      ),
    onSuccess: (r, task) => {
      if (isQueued(r)) {
        // Show it as done now; the server hears about it when the phone is online.
        qc.setQueriesData<Task[]>({ queryKey: ['tasks'] }, (list) =>
          list?.map((x) => (x.id === task.id ? { ...x, status: task.status === 'done' ? 'in_progress' : 'done' } : x)),
        );
        return toast('Saved on this phone. It will be sent when you are online.');
      }
      qc.invalidateQueries({ queryKey: ['tasks'] });
      qc.invalidateQueries({ queryKey: ['today'] });
      toast(task.status === 'done' ? 'Opened again' : 'Done');
    },
    onError: (e: any) => toast(e.message),
  });

  const views = [
    { value: 'mine' as View, label: 'My to-do' },
    { value: 'received' as View, label: 'For me' },
    ...(canAssign ? [{ value: 'assigned' as View, label: 'I assigned' }] : []),
  ];
  const items = q.data ?? [];
  const empty = {
    mine: { title: 'Nothing to do', body: 'Add things you need to remember. Only you see them.' },
    received: { title: 'No tasks for you', body: 'Tasks your managers give you appear here.' },
    assigned: { title: 'No tasks assigned', body: 'Give a task to someone in your team and follow it here.' },
  }[view];

  return (
    <Screen
      refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} />}
      footer={
        <Button
          title={view === 'assigned' ? 'Assign a task' : 'Add task'}
          icon="add"
          onPress={() => navigation.navigate('TaskForm', { assign: view === 'assigned' })}
        />
      }
    >
      <Segmented value={view} onChange={setView} options={views} />
      <Chips
        value={status}
        onChange={setStatus}
        options={[
          { value: 'open', label: 'Open' },
          { value: 'done', label: 'Done' },
        ]}
      />
      {items.length ? (
        <Section>
          {items.map((task, i) => (
            <TaskRow
              key={task.id}
              task={task}
              meId={me!.user.id}
              last={i === items.length - 1}
              onPress={() => navigation.navigate('TaskDetail', { id: task.id })}
              onTick={() => tick.mutate(task)}
            />
          ))}
        </Section>
      ) : q.isLoading ? null : (
        <EmptyState
          icon="checkmark-done-outline"
          title={status === 'done' ? 'Nothing finished yet' : empty.title}
          body={status === 'done' ? undefined : empty.body}
        />
      )}
    </Screen>
  );
}
