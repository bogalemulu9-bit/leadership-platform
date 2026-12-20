import { type CaseKind } from '@blp/shared';
import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../models/api';
import { translate, tx } from '../../i18n/index';
import { useTheme } from '../../theme/theme';
import { Banner, Button, Field, IconButton, Screen, Section, Segmented, SwitchRow, Txt, useToast } from '../../components/index';

interface Cat {
  id?: string;
  kind: CaseKind;
  name: string;
  description: string | null;
  days: number | null;
  confidential: boolean;
  active: boolean;
  remove?: boolean;
}
interface Setup {
  settings: { complaintDays: number; incidentDays: number; escalate: boolean; smsAcknowledge: boolean; smsTemplate: string | null };
  categories: Cat[];
  defaultSms: string;
}

/** Complaints and incidents rules and categories of one organisation. The organisation admin opens it from Settings; the Super Admin from the organisation. */
export function ComplaintSetup({ route }: any) {
  const t = useTheme();
  const qc = useQueryClient();
  const toast = useToast();
  const bankId: string | undefined = route.params?.bankId;
  const base = bankId ? `/platform/banks/${bankId}/complaints` : '/complaints/setup';
  const q = useQuery({ queryKey: ['complaints-setup', bankId ?? 'mine'], queryFn: () => api<{ data: Setup }>(base).then((r) => r.data) });
  const [s, setS] = useState<Setup['settings'] | null>(null);
  const [cats, setCats] = useState<Cat[]>([]);
  const [kind, setKind] = useState<CaseKind>('complaint');
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (q.data) {
      setS({ ...q.data.settings, smsTemplate: q.data.settings.smsTemplate ?? q.data.defaultSms });
      setCats(q.data.categories);
    }
  }, [q.data]);
  if (!s) return <Screen>{q.error ? <Banner text={(q.error as any).message} /> : null}</Screen>;
  const run = async (fn: () => Promise<any>) => {
    setError(null);
    try {
      await fn();
      qc.invalidateQueries({ queryKey: ['complaints-setup'] });
      qc.invalidateQueries({ queryKey: ['complaints'] });
      toast('Saved');
    } catch (e: any) {
      setError(e.message);
    }
  };
  const set = (i: number, p: Partial<Cat>) => setCats(cats.map((x, j) => (j === i ? { ...x, ...p } : x)));
  const days = (v: string) => Math.min(90, Number(v.replace(/\D/g, ''))) || 0;
  return (
    <Screen>
      <Banner text={error} />
      <Section title="Rules">
        <View style={{ padding: 14, gap: 10 }}>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <View style={{ flex: 1 }}>
              <Field
                label="Days to resolve a complaint"
                value={String(s.complaintDays || '')}
                onChangeText={(v) => setS({ ...s, complaintDays: days(v) })}
                keyboardType="number-pad"
              />
            </View>
            <View style={{ flex: 1 }}>
              <Field
                label="Days to resolve an incident"
                value={String(s.incidentDays || '')}
                onChangeText={(v) => setS({ ...s, incidentDays: days(v) })}
                keyboardType="number-pad"
              />
            </View>
          </View>
        </View>
        <SwitchRow
          title="Send overdue cases up"
          subtitle="The manager above the office head is told when a case is overdue"
          value={s.escalate}
          onChange={(v) => setS({ ...s, escalate: v })}
        />
        <SwitchRow
          title="SMS to the customer"
          subtitle="The complaint number, when a phone is given (needs an SMS provider)"
          value={s.smsAcknowledge}
          onChange={(v) => setS({ ...s, smsAcknowledge: v })}
        />
        {s.smsAcknowledge ? (
          <View style={{ paddingHorizontal: 14, gap: 4 }}>
            <Field label="SMS wording" value={s.smsTemplate ?? ''} onChangeText={(v) => setS({ ...s, smsTemplate: v })} multiline />
            <Txt v="small">{'{org} {number} {days} {name}'}</Txt>
          </View>
        ) : null}
        <View style={{ padding: 14 }}>
          <Button
            title="Save the rules"
            disabled={!s.complaintDays || !s.incidentDays}
            onPress={() => run(() => api(`${base}/settings`, { method: 'PUT', body: { ...s, smsTemplate: s.smsTemplate?.trim() || null } }))}
          />
        </View>
      </Section>

      <Section title={tx('Categories ({0})', String(cats.filter((c) => c.active && !c.remove && c.kind === kind).length))}>
        <View style={{ padding: 14, gap: 12 }}>
          <Segmented
            options={[
              { value: 'complaint', label: translate('Complaints') },
              { value: 'incident', label: translate('Incidents') },
            ]}
            value={kind}
            onChange={(v) => setKind(v as CaseKind)}
          />
          {cats.map((c, i) =>
            c.remove || c.kind !== kind ? null : (
              <View
                key={c.id ?? `new${i}`}
                style={{ gap: 4, padding: 10, borderWidth: 1, borderColor: t.c.border, borderRadius: 10, opacity: c.active ? 1 : 0.55 }}
              >
                <View style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-end' }}>
                  <View style={{ flex: 1 }}>
                    <Field label="Name" value={c.name} onChangeText={(v) => set(i, { name: v })} />
                  </View>
                  <IconButton
                    name={c.active ? 'eye-outline' : 'eye-off-outline'}
                    label={c.active ? 'Switch off' : 'Switch on'}
                    onPress={() => set(i, { active: !c.active })}
                  />
                  <IconButton
                    name="trash-outline"
                    label="Delete"
                    onPress={() => setCats(c.id ? cats.map((x, j) => (j === i ? { ...x, remove: true } : x)) : cats.filter((_x, j) => j !== i))}
                  />
                </View>
                <View style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-end' }}>
                  <View style={{ flex: 3 }}>
                    <Field label="" value={c.description ?? ''} placeholder="Description (optional)" onChangeText={(v) => set(i, { description: v })} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Field
                      label=""
                      value={c.days ? String(c.days) : ''}
                      placeholder={translate('Days')}
                      onChangeText={(v) => set(i, { days: days(v) || null })}
                      keyboardType="number-pad"
                    />
                  </View>
                </View>
                <SwitchRow
                  title="Confidential"
                  subtitle="Only the handler, the heads above and the admin see it"
                  value={c.confidential}
                  onChange={(v) => set(i, { confidential: v })}
                  last
                />
              </View>
            ),
          )}
          <Txt v="small">Days: empty uses the rule above. Deleted: gone from the list; old cases keep their category.</Txt>
          <Button
            title="Add a category"
            small
            variant="ghost"
            icon="add"
            onPress={() => setCats([...cats, { kind, name: '', description: null, days: null, confidential: false, active: true }])}
          />
          <Button
            title="Save the categories"
            onPress={() =>
              run(() =>
                api(`${base}/categories`, {
                  method: 'PUT',
                  body: {
                    items: cats
                      .filter((c) => c.id || c.name.trim().length >= 2)
                      .map((c) => ({
                        ...(c.id ? { id: c.id } : {}),
                        kind: c.kind,
                        name: c.name.trim(),
                        description: c.description?.trim() || null,
                        days: c.days,
                        confidential: c.confidential,
                        active: c.active,
                        ...(c.remove ? { remove: true } : {}),
                      })),
                  },
                }),
              )
            }
          />
        </View>
      </Section>
    </Screen>
  );
}
