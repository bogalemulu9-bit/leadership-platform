import { tx } from '../../i18n/index';
import React, { useState } from 'react';
import { RefreshControl, View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../models/api';
import type { DueReport } from '../../models/types';
import { addDaysISO, friendlyDate, todayISO } from '../../utils/dates';
import { useTheme } from '../../theme/theme';
import { Badge, Button, EmptyState, Icon, Row, Screen, Section, Sheet, Txt, useToast } from '../../components/index';

interface Schedule {
  id: string;
  name: string;
  recipient: string | null;
  repeat: 'weekly' | 'monthly' | 'quarterly' | 'once';
  day: number | null;
  startDate: string;
}

const WEEKDAY = ['', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
export function repeatText(s: Pick<Schedule, 'repeat' | 'day' | 'startDate'>) {
  if (s.repeat === 'weekly') return `Every ${WEEKDAY[s.day ?? 1]}`;
  const d = s.day === 31 ? 'the last day' : `day ${s.day}`;
  if (s.repeat === 'monthly') return `Monthly, on ${d}`;
  if (s.repeat === 'quarterly') return `Quarterly, on ${d} of Jan, Apr, Jul, Oct`;
  return `Once, on ${friendlyDate(s.startDate)}`;
}

export function ReportsScreen({ navigation }: any) {
  const t = useTheme();
  const qc = useQueryClient();
  const toast = useToast();
  const today = todayISO();
  const due = useQuery({
    queryKey: ['reports-due', 'list'],
    queryFn: () => api<{ items: DueReport[] }>(`/reports/due?from=${today}&to=${addDaysISO(today, 45)}`).then((r) => r.items),
  });
  const schedules = useQuery({ queryKey: ['report-schedules'], queryFn: () => api<{ items: Schedule[] }>('/reports/schedules').then((r) => r.items) });
  const [manage, setManage] = useState<Schedule | null>(null);
  const refresh = () => ['reports-due', 'report-schedules', 'today'].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
  const toggle = useMutation({
    mutationFn: (r: DueReport) =>
      api(r.status === 'submitted' ? '/reports/unsubmit' : '/reports/submit', { body: { scheduleId: r.scheduleId, dueDate: r.dueDate } }),
    onSuccess: (_d, r) => {
      refresh();
      toast(r.status === 'submitted' ? 'Marked as not sent' : 'Marked as sent');
    },
    onError: (e: any) => toast(e.message),
  });
  const stop = useMutation({
    mutationFn: (id: string) => api(`/reports/schedules/${id}`, { method: 'PATCH', body: { isActive: false } }),
    onSuccess: () => {
      refresh();
      setManage(null);
      toast('Report removed');
    },
  });

  const items = due.data ?? [];
  const groups = [
    { title: 'Late', items: items.filter((r) => r.status === 'late') },
    { title: 'This week', items: items.filter((r) => r.status !== 'late' && r.dueDate <= addDaysISO(today, 6)) },
    { title: 'Later', items: items.filter((r) => r.status !== 'late' && r.dueDate > addDaysISO(today, 6)) },
  ].filter((g) => g.items.length);

  return (
    <Screen
      refreshControl={<RefreshControl refreshing={due.isRefetching} onRefresh={() => void due.refetch()} />}
      footer={<Button title="Add a report" icon="add" onPress={() => navigation.navigate('ReportForm')} />}
    >
      {groups.length ? (
        groups.map((g) => (
          <Section key={g.title} title={g.title}>
            {g.items.map((r, i) => (
              <Row
                key={r.scheduleId + r.dueDate}
                title={r.name}
                subtitle={`${friendlyDate(r.dueDate)}${r.recipient ? ` · ${tx('To {0}', r.recipient)}` : ''}`}
                last={i === g.items.length - 1}
                right={
                  <Button
                    small
                    title={r.status === 'submitted' ? 'Sent' : 'Mark sent'}
                    icon={r.status === 'submitted' ? 'checkmark' : undefined}
                    variant={r.status === 'submitted' ? 'secondary' : r.status === 'late' ? 'danger' : 'primary'}
                    onPress={() => toggle.mutate(r)}
                  />
                }
              />
            ))}
          </Section>
        ))
      ) : due.isLoading ? null : (
        <EmptyState
          icon="document-text-outline"
          title="No reports due"
          body="Add the weekly, monthly and quarterly reports you send to Head Office. Reminders come before each one."
        />
      )}

      {schedules.data?.length ? (
        <Section title="My reports">
          {schedules.data.map((s, i) => (
            <Row
              key={s.id}
              icon="repeat-outline"
              title={s.name}
              subtitle={repeatText(s)}
              chevron
              last={i === schedules.data!.length - 1}
              onPress={() => setManage(s)}
            />
          ))}
        </Section>
      ) : null}

      <Sheet visible={!!manage} onClose={() => setManage(null)} title={manage?.name ?? ''}>
        {manage ? (
          <View style={{ padding: 16, gap: 10 }}>
            <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
              <Icon name="repeat-outline" color={t.c.link} />
              <Txt>{repeatText(manage)}</Txt>
            </View>
            {manage.recipient ? <Badge text={tx('To {0}', manage.recipient)} /> : null}
            <Button title="Stop this report" variant="danger" loading={stop.isPending} onPress={() => stop.mutate(manage.id)} />
            <Button title="Close" variant="ghost" onPress={() => setManage(null)} />
          </View>
        ) : null}
      </Sheet>
    </Screen>
  );
}
