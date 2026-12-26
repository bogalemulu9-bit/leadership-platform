import { toEthiopian } from '@blp/shared';
import { dateLocale, getCalendar, tx, useLang } from '../../i18n/index';
import React, { useState } from 'react';
import { Pressable, RefreshControl, StyleSheet, View, useWindowDimensions } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { api } from '../../models/api';
import type { Appointment, DueReport, Task } from '../../models/types';
import { useAuth } from '../../controllers/AuthContext';
import { addDaysISO, dateText, ethiopianMonthName, friendlyDate, isoOf, parseISO, startOfWeekISO, timeOf, todayISO } from '../../utils/dates';
import { useTheme } from '../../theme/theme';
import { Button, EmptyState, IconButton, Row, Screen, Section, Txt } from '../../components/index';

/** The month(s) the shown week falls in, in the person's calendar. */
function weekTitle(days: string[], selected: string): string {
  const cal = getCalendar();
  const greg = parseISO(selected).toLocaleDateString(dateLocale(), { month: 'long', year: 'numeric' });
  if (cal === 'gregorian') return greg;
  const months = [...new Set(days.map((d) => toEthiopian(d).month))].map(ethiopianMonthName).join('–');
  const ec = `${months} ${toEthiopian(selected).year}`;
  return cal === 'ethiopian' ? ec : `${greg} · ${months}`;
}

export function CalendarScreen({ navigation }: any) {
  useLang();
  const t = useTheme();
  const { me } = useAuth();
  const { width } = useWindowDimensions();
  // On narrow screens day pills need smaller text so all 7 fit
  const dayFontScale = width < 360 ? 0.82 : 1;
  const [selected, setSelected] = useState(todayISO());
  const weekStart = startOfWeekISO(selected);
  const days = Array.from({ length: 7 }, (_, i) => addDaysISO(weekStart, i));
  const from = parseISO(weekStart).toISOString();
  const to = parseISO(addDaysISO(weekStart, 7)).toISOString();
  const appts = useQuery({
    queryKey: ['appointments', weekStart],
    queryFn: () => api<{ items: Appointment[] }>(`/appointments?from=${from}&to=${to}`).then((r) => r.items),
  });
  const hasTasks = me?.modules.includes('tasks') && me.permissions.includes('tasks.use');
  const hasReports = me?.modules.includes('reports') && me.permissions.includes('reports.use');
  const tasks = useQuery({
    enabled: !!hasTasks,
    queryKey: ['tasks', 'day', selected],
    queryFn: () => api<{ items: Task[] }>(`/tasks?view=all&status=open&dueOn=${selected}`).then((r) => r.items),
  });
  const reports = useQuery({
    enabled: !!hasReports,
    queryKey: ['reports-due', weekStart],
    queryFn: () => api<{ items: DueReport[] }>(`/reports/due?from=${weekStart}&to=${addDaysISO(weekStart, 6)}`).then((r) => r.items),
  });

  const byDay = new Map<string, Appointment[]>();
  for (const a of appts.data ?? []) {
    const k = isoOf(new Date(a.startsAt));
    byDay.set(k, [...(byDay.get(k) ?? []), a]);
  }
  const dayAppts = byDay.get(selected) ?? [];
  const dayReports = (reports.data ?? []).filter((r) => r.dueDate === selected && r.status !== 'submitted');
  const today = todayISO();

  return (
    <Screen
      refreshControl={<RefreshControl refreshing={appts.isRefetching} onRefresh={() => void appts.refetch()} />}
      footer={<Button title="Add appointment" icon="add" onPress={() => navigation.navigate('AppointmentForm', { date: selected })} />}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <IconButton name="chevron-back" label="Previous week" onPress={() => setSelected(addDaysISO(selected, -7))} />
        <Txt v="h3" center style={{ flex: 1 }}>
          {weekTitle(days, selected)}
        </Txt>
        <IconButton name="chevron-forward" label="Next week" onPress={() => setSelected(addDaysISO(selected, 7))} />
      </View>
      <View style={{ flexDirection: 'row', gap: width < 360 ? 2 : 4 }}>
        {days.map((d) => {
          const on = d === selected;
          const count = byDay.get(d)?.length ?? 0;
          const dt = parseISO(d);
          return (
            <Pressable
              key={d}
              onPress={() => setSelected(d)}
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
              accessibilityLabel={`${dateText(d, { weekday: 'long', month: 'long' })}, ${count}`}
              style={{
                flex: 1,
                alignItems: 'center',
                paddingVertical: 6,
                paddingHorizontal: 2,
                borderRadius: t.r.md,
                backgroundColor: on ? t.c.primary : t.c.surface,
                borderWidth: d === today && !on ? 1.5 : StyleSheet.hairlineWidth,
                borderColor: d === today ? t.c.link : t.c.border,
                gap: 2,
                minWidth: 0,
              }}
            >
              <Txt v="small" color={on ? t.c.onPrimary : t.c.muted} style={{ fontSize: Math.round(t.f.xs * dayFontScale) }}>
                {dt.toLocaleDateString(dateLocale(), { weekday: 'short' }).slice(0, 2)}
              </Txt>
              <Txt v="h3" color={on ? t.c.onPrimary : t.c.text} style={{ fontSize: Math.round(t.f.md * dayFontScale) }}>
                {getCalendar() === 'ethiopian' ? toEthiopian(d).day : dt.getDate()}
              </Txt>
              {getCalendar() !== 'gregorian' ? (
                <Txt color={on ? t.c.onPrimary : t.c.muted} style={{ fontSize: Math.round(10 * dayFontScale), lineHeight: 12 }}>
                  {getCalendar() === 'ethiopian' ? dt.getDate() : toEthiopian(d).day}
                </Txt>
              ) : null}
              <View style={{ height: 6, flexDirection: 'row', gap: 2 }}>
                {Array.from({ length: Math.min(count, 3) }).map((_, i) => (
                  <View key={i} style={{ width: 5, height: 5, borderRadius: 3, backgroundColor: on ? t.c.onPrimary : t.c.accent }} />
                ))}
              </View>
            </Pressable>
          );
        })}
      </View>
      {selected !== today ? <Button title="Back to today" variant="ghost" small onPress={() => setSelected(today)} /> : null}

      <Section title={friendlyDate(selected)}>
        {dayAppts.length ? (
          dayAppts.map((a, i) => (
            <Pressable
              key={a.id}
              onPress={() => navigation.navigate('AppointmentDetail', { id: a.id })}
              style={({ pressed }) => ({
                flexDirection: 'row',
                gap: 12,
                padding: 14,
                alignItems: 'center',
                backgroundColor: pressed ? t.c.surfaceAlt : 'transparent',
                borderBottomWidth: i === dayAppts.length - 1 ? 0 : StyleSheet.hairlineWidth,
                borderBottomColor: t.c.border,
              })}
            >
              <View style={{ width: 4, alignSelf: 'stretch', borderRadius: 2, backgroundColor: a.type === 'personal' ? t.c.accent : t.c.link }} />
              <View style={{ width: 52 }}>
                <Txt v="label">{timeOf(a.startsAt)}</Txt>
                {a.endsAt ? <Txt v="small">{timeOf(a.endsAt)}</Txt> : null}
              </View>
              <View style={{ flex: 1, gap: 2 }}>
                <Txt numberOfLines={2}>{a.title}</Txt>
                <Txt v="small">{[a.type === 'personal' ? 'Personal' : null, a.place].filter(Boolean).join(' · ') || 'Work'}</Txt>
              </View>
            </Pressable>
          ))
        ) : (
          <EmptyState icon="calendar-clear-outline" title="Free day" body="No appointments." />
        )}
      </Section>

      {tasks.data?.length ? (
        <Section title="Tasks due">
          {tasks.data.map((task, i) => (
            <Row
              key={task.id}
              icon="checkmark-circle-outline"
              title={task.title}
              subtitle={task.assigneeId === me!.user.id ? undefined : tx('To {0}', task.assigneeName)}
              chevron
              last={i === tasks.data!.length - 1}
              onPress={() => navigation.navigate('TaskDetail', { id: task.id })}
            />
          ))}
        </Section>
      ) : null}
      {dayReports.length ? (
        <Section title="Reports due">
          {dayReports.map((r, i) => (
            <Row
              key={r.scheduleId + r.dueDate}
              icon="document-text-outline"
              title={r.name}
              subtitle={r.recipient ? tx('To {0}', r.recipient) : undefined}
              chevron
              last={i === dayReports.length - 1}
              onPress={() => navigation.navigate('Reports')}
            />
          ))}
        </Section>
      ) : null}
    </Screen>
  );
}
