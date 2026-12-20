import { isQueued, sendOrQueue } from '../../services/offline';
import React, { useState } from 'react';
import { View } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';
import { api } from '../../models/api';
import type { Appointment } from '../../models/types';
import { combine, isoOf, timeOf, todayISO } from '../../utils/dates';
import { Banner, Button, Chips, Field, MoreDetails, Screen, Segmented, Txt, formErrors, useFormState, useToast } from '../../components/index';
import { DateField, TimeField } from '../../components/DateTime';

/** Mandatory: title, date and time, type (Work by default). Everything else is under More details. */
export function AppointmentForm({ navigation, route }: any) {
  const editing: Appointment | undefined = route.params?.appointment;
  const qc = useQueryClient();
  const toast = useToast();
  const [title, setTitle] = useState(editing?.title ?? '');
  const [date, setDate] = useState<string | null>(editing ? isoOf(new Date(editing.startsAt)) : (route.params?.date ?? todayISO()));
  const [time, setTime] = useState<string | null>(editing ? timeOf(editing.startsAt) : null);
  const [type, setType] = useState<'work' | 'personal'>(editing?.type ?? 'work');
  const [endTime, setEndTime] = useState<string | null>(editing?.endsAt ? timeOf(editing.endsAt) : null);
  const [place, setPlace] = useState(editing?.place ?? '');
  const [people, setPeople] = useState(editing?.people ?? '');
  const [agenda, setAgenda] = useState((editing?.agenda ?? []).join('\n'));
  const [reminder, setReminder] = useState(String(editing?.reminderMinutes ?? 30));
  const [busy, setBusy] = useState(false);
  const { err, setErr, bind } = useFormState();

  const submit = async () => {
    const fields: Record<string, string> = {};
    if (title.trim().length < 2) fields.title = 'Write a title';
    if (!date) fields.date = 'Choose a date';
    if (!time) fields.time = 'Choose a time';
    if (time && endTime && endTime <= time) fields.endsAt = 'The end must be after the start';
    if (Object.keys(fields).length) return setErr({ banner: '', fields });
    setBusy(true);
    try {
      const body = {
        title: title.trim(),
        type,
        startsAt: combine(date!, time!),
        endsAt: endTime ? combine(date!, endTime) : null,
        place: place.trim() || null,
        people: people.trim() || null,
        agenda: agenda
          .split('\n')
          .map((s) => s.trim())
          .filter(Boolean),
        reminderMinutes: reminder === 'none' ? null : Number(reminder),
      };
      const r = editing
        ? await sendOrQueue(`/appointments/${editing.id}`, { method: 'PATCH', body }, `Change appointment: ${body.title}`)
        : await sendOrQueue('/appointments', { body }, `New appointment: ${body.title}`);
      if (isQueued(r)) {
        toast('Saved on this phone. It will be sent when you are online.');
        return navigation.goBack();
      }
      ['appointments', 'appointment', 'today'].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
      toast(editing ? 'Saved' : 'Added to your calendar');
      navigation.goBack();
    } catch (e) {
      setErr(formErrors(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen footer={<Button title={editing ? 'Save' : 'Add appointment'} onPress={submit} loading={busy} />}>
      <Banner text={err?.banner} />
      <Field label="Title" value={title} onChangeText={bind('title', setTitle)} error={err?.fields.title} placeholder="Meeting, visit, call…" />
      <DateField label="Date" value={date} onChange={bind('date', setDate)} error={err?.fields.date} />
      <TimeField label="Time" value={time} onChange={bind('time', (v: string | null) => setTime(v))} error={err?.fields.time} />
      <Segmented
        label="Type"
        value={type}
        onChange={setType}
        options={[
          { value: 'work', label: 'Work' },
          { value: 'personal', label: 'Personal' },
        ]}
      />
      {type === 'personal' ? <Txt v="small">Personal appointments are private. Others never see them.</Txt> : null}
      <MoreDetails>
        <TimeField label="Ends at" value={endTime} onChange={bind('endsAt', setEndTime)} optional error={err?.fields.endsAt} />
        <Field label="Place" value={place} onChangeText={setPlace} optional />
        <Field label="People" value={people} onChangeText={setPeople} optional placeholder="Who will be there" />
        <Field label="Agenda" value={agenda} onChangeText={setAgenda} optional multiline hint="One point per line. They carry into the meeting note." />
        <View style={{ gap: 6 }}>
          <Txt v="label">Reminder</Txt>
          <Chips
            value={reminder}
            onChange={setReminder}
            options={[
              { value: 'none', label: 'None' },
              { value: '15', label: '15 min' },
              { value: '30', label: '30 min' },
              { value: '60', label: '1 hour' },
              { value: '1440', label: '1 day' },
            ]}
          />
        </View>
      </MoreDetails>
    </Screen>
  );
}
