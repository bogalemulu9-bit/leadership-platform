import React, { useState } from 'react';
import { View } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';
import { api } from '../../models/api';
import { todayISO } from '../../utils/dates';
import { Banner, Button, Chips, Field, MoreDetails, Screen, Segmented, Select, Txt, formErrors, useFormState, useToast } from '../../components/index';
import { DateField } from '../../components/DateTime';
import { repeatText } from './ReportsScreen';

type Repeat = 'weekly' | 'monthly' | 'quarterly' | 'once';

/** Mandatory: report name and when it is due. Recipient is optional. */
export function ReportForm({ navigation }: any) {
  const qc = useQueryClient();
  const toast = useToast();
  const [name, setName] = useState('');
  const [repeat, setRepeat] = useState<Repeat>('weekly');
  const [weekday, setWeekday] = useState('5');
  const [monthDay, setMonthDay] = useState('5');
  const [onceDate, setOnceDate] = useState<string | null>(todayISO());
  const [recipient, setRecipient] = useState('');
  const [busy, setBusy] = useState(false);
  const { err, setErr, bind } = useFormState();
  const day = repeat === 'weekly' ? Number(weekday) : repeat === 'once' ? null : Number(monthDay);

  const submit = async () => {
    if (name.trim().length < 2) return setErr({ banner: '', fields: { name: 'Name the report' } });
    setBusy(true);
    try {
      await api('/reports/schedules', {
        body: { name: name.trim(), repeat, day, ...(repeat === 'once' ? { startDate: onceDate } : {}), recipient: recipient.trim() || null },
      });
      ['reports-due', 'report-schedules', 'today'].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
      toast('Report added');
      navigation.goBack();
    } catch (e) {
      setErr(formErrors(e));
    } finally {
      setBusy(false);
    }
  };

  const dayOptions = [
    ...Array.from({ length: 28 }, (_, i) => ({ value: String(i + 1), label: `Day ${i + 1}` })),
    { value: '31', label: 'Last day of the month' },
  ];
  return (
    <Screen footer={<Button title="Add report" onPress={submit} loading={busy} />}>
      <Banner text={err?.banner} />
      <Field label="Report name" value={name} onChangeText={bind('name', setName)} error={err?.fields.name} placeholder="For example: Weekly deposit report" />
      <Segmented
        label="Repeats"
        value={repeat}
        onChange={setRepeat}
        options={[
          { value: 'weekly', label: 'Weekly' },
          { value: 'monthly', label: 'Monthly' },
          { value: 'quarterly', label: 'Quarter' },
          { value: 'once', label: 'Once' },
        ]}
      />
      {repeat === 'weekly' ? (
        <View style={{ gap: 6 }}>
          <Txt v="label">Due on</Txt>
          <Chips
            value={weekday}
            onChange={setWeekday}
            options={['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d, i) => ({ value: String(i + 1), label: d }))}
          />
        </View>
      ) : repeat === 'once' ? (
        <DateField label="Due on" value={onceDate} onChange={setOnceDate} error={err?.fields.startDate} />
      ) : (
        <Select label="Due on" value={monthDay} options={dayOptions} onChange={setMonthDay} error={err?.fields.day} />
      )}
      <Txt v="small">{repeatText({ repeat, day, startDate: onceDate ?? todayISO() })}</Txt>
      <MoreDetails>
        <Field label="Send to" value={recipient} onChangeText={setRecipient} optional placeholder="Department or person" />
      </MoreDetails>
    </Screen>
  );
}
