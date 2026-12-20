import { isQueued, sendOrQueue } from '../../services/offline';
import { tx } from '../../i18n/index';
import React, { useState } from 'react';
import { View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { TASK_STATUS_LABELS, type TaskStatus } from '@blp/shared';
import { api } from '../../models/api';
import type { Task } from '../../models/types';
import { useAuth } from '../../controllers/AuthContext';
import { friendlyDate, dateTimeText } from '../../utils/dates';
import { useTheme } from '../../theme/theme';
import { Avatar, Badge, Banner, Button, Card, Field, Loading, Row, Screen, Section, Sheet, Txt, useToast } from '../../components/index';

export function TaskDetail({ navigation, route }: any) {
  const t = useTheme();
  const id: string = route.params.id;
  const { me } = useAuth();
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({ queryKey: ['task', id], queryFn: () => api<{ data: Task }>(`/tasks/${id}`).then((r) => r.data) });
  const [comment, setComment] = useState('');
  const [help, setHelp] = useState(false);
  const [helpText, setHelpText] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const refresh = () => ['task', 'tasks', 'today'].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));

  const setStatus = useMutation({
    mutationFn: (v: { status: TaskStatus; comment?: string }) =>
      sendOrQueue(`/tasks/${id}/status`, { body: v }, `${TASK_STATUS_LABELS[v.status]}: ${q.data?.title ?? 'task'}`),
    onSuccess: (r, v) => {
      if (isQueued(r)) {
        qc.setQueryData(['task', id], (t: any) => (t ? { ...t, status: v.status } : t));
        setHelp(false);
        setHelpText('');
        return toast('Saved on this phone. It will be sent when you are online.');
      }
      refresh();
      setHelp(false);
      setHelpText('');
      toast(TASK_STATUS_LABELS[v.status]);
    },
    onError: (e: any) => toast(e.message),
  });
  const addComment = useMutation({
    mutationFn: () => sendOrQueue(`/tasks/${id}/comments`, { body: { body: comment.trim() } }, `Comment on: ${q.data?.title ?? 'task'}`),
    onSuccess: (r) => {
      setComment('');
      if (isQueued(r)) return toast('Saved on this phone. It will be sent when you are online.');
      refresh();
    },
    onError: (e: any) => toast(e.message),
  });
  const remove = useMutation({
    mutationFn: () => api(`/tasks/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      refresh();
      toast('Deleted');
      navigation.goBack();
    },
  });

  if (q.isLoading || !q.data) return <Loading />;
  const task = q.data;
  const isAssignee = task.assigneeId === me!.user.id;
  const isCreator = task.createdBy === me!.user.id;
  const tone = task.status === 'done' ? 'good' : task.status === 'need_help' ? 'bad' : task.status === 'in_progress' ? 'primary' : 'neutral';

  return (
    <Screen>
      <Card style={{ gap: 10 }}>
        <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
          <Badge text={TASK_STATUS_LABELS[task.status]} tone={tone as any} />
          {task.overdue ? <Badge text="Overdue" tone="bad" /> : null}
          {task.priority === 'high' ? <Badge text="High priority" tone="accent" /> : null}
          {task.sourceType === 'directive' ? <Badge text="From a directive" /> : null}
        </View>
        <Txt v="h2">{task.title}</Txt>
        <Txt v="muted">Due {friendlyDate(task.dueDate)}</Txt>
        {task.note ? <Txt>{task.note}</Txt> : null}
      </Card>

      {!task.isPrivate ? (
        <Section>
          <Row icon="person-outline" title={task.creatorName} subtitle="Assigned by" />
          <Row icon="person-circle-outline" title={task.assigneeName} subtitle="Doing it" last />
        </Section>
      ) : null}

      {isAssignee ? (
        <View style={{ gap: 10 }}>
          <Txt v="label">Update the status</Txt>
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <View style={{ flex: 1 }}>
              <Button
                title="In progress"
                variant={task.status === 'in_progress' ? 'primary' : 'secondary'}
                small
                onPress={() => setStatus.mutate({ status: 'in_progress' })}
              />
            </View>
            <View style={{ flex: 1 }}>
              <Button
                title="Done"
                icon="checkmark"
                variant={task.status === 'done' ? 'primary' : 'secondary'}
                small
                onPress={() => setStatus.mutate({ status: 'done' })}
              />
            </View>
          </View>
          {!task.isPrivate ? <Button title="Need help" icon="hand-left-outline" variant="ghost" small onPress={() => setHelp(true)} /> : null}
        </View>
      ) : null}

      {!task.isPrivate ? (
        <Section title="Updates">
          {(task.comments ?? []).length ? (
            task.comments!.map((c, i) => (
              <View
                key={c.id}
                style={{
                  flexDirection: 'row',
                  gap: 12,
                  padding: 14,
                  borderBottomWidth: i === task.comments!.length - 1 ? 0 : 1,
                  borderBottomColor: t.c.border,
                }}
              >
                <Avatar name={c.authorName} size={34} />
                <View style={{ flex: 1, gap: 3 }}>
                  <Txt v="label">
                    {c.authorId === me!.user.id ? 'You' : c.authorName}
                    {c.newStatus ? <Txt v="small"> · marked {TASK_STATUS_LABELS[c.newStatus as TaskStatus]}</Txt> : null}
                  </Txt>
                  {c.body ? <Txt>{c.body}</Txt> : null}
                  <Txt v="small">{dateTimeText(c.createdAt)}</Txt>
                </View>
              </View>
            ))
          ) : (
            <View style={{ padding: 16 }}>
              <Txt v="muted">No updates yet.</Txt>
            </View>
          )}
        </Section>
      ) : null}

      {!task.isPrivate ? (
        <View style={{ gap: 10 }}>
          <Field label="Add an update" value={comment} onChangeText={setComment} multiline placeholder={isAssignee ? 'What did you do?' : 'Ask or remind'} />
          <Button
            title="Send update"
            variant="secondary"
            icon="send"
            disabled={!comment.trim()}
            loading={addComment.isPending}
            onPress={() => addComment.mutate()}
          />
        </View>
      ) : null}

      {isCreator ? (
        <Section title="Manage">
          <Row icon="create-outline" title="Edit task" chevron onPress={() => navigation.navigate('TaskForm', { task })} />
          <Row icon="trash-outline" title="Delete task" danger last onPress={() => setConfirmDelete(true)} />
        </Section>
      ) : null}

      <Sheet visible={help} onClose={() => setHelp(false)} title="What help do you need?">
        <View style={{ padding: 16, gap: 12 }}>
          <Banner text={tx('{0} will be notified.', task.creatorName)} tone="info" />
          <Field label="Message" value={helpText} onChangeText={setHelpText} multiline autoFocus />
          <Button
            title="Send"
            disabled={!helpText.trim()}
            loading={setStatus.isPending}
            onPress={() => setStatus.mutate({ status: 'need_help', comment: helpText.trim() })}
          />
        </View>
      </Sheet>
      <Sheet visible={confirmDelete} onClose={() => setConfirmDelete(false)} title="Delete this task?">
        <View style={{ padding: 16, gap: 10 }}>
          <Txt v="muted">{task.isPrivate ? 'It will be removed from your list.' : `It will also disappear for ${task.assigneeName}.`}</Txt>
          <Button title="Delete" variant="danger" loading={remove.isPending} onPress={() => remove.mutate()} />
          <Button title="Cancel" variant="ghost" onPress={() => setConfirmDelete(false)} />
        </View>
      </Sheet>
    </Screen>
  );
}
