import { ATTENDANCE_METHODS, ATTENDANCE_METHOD_LABELS, type AttendanceMethod } from '@blp/shared';
import * as Location from 'expo-location';
import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../models/api';
import { translate, tx } from '../../i18n/index';
import {
  Banner,
  Button,
  Chips,
  Field,
  IconButton,
  Row,
  Screen,
  Section,
  Segmented,
  Select,
  SwitchRow,
  Txt,
  formErrors,
  useToast,
} from '../../components/index';

interface LeaveType {
  id?: string;
  name: string;
  daysPerYear: number | null;
  extraEvery2Years: number;
  paid: boolean;
  needsDocument: boolean;
  active: boolean;
  description?: string | null;
  remove?: boolean;
}
interface Settings {
  attendanceMethods: AttendanceMethod[];
  workDays: number[];
  workStart: string;
  workEnd: string;
  lateAfterMinutes: number;
  officeRadiusM: number;
  leaveApproval: 'manager' | 'manager_then_hr';
  hrUserId: string | null;
  profileVisibility: 'managers' | 'everyone';
  leaveTypes: LeaveType[];
  people: { id: string; name: string; title: string }[];
  units: { id: string; name: string; level: number; latitude: number | null; longitude: number | null }[];
}
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

/**
 * Employees, leave and attendance settings of one organisation. The organisation admin opens it from People;
 * the Super Admin from the organisation (route.params.bankId), as the organisation asked.
 */
export function PeopleSettings({ route }: any) {
  const bankId: string | undefined = route.params?.bankId;
  const path = bankId ? `/platform/banks/${bankId}/people-settings` : '/people/settings';
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({ queryKey: ['people-settings', bankId ?? 'mine'], queryFn: () => api<{ data: Settings }>(path).then((r) => r.data) });
  const [s, setS] = useState<Settings | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    if (q.data && !s) setS(q.data);
  }, [q.data]);
  if (!s) return <Screen>{q.error ? <Banner text={(q.error as any).message} /> : null}</Screen>;
  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => setS({ ...s, [k]: v });
  const toggle = <T,>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
  const save = async () => {
    setBusy(true);
    setErr(null);
    try {
      const { people: _p, units: _u, ...body } = s;
      const r = await api<{ data: Settings }>(path, {
        method: 'PUT',
        body: {
          ...body,
          leaveTypes: s.leaveTypes
            .filter((t) => (t.remove ? !!t.id : t.active && t.name.trim().length >= 2))
            .map((t) => (t.remove ? { ...t, remove: true } : { ...t, description: t.description?.trim() || null })),
        },
      });
      setS({ ...s, ...r.data });
      qc.invalidateQueries({ queryKey: ['people'] });
      toast('Saved');
    } catch (e) {
      setErr(formErrors(e).banner || (e as any).message);
    } finally {
      setBusy(false);
    }
  };
  const setHere = async (unitId: string) => {
    try {
      const perm = await Location.requestForegroundPermissionsAsync();
      if (perm.status !== 'granted') return toast('Allow location to set the office here');
      const p = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
      await api(`/people/units/${unitId}/location`, { method: 'PUT', body: { latitude: p.coords.latitude, longitude: p.coords.longitude } });
      set(
        'units',
        s.units.map((u) => (u.id === unitId ? { ...u, latitude: p.coords.latitude, longitude: p.coords.longitude } : u)),
      );
      toast('Office location saved');
    } catch (e: any) {
      toast(e.message);
    }
  };
  const located = s.attendanceMethods.includes('phone_location');
  return (
    <Screen footer={<Button title="Save" onPress={save} loading={busy} />}>
      <Banner text={err} />
      <Section title="How attendance is recorded">
        {ATTENDANCE_METHODS.map((m, i) => (
          <SwitchRow
            key={m}
            title={ATTENDANCE_METHOD_LABELS[m]}
            value={s.attendanceMethods.includes(m)}
            onChange={() => set('attendanceMethods', toggle(s.attendanceMethods, m))}
            last={i === ATTENDANCE_METHODS.length - 1}
          />
        ))}
      </Section>
      <Txt v="small">
        With location: the phone’s position is compared with the office’s once, when checking in. Only “at the office” or not is kept, never the location. With
        a machine: export its CSV with the employee number, date, time in and time out, and import it under People › Timesheet.
      </Txt>

      <Section title="Working time">
        <View style={{ padding: 14, gap: 10 }}>
          <Txt v="label">Working days</Txt>
          <Chips
            options={DAYS.map((d, i) => ({ value: String(i + 1), label: translate(d) }))}
            value=""
            selected={s.workDays.map(String)}
            onChange={(v) => set('workDays', toggle(s.workDays, Number(v)).sort())}
          />
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <View style={{ flex: 1 }}>
              <Field label="Starts" value={s.workStart} onChangeText={(v) => set('workStart', v)} placeholder="08:30" />
            </View>
            <View style={{ flex: 1 }}>
              <Field label="Ends" value={s.workEnd} onChangeText={(v) => set('workEnd', v)} placeholder="17:30" />
            </View>
          </View>
          <Field
            label="Late after (minutes)"
            value={String(s.lateAfterMinutes)}
            onChangeText={(v) => set('lateAfterMinutes', Number(v.replace(/\D/g, '')) || 0)}
            keyboardType="number-pad"
          />
          {located ? (
            <Field
              label="Office radius (metres)"
              value={String(s.officeRadiusM)}
              onChangeText={(v) => set('officeRadiusM', Number(v.replace(/\D/g, '')) || 0)}
              keyboardType="number-pad"
              hint="How far from the office still counts as “at the office”."
            />
          ) : null}
        </View>
      </Section>

      {located && !bankId ? (
        <Section title="Office locations">
          {s.units.map((u, i) => (
            <Row
              key={u.id}
              title={u.name}
              subtitle={u.latitude !== null ? translate('Location set') : translate('Not set: check-in cannot check the office')}
              right={<Button title="Set to here" small variant="ghost" onPress={() => setHere(u.id)} />}
              last={i === s.units.length - 1}
            />
          ))}
        </Section>
      ) : null}
      {located && !bankId ? <Txt v="small">Stand in the office and tap “Set to here”. The head of an office can also do it for their own office.</Txt> : null}

      <Section title="Leave approval">
        <View style={{ padding: 14, gap: 10 }}>
          <Segmented
            options={[
              { value: 'manager', label: translate('Direct manager') },
              { value: 'manager_then_hr', label: translate('Manager, then HR') },
            ]}
            value={s.leaveApproval}
            onChange={(v) => set('leaveApproval', v)}
          />
          <Select
            label="HR person"
            optional
            value={s.hrUserId}
            options={s.people.map((p) => ({ value: p.id, label: `${p.name} · ${p.title}` }))}
            onChange={(v) => set('hrUserId', v)}
          />
          <Txt v="small">
            HR confirms leave (with “Manager, then HR”), approves leave of people with no manager above, adds carried-over days and sees all profiles. Empty:
            the organisation admin.
          </Txt>
        </View>
      </Section>

      <Section title="Who can see employee profiles">
        <View style={{ padding: 14, gap: 8 }}>
          <Segmented
            options={[
              { value: 'managers', label: translate('Managers and admin') },
              { value: 'everyone', label: translate('Everyone') },
            ]}
            value={s.profileVisibility}
            onChange={(v) => set('profileVisibility', v)}
          />
          <Txt v="small">
            With “Everyone”, colleagues see name, position, office and manager. Phone numbers and the emergency contact stay with the person, their managers and
            HR.
          </Txt>
        </View>
      </Section>

      <Section title="Types of leave">
        <View style={{ padding: 14, gap: 12 }}>
          <Txt v="small">
            Starting values follow the Labour Proclamation No. 1156/2019 (annual 16 working days plus 1 for every 2 further years, maternity 120, paternity 3,
            marriage 3, mourning 3). HR should check them against your own rules and collective agreement. Empty days: no yearly limit.
          </Txt>
          {s.leaveTypes
            .filter((t) => t.active && !t.remove)
            .map((t, i) => (
              <View key={t.id ?? `new${i}`} style={{ gap: 4 }}>
                <View style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-end' }}>
                  <View style={{ flex: 2 }}>
                    <Field
                      label="Name"
                      value={t.name}
                      onChangeText={(v) =>
                        set(
                          'leaveTypes',
                          s.leaveTypes.map((x) => (x === t ? { ...x, name: v } : x)),
                        )
                      }
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Field
                      label="Days a year"
                      value={t.daysPerYear === null ? '' : String(t.daysPerYear)}
                      onChangeText={(v) =>
                        set(
                          'leaveTypes',
                          s.leaveTypes.map((x) => (x === t ? { ...x, daysPerYear: v.trim() === '' ? null : Number(v.replace(/[^\d.]/g, '')) || 0 } : x)),
                        )
                      }
                      keyboardType="number-pad"
                      optional
                    />
                  </View>
                  <IconButton
                    name="trash-outline"
                    label="Remove"
                    onPress={() =>
                      set('leaveTypes', t.id ? s.leaveTypes.map((x) => (x === t ? { ...x, remove: true } : x)) : s.leaveTypes.filter((x) => x !== t))
                    }
                  />
                </View>
                <Field
                  label=""
                  value={t.description ?? ''}
                  placeholder="Description (optional)"
                  onChangeText={(v) =>
                    set(
                      'leaveTypes',
                      s.leaveTypes.map((x) => (x === t ? { ...x, description: v } : x)),
                    )
                  }
                />
              </View>
            ))}
          <Button
            title="Add a type of leave"
            small
            variant="ghost"
            onPress={() =>
              set('leaveTypes', [...s.leaveTypes, { name: '', daysPerYear: null, extraEvery2Years: 0, paid: true, needsDocument: false, active: true }])
            }
          />
        </View>
      </Section>
      {bankId ? (
        <Txt v="small" center>
          {tx('Changes apply to this organisation only.')}
        </Txt>
      ) : null}
    </Screen>
  );
}
