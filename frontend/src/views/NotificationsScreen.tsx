import { dateTimeText } from '../utils/dates';
import React from 'react';
import { RefreshControl } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../models/api';
import { Button, EmptyState, Row, Screen, Section } from '../components/index';

/** Open the screen a notification points to, for example /tasks/<id>. */
export function openLink(navigation: any, link: string | null) {
  if (!link) return;
  const [, kind, id, sub] = link.split('/');
  if (kind === 'mail' && id === 'drafts' && sub) return navigation.navigate('MailCompose', { draftId: sub });
  if (kind === 'today') return navigation.navigate('Main', { screen: 'Today' });
  if (kind === 'visitors') return id === 'gate' ? navigation.navigate('Main', { screen: 'Gate' }) : navigation.navigate('Visitors');
  if (kind === 'knowledge') return id ? navigation.navigate('ArticleDetail', { id }) : navigation.navigate('Knowledge');
  if (kind === 'complaints') return id ? navigation.navigate('ComplaintDetail', { id }) : navigation.navigate('Complaints');
  if (kind === 'documents') return id ? navigation.navigate('DocumentDetail', { id }) : navigation.navigate('Documents');
  if (kind === 'assets') return id ? navigation.navigate('AssetDetail', { id }) : navigation.navigate('Assets');
  if (kind === 'budget') return navigation.navigate('Budget');
  if (kind === 'approvals') return id ? navigation.navigate('ApprovalDetail', { id }) : navigation.navigate('Approvals');
  if (kind === 'projects') return id ? navigation.navigate('ProjectDetail', { id }) : navigation.navigate('Projects');
  if (kind === 'performance') return id ? navigation.navigate('Scorecard', { userId: id }) : navigation.navigate('PerformanceHome');
  if (kind === 'people') return navigation.navigate(id === 'leave' ? 'PeopleHome' : 'PeopleHome');
  if (kind === 'notes' && id) return navigation.navigate('NoteEditor', { id });
  if (kind === 'contacts') return navigation.navigate('Contacts');
  if (kind === 'feedback') return navigation.navigate(id === 'mine' ? 'Feedback' : 'FeedbackAdmin');
  const map: Record<string, string> = {
    tasks: 'TaskDetail',
    directives: 'DirectiveDetail',
    appointments: 'AppointmentDetail',
    letters: 'LetterDetail',
    visits: 'VisitDetail',
    findings: 'FindingDetail',
  };
  if (map[kind] && id) navigation.navigate(map[kind], { id });
}

export function NotificationsScreen({ navigation }: any) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['notifications'], queryFn: () => api<{ items: any[]; unreadCount: number }>('/notifications') });
  const readAll = useMutation({
    mutationFn: () => api('/notifications/read-all', { method: 'POST' }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['notifications'] });
      qc.invalidateQueries({ queryKey: ['today'] });
    },
  });
  const items = q.data?.items ?? [];
  return (
    <Screen
      refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} />}
      footer={
        q.data?.unreadCount ? <Button title="Mark all as read" variant="secondary" onPress={() => readAll.mutate()} loading={readAll.isPending} /> : undefined
      }
    >
      {items.length ? (
        <Section>
          {items.map((n, i) => (
            <Row
              key={n.id}
              icon={n.readAt ? 'notifications-outline' : 'notifications'}
              title={n.title}
              subtitle={[n.body, dateTimeText(n.createdAt)].filter(Boolean).join('\n')}
              last={i === items.length - 1}
              chevron={!!n.link}
              onPress={
                n.link
                  ? () => {
                      if (!n.readAt) api(`/notifications/${n.id}/read`, { method: 'POST' }).then(() => qc.invalidateQueries({ queryKey: ['notifications'] }));
                      openLink(navigation, n.link);
                    }
                  : undefined
              }
            />
          ))}
        </Section>
      ) : q.isLoading ? null : (
        <EmptyState icon="notifications-off-outline" title="No notifications yet" body="Reminders and updates will appear here." />
      )}
    </Screen>
  );
}
