import { DEFAULT_VISITOR_SMS, fillTemplate, smsSegments } from '@blp/shared';
import { translate, tx } from '../../i18n/index';
import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../models/api';
import { Banner, Button, Field, IconButton, Screen, Section, Segmented, SwitchRow, Txt, formErrors, useToast } from '../../components/index';

interface Settings {
  gateDevice: 'phone' | 'tablet' | 'both';
  receptionCanBook: boolean;
  smsAppointment: boolean;
  smsQueue: boolean;
  smsCallIn: boolean;
  smsLanguage: 'en' | 'am' | 'both';
  smsTemplateEn: string;
  smsTemplateAm: string;
  retentionDays: number;
  caseTypes: { id?: string; name: string; description?: string | null; active: boolean; remove?: boolean }[];
}

const SAMPLE = {
  org: 'Awash Bank',
  name: 'Almaz Tesfaye',
  host: 'Abebe Kebede',
  position: 'Branch Manager',
  office: 'Hawassa Branch',
  date: '22 December 2026',
  time: '10:30',
  subject: 'Loan request',
};

/**
 * Visitors and reception settings for one organisation.
 * The organisation admin uses /visitors/settings; the Super Admin opens it from the organisation (route.params.bankId).
 */
export function VisitorSettings({ navigation, route }: any) {
  const bankId: string | undefined = route.params?.bankId;
  const path = bankId ? `/platform/banks/${bankId}/visitor-settings` : '/visitors/settings';
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({ queryKey: ['visitor-settings', bankId ?? 'mine'], queryFn: () => api<{ data: Settings }>(path).then((r) => r.data) });
  const [s, setS] = useState<Settings | null>(null);
  const [newCase, setNewCase] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    if (q.data && !s) setS(q.data);
  }, [q.data]);
  if (!s) return <Screen>{q.error ? <Banner text={(q.error as any).message} /> : null}</Screen>;
  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => setS({ ...s, [k]: v });
  const active = s.caseTypes.filter((c) => c.active && !c.remove);

  const save = async () => {
    setBusy(true);
    setErr(null);
    try {
      const body = {
        ...s,
        smsTemplateEn: s.smsTemplateEn.trim() === DEFAULT_VISITOR_SMS.en ? null : s.smsTemplateEn.trim(),
        smsTemplateAm: s.smsTemplateAm.trim() === DEFAULT_VISITOR_SMS.am ? null : s.smsTemplateAm.trim(),
        caseTypes: s.caseTypes
          .filter((c) => (c.active || c.remove) && (c.id || !c.remove))
          .map((c) =>
            c.remove
              ? { id: c.id, name: c.name, remove: true }
              : { ...(c.id ? { id: c.id } : {}), name: c.name.trim(), description: c.description?.trim() || null, active: true },
          ),
      };
      const r = await api<{ data: Settings }>(path, { method: 'PUT', body });
      setS(r.data);
      qc.invalidateQueries({ queryKey: ['visitors'] });
      qc.invalidateQueries({ queryKey: ['visitor-settings'] });
      toast('Saved');
    } catch (e) {
      setErr(formErrors(e).banner);
    } finally {
      setBusy(false);
    }
  };

  const preview = [
    s.smsLanguage !== 'am' ? fillTemplate(s.smsTemplateEn, SAMPLE) : null,
    s.smsLanguage !== 'en' ? fillTemplate(s.smsTemplateAm, { ...SAMPLE, date: 'ታኅሣሥ 13 ቀን 2019 ዓ.ም' }) : null,
  ]
    .filter(Boolean)
    .join('\n');
  const seg = smsSegments(preview);

  return (
    <Screen footer={<Button title="Save" onPress={save} loading={busy} />}>
      <Banner text={err} />
      <Section title="Who registers visitors">
        <View style={{ padding: 14, gap: 10 }}>
          <Segmented
            options={[
              { value: 'phone', label: translate('Guard (phone)') },
              { value: 'tablet', label: translate('Reception (tablet)') },
              { value: 'both', label: translate('Both') },
            ]}
            value={s.gateDevice}
            onChange={(v) => set('gateDevice', v)}
          />
          <Txt v="small">Give the people at the gate the position “Reception”. They only see the gate screens.</Txt>
        </View>
      </Section>

      <Section title="Who makes appointments">
        <SwitchRow
          title="Reception can book appointments too"
          subtitle={
            s.receptionCanBook
              ? 'Assistants and reception book appointments.'
              : 'Only the leader’s assistant (or the leader) books. Reception sees today’s appointments only.'
          }
          value={s.receptionCanBook}
          onChange={(v) => set('receptionCanBook', v)}
          last
        />
      </Section>

      <Section title="SMS to visitors">
        <SwitchRow
          title="Appointment SMS"
          subtitle="Date, time, subject and office, when an appointment is made"
          value={s.smsAppointment}
          onChange={(v) => set('smsAppointment', v)}
        />
        <SwitchRow title="Queue number SMS" subtitle="When the visitor is accepted into the queue" value={s.smsQueue} onChange={(v) => set('smsQueue', v)} />
        <SwitchRow
          title="“Please come in” SMS"
          subtitle="When the assistant calls the visitor in"
          value={s.smsCallIn}
          onChange={(v) => set('smsCallIn', v)}
          last
        />
      </Section>

      {s.smsAppointment ? (
        <Section title="Appointment SMS wording">
          <View style={{ padding: 14, gap: 10 }}>
            <Segmented
              label="Language"
              options={[
                { value: 'en', label: 'English' },
                { value: 'am', label: 'አማርኛ' },
                { value: 'both', label: translate('Both') },
              ]}
              value={s.smsLanguage}
              onChange={(v) => set('smsLanguage', v)}
            />
            {s.smsLanguage !== 'am' ? <Field label="English" value={s.smsTemplateEn} onChangeText={(v) => set('smsTemplateEn', v)} multiline /> : null}
            {s.smsLanguage !== 'en' ? <Field label="Amharic" value={s.smsTemplateAm} onChangeText={(v) => set('smsTemplateAm', v)} multiline /> : null}
            <Txt v="small">Words you can use: {'{org} {name} {position} {host} {office} {date} {time} {subject}'}</Txt>
            <Txt v="label">Example</Txt>
            <Txt>{preview}</Txt>
            <Txt v="small">{tx('{0} SMS per visitor ({1})', String(seg.segments), seg.encoding)}</Txt>
          </View>
        </Section>
      ) : null}

      <Section title="Case types">
        {active.map((c, i) => (
          <View key={c.id ?? `new-${i}`} style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, gap: 8 }}>
            <View style={{ flex: 1 }}>
              <Field
                label={tx('Case {0}', String(i + 1))}
                value={c.name}
                onChangeText={(v) =>
                  set(
                    'caseTypes',
                    s.caseTypes.map((x) => (x === c ? { ...x, name: v } : x)),
                  )
                }
              />
              <Field
                label=""
                value={c.description ?? ''}
                placeholder="Description (optional)"
                onChangeText={(v) =>
                  set(
                    'caseTypes',
                    s.caseTypes.map((x) => (x === c ? { ...x, description: v } : x)),
                  )
                }
              />
            </View>
            <IconButton
              name="trash-outline"
              label="Remove"
              onPress={() => set('caseTypes', c.id ? s.caseTypes.map((x) => (x === c ? { ...x, remove: true } : x)) : s.caseTypes.filter((x) => x !== c))}
            />
          </View>
        ))}
        <View style={{ flexDirection: 'row', alignItems: 'flex-end', padding: 14, gap: 8 }}>
          <View style={{ flex: 1 }}>
            <Field label="Add a case type" value={newCase} onChangeText={setNewCase} optional placeholder="For example: Land complaint" />
          </View>
          <Button
            title="Add"
            small
            disabled={newCase.trim().length < 2}
            onPress={() => {
              set('caseTypes', [...s.caseTypes, { name: newCase.trim(), active: true }]);
              setNewCase('');
            }}
          />
        </View>
      </Section>

      <Section title="Privacy">
        <View style={{ padding: 14, gap: 8 }}>
          <Field
            label="Keep visitor names and phones for (days)"
            value={String(s.retentionDays)}
            onChangeText={(v) => set('retentionDays', Number(v.replace(/\D/g, '')) || 0)}
            keyboardType="number-pad"
            hint="Between 30 and 365. After that, only the counts stay for reports."
          />
          <Txt v="small">ID numbers are not recorded.</Txt>
        </View>
      </Section>
      {!bankId ? <Button title="Report: people served" icon="bar-chart-outline" variant="ghost" onPress={() => navigation.navigate('VisitorReport')} /> : null}
    </Screen>
  );
}
