import { isQueued, sendOrQueue } from '../../services/offline';
import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../models/api';
import type { Assignee, Task } from '../../models/types';
import { useAuth } from '../../controllers/AuthContext';
import { todayISO } from '../../utils/dates';
import { Banner, Button, Field, MoreDetails, Screen, Segmented, Select, formErrors, useFormState, useToast } from '../../components/index';
import { DateField } from '../../components/DateTime';

/**
 * Add or edit a task. Mandatory: the task, due date, and who does it (default: me).
 * route.params: { task?: Task, title?: string, from?: { kind: 'directive' | 'note' | 'finding', id: string }, assign?: boolean }
 */
export function TaskForm({ navigation, route }: any) {
  const editing: Task | undefined = route.params?.task;
  const from: { kind: 'directive' | 'note' | 'finding'; id: string } | undefined = route.params?.from;
  const { me } = useAuth();
  const qc = useQueryClient();
  const toast = useToast();
  const canAssign = !!me?.permissions.includes('tasks.assign');
  const people = useQuery({
    enabled: canAssign,
    queryKey: ['assignees'],
    queryFn: () => api<{ items: Assignee[] }>('/tasks/assignees').then((r) => r.items),
  });
  const [title, setTitle] = useState(editing?.title ?? route.params?.title ?? '');
  const [dueDate, setDueDate] = useState<string | null>(editing?.dueDate ?? todayISO());
  const [assigneeId, setAssigneeId] = useState<string>(editing?.assigneeId ?? (route.params?.assign ? '' : me!.user.id));
  const [priority, setPriority] = useState<'low' | 'normal' | 'high'>(editing?.priority ?? 'normal');
  const [note, setNote] = useState(editing?.note ?? '');
  const [busy, setBusy] = useState(false);
  const { err, setErr, bind } = useFormState();

  const submit = async () => {
    const fields: Record<string, string> = {};
    if (title.trim().length < 2) fields.title = 'Write the task';
    if (!dueDate) fields.dueDate = 'Choose a date';
    if (!assigneeId) fields.assigneeId = 'Choose who does it';
    if (Object.keys(fields).length) return setErr({ banner: '', fields });
    setBusy(true);
    try {
      const body = { title: title.trim(), dueDate, assigneeId, priority, note: note.trim() || null };
      let r: unknown = null;
      if (editing) r = await sendOrQueue(`/tasks/${editing.id}`, { method: 'PATCH', body }, `Change task: ${body.title}`);
      else if (from?.kind === 'directive') await api(`/directives/${from.id}/tasks`, { body });
      else if (from?.kind === 'finding') await api(`/findings/${from.id}/tasks`, { body: { title: body.title, dueDate, assigneeId } });
      else if (from?.kind === 'note') await api(`/notes/${from.id}/to-task`, { body: { title: body.title, dueDate, assigneeId } });
      else r = await sendOrQueue('/tasks', { body }, `New task: ${body.title}`);
      if (isQueued(r)) {
        toast('Saved on this phone. It will be sent when you are online.');
        return navigation.goBack();
      }
      ['tasks', 'today', 'directive', 'directives', 'finding'].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
      if (editing) qc.invalidateQueries({ queryKey: ['task', editing.id] });
      toast(editing ? 'Saved' : assigneeId === me!.user.id ? 'Task added' : 'Task sent');
      navigation.goBack();
    } catch (e) {
      setErr(formErrors(e));
    } finally {
      setBusy(false);
    }
  };

  const options = [
    { value: me!.user.id, label: 'Me', sub: 'Private to-do: only you see it' },
    ...(people.data ?? []).map((p) => ({ value: p.id, label: p.fullName, sub: `${p.roleLabel}${p.unitName ? ` · ${p.unitName}` : ''}` })),
  ];
  return (
    <Screen footer={<Button title={editing ? 'Save' : assigneeId && assigneeId !== me!.user.id ? 'Send task' : 'Add task'} onPress={submit} loading={busy} />}>
      <Banner text={err?.banner} />
      <Field
        label="Task"
        value={title}
        onChangeText={bind('title', setTitle)}
        multiline
        error={err?.fields.title}
        placeholder="What needs to be done?"
        autoFocus={!editing && !route.params?.title}
      />
      <DateField label="Due" value={dueDate} onChange={bind('dueDate', setDueDate)} error={err?.fields.dueDate} />
      {canAssign ? (
        <Select label="Who does it" value={assigneeId || null} options={options} onChange={bind('assigneeId', setAssigneeId)} error={err?.fields.assigneeId} />
      ) : null}
      <MoreDetails>
        <Segmented
          label="Priority"
          value={priority}
          onChange={setPriority}
          options={[
            { value: 'low', label: 'Low' },
            { value: 'normal', label: 'Normal' },
            { value: 'high', label: 'High' },
          ]}
        />
        <Field label="Note" value={note} onChangeText={setNote} multiline optional />
      </MoreDetails>
    </Screen>
  );
}
