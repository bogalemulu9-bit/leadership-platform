import { tx } from '../../i18n/index';
import React, { useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { DIRECTIVE_STATUS_LABELS, DIRECTIVE_STATUSES, TASK_STATUS_LABELS, type DirectiveStatus, type TaskStatus } from '@blp/shared';
import { api } from '../../models/api';
import type { Directive } from '../../models/types';
import { useAuth } from '../../controllers/AuthContext';
import { friendlyDate } from '../../utils/dates';
import { useTheme } from '../../theme/theme';
import { AuthImage } from '../../components/AuthImage';
import { Badge, Banner, Button, Card, Loading, Row, Screen, Section, Sheet, Txt, useToast } from '../../components/index';

export function DirectiveDetail({ navigation, route }: any) {
  const t = useTheme();
  const id: string = route.params.id;
  const { me } = useAuth();
  const qc = useQueryClient();
  const toast = useToast();
  const [confirm, setConfirm] = useState(false);
  const q = useQuery({
    queryKey: ['directive', id],
    queryFn: () => api<{ data: Directive & { fileId: string | null } }>(`/directives/${id}`).then((r) => r.data),
  });
  const refresh = () => ['directive', 'directives', 'today'].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
  const setStatus = useMutation({
    mutationFn: (status: DirectiveStatus) => api(`/directives/${id}/status`, { body: { status } }),
    onSuccess: (_d, s) => {
      refresh();
      toast(DIRECTIVE_STATUS_LABELS[s]);
    },
    onError: (e: any) => toast(e.message),
  });
  const remove = useMutation({
    mutationFn: () => api(`/directives/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      refresh();
      navigation.goBack();
    },
    onError: (e: any) => toast(e.message),
  });
  if (q.isLoading || !q.data) return <Loading />;
  const d = q.data;
  const finished = d.status === 'done' || d.status === 'reported';
  const canTask = me?.modules.includes('tasks') && me.permissions.includes('tasks.use');

  return (
    <Screen>
      <Card style={{ gap: 8 }}>
        <Txt v="small" color={d.overdue ? t.c.danger : t.c.muted}>
          {d.overdue ? `Overdue · ${friendlyDate(d.dueDate)}` : tx('Due {0}', friendlyDate(d.dueDate))}
        </Txt>
        <Txt v="h2">{d.title}</Txt>
        <Txt v="muted">
          From {d.fromName}
          {d.memoNumber ? ` · Memo ${d.memoNumber}` : ''}
        </Txt>
        {d.note ? <Txt>{d.note}</Txt> : null}
      </Card>

      {d.allTasksDone && !finished ? <Banner tone="good" text="All linked tasks are done. Mark the directive as done?" /> : null}

      <View style={{ gap: 8 }}>
        <Txt v="label">Status</Txt>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
          {DIRECTIVE_STATUSES.map((s) => {
            const on = d.status === s;
            return (
              <Pressable
                key={s}
                onPress={() => setStatus.mutate(s)}
                accessibilityRole="button"
                accessibilityState={{ selected: on }}
                style={{
                  minHeight: 40,
                  paddingHorizontal: 14,
                  borderRadius: 20,
                  justifyContent: 'center',
                  backgroundColor: on ? t.c.primary : t.c.surface,
                  borderWidth: 1,
                  borderColor: on ? t.c.primary : t.c.border,
                }}
              >
                <Txt v="label" color={on ? t.c.onPrimary : t.c.text}>
                  {DIRECTIVE_STATUS_LABELS[s]}
                </Txt>
              </Pressable>
            );
          })}
        </ScrollView>
      </View>

      <Section>
        <Row icon="person-outline" title={d.assigneeName ?? 'Not assigned yet'} subtitle="Responsible" />
        <Row icon="create-outline" title={d.creatorName ?? ''} subtitle="Recorded by" last />
      </Section>

      {d.fileId ? (
        <Card>
          <Txt v="label">Letter</Txt>
          <AuthImage fileId={d.fileId} style={{ width: '100%', height: 260 }} label="Photo of the letter" />
        </Card>
      ) : null}

      {canTask ? (
        <Section title={`Tasks${d.tasks?.length ? ` (${d.tasks.filter((x) => x.status === 'done').length}/${d.tasks.length} done)` : ''}`}>
          {(d.tasks ?? []).map((task) => (
            <Row
              key={task.id}
              icon={task.status === 'done' ? 'checkmark-circle' : 'ellipse-outline'}
              iconColor={task.status === 'done' ? t.c.success : undefined}
              title={task.title}
              subtitle={`${task.assigneeName} · ${TASK_STATUS_LABELS[task.status as TaskStatus]} · ${friendlyDate(task.dueDate)}`}
              chevron
              onPress={() => navigation.navigate('TaskDetail', { id: task.id })}
            />
          ))}
          <Row
            icon="add"
            title="Add a task for this directive"
            chevron
            last
            onPress={() => navigation.navigate('TaskForm', { from: { kind: 'directive', id: d.id }, title: d.title, assign: true })}
          />
        </Section>
      ) : null}

      <View style={{ gap: 10 }}>
        <Button title="Edit" variant="secondary" icon="create-outline" onPress={() => navigation.navigate('DirectiveForm', { directive: d })} />
        {d.createdBy === me?.user.id ? <Button title="Delete" variant="ghost" onPress={() => setConfirm(true)} /> : null}
      </View>
      <Sheet visible={confirm} onClose={() => setConfirm(false)} title="Delete this directive?">
        <View style={{ padding: 16, gap: 10 }}>
          <Txt v="muted">Linked tasks stay, but lose the link.</Txt>
          <Button title="Delete" variant="danger" loading={remove.isPending} onPress={() => remove.mutate()} />
          <Button title="Cancel" variant="ghost" onPress={() => setConfirm(false)} />
        </View>
      </Sheet>
      {!d.tasks?.length && !finished ? <Badge text="Tip: break it into tasks for your team" /> : null}
    </Screen>
  );
}
