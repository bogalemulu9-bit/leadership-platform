import React, { useState } from 'react';
import { View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../models/api';
import type { Appointment } from '../../models/types';
import { useAuth } from '../../controllers/AuthContext';
import { friendlyDate, isoOf, timeOf, dateTimeText } from '../../utils/dates';
import { Badge, Button, Card, Loading, Row, Screen, Section, Sheet, Txt, useToast } from '../../components/index';

export function AppointmentDetail({ navigation, route }: any) {
  const id: string = route.params.id;
  const { me } = useAuth();
  const qc = useQueryClient();
  const toast = useToast();
  const [confirm, setConfirm] = useState(false);
  const q = useQuery({ queryKey: ['appointment', id], queryFn: () => api<{ data: Appointment }>(`/appointments/${id}`).then((r) => r.data) });
  const remove = useMutation({
    mutationFn: () => api(`/appointments/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      ['appointments', 'today'].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
      toast('Deleted');
      navigation.goBack();
    },
  });
  if (q.isLoading || !q.data) return <Loading />;
  const a = q.data;
  const notesOn = me?.modules.includes('notes') && me.permissions.includes('notes.use');
  return (
    <Screen>
      <Card style={{ gap: 8 }}>
        <Badge text={a.type === 'personal' ? 'Personal' : 'Work'} tone={a.type === 'personal' ? 'accent' : 'primary'} />
        <Txt v="h2">{a.title}</Txt>
        <Txt v="muted">
          {friendlyDate(isoOf(new Date(a.startsAt)))} · {timeOf(a.startsAt)}
          {a.endsAt ? `–${timeOf(a.endsAt)}` : ''}
        </Txt>
      </Card>
      {a.place || a.people || a.reminderMinutes ? (
        <Section>
          {a.place ? <Row icon="location-outline" title={a.place} /> : null}
          {a.people ? <Row icon="people-outline" title={a.people} /> : null}
          {a.reminderMinutes ? (
            <Row icon="alarm-outline" title={`Reminder ${a.reminderMinutes >= 60 ? `${a.reminderMinutes / 60} h` : `${a.reminderMinutes} min`} before`} last />
          ) : null}
        </Section>
      ) : null}
      {a.agenda.length ? (
        <Section title="Agenda">
          {a.agenda.map((p, i) => (
            <Row key={i} icon="ellipse" title={p} last={i === a.agenda.length - 1} />
          ))}
        </Section>
      ) : null}
      {notesOn ? (
        <Section title="Meeting notes">
          {(a.notes ?? []).map((n) => (
            <Row
              key={n.id}
              icon="reader-outline"
              title={n.title ?? 'Meeting note'}
              subtitle={dateTimeText(n.updatedAt)}
              chevron
              onPress={() => navigation.navigate('NoteEditor', { id: n.id })}
            />
          ))}
          <Row
            icon="create-outline"
            title="Write a meeting note"
            chevron
            last
            onPress={() => navigation.navigate('NoteEditor', { appointmentId: a.id, title: a.title, body: a.agenda.map((p) => `• ${p}\n`).join('') })}
          />
        </Section>
      ) : null}
      <View style={{ gap: 10 }}>
        <Button title="Edit" variant="secondary" icon="create-outline" onPress={() => navigation.navigate('AppointmentForm', { appointment: a })} />
        <Button title="Delete" variant="ghost" onPress={() => setConfirm(true)} />
      </View>
      <Sheet visible={confirm} onClose={() => setConfirm(false)} title="Delete appointment?">
        <View style={{ padding: 16, gap: 10 }}>
          <Button title="Delete" variant="danger" loading={remove.isPending} onPress={() => remove.mutate()} />
          <Button title="Cancel" variant="ghost" onPress={() => setConfirm(false)} />
        </View>
      </Sheet>
    </Screen>
  );
}
