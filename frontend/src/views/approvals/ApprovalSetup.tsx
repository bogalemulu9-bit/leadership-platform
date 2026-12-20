import { APPROVER_RULE_LABELS, APPROVER_RULES, type ApprovalStepRule, type ApproverRule } from '@blp/shared';
import React, { useState } from 'react';
import { View } from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../models/api';
import { translate, tx } from '../../i18n/index';
import { useTheme } from '../../theme/theme';
import { Badge, Banner, Button, Field, IconButton, Row, Screen, Section, Select, Sheet, SwitchRow, Txt, useToast } from '../../components/index';

interface Type {
  id?: string;
  name: string;
  description: string | null;
  hasAmount: boolean;
  steps: ApprovalStepRule[];
  active: boolean;
}
interface Setup {
  types: Type[];
  roles: { key: string; label: string }[];
  people: { id: string; name: string; title: string }[];
}

/**
 * The request types of one organisation and who approves each, step by step. The organisation admin opens it from
 * Approvals; the Super Admin from the organisation.
 */
export function ApprovalSetup({ route }: any) {
  const t = useTheme();
  const qc = useQueryClient();
  const toast = useToast();
  const bankId: string | undefined = route.params?.bankId;
  const base = bankId ? `/platform/banks/${bankId}/approvals` : '/approvals/setup';
  const q = useQuery({ queryKey: ['approvals-setup', bankId ?? 'mine'], queryFn: () => api<{ data: Setup }>(base).then((r) => r.data) });
  const [edit, setEdit] = useState<Type | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const d = q.data;
  if (!d) return <Screen>{q.error ? <Banner text={(q.error as any).message} /> : null}</Screen>;

  const describe = (s: ApprovalStepRule) => {
    const who =
      s.rule === 'role'
        ? (d.roles.find((r) => r.key === s.roleKey)?.label ?? '')
        : s.rule === 'person'
          ? (d.people.find((p) => p.id === s.userId)?.name ?? '')
          : translate(APPROVER_RULE_LABELS[s.rule]);
    return s.minAmount ? tx('{0} (from {1} ETB)', who, s.minAmount.toLocaleString('en')) : who;
  };
  const save = async () => {
    if (!edit) return;
    setError(null);
    setBusy(true);
    try {
      const body = {
        name: edit.name.trim(),
        description: edit.description?.trim() || null,
        hasAmount: edit.hasAmount,
        active: edit.active,
        steps: edit.steps.map((s) => ({ ...s, minAmount: edit.hasAmount && s.minAmount ? s.minAmount : null })),
      };
      if (edit.id) await api(`${base}/types/${edit.id}`, { method: 'PATCH', body });
      else await api(`${base}/types`, { body });
      qc.invalidateQueries({ queryKey: ['approvals-setup'] });
      qc.invalidateQueries({ queryKey: ['approvals'] });
      toast('Saved');
      setEdit(null);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  const setStep = (i: number, s: Partial<ApprovalStepRule>) => edit && setEdit({ ...edit, steps: edit.steps.map((x, j) => (j === i ? { ...x, ...s } : x)) });

  return (
    <Screen>
      <Section title={tx('Request types ({0})', String(d.types.filter((x) => x.active).length))}>
        {d.types.map((x, i) => (
          <Row
            key={x.id}
            title={translate(x.name)}
            subtitle={x.steps.map(describe).join(' → ')}
            right={x.active ? undefined : <Badge text={translate('Off')} />}
            chevron
            last={i === d.types.length - 1}
            onPress={() => {
              setError(null);
              setEdit({ ...x, steps: x.steps.map((s) => ({ ...s })) });
            }}
          />
        ))}
      </Section>
      <Button
        title="Add a request type"
        icon="add"
        variant="secondary"
        onPress={() => {
          setError(null);
          setEdit({ name: '', description: null, hasAmount: false, steps: [{ rule: 'manager' }], active: true });
        }}
      />
      <Txt v="small" center color={t.c.muted}>
        Each request goes to the approvers in order. Someone already in the list, or the one who asks, is skipped. When nobody is found the admin approves.
      </Txt>

      <Sheet visible={!!edit} onClose={() => setEdit(null)} title={edit?.id ? translate(edit.name) : translate('Add a request type')}>
        {edit ? (
          <View style={{ padding: 16, gap: 10 }}>
            <Banner text={error} />
            <Field label="Name" value={edit.name} onChangeText={(v) => setEdit({ ...edit, name: v })} placeholder="For example: Loan exception" />
            <Field label="Description" value={edit.description ?? ''} onChangeText={(v) => setEdit({ ...edit, description: v })} optional />
            <SwitchRow
              title="Has an amount"
              subtitle="The person enters an amount in ETB"
              value={edit.hasAmount}
              onChange={(v) => setEdit({ ...edit, hasAmount: v })}
            />
            <Txt v="label">Who approves, in order</Txt>
            {edit.steps.map((s, i) => (
              <View key={i} style={{ gap: 6, padding: 10, borderWidth: 1, borderColor: t.c.border, borderRadius: 10 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                  <Txt v="h3">{tx('Step {0}', String(i + 1))}</Txt>
                  {edit.steps.length > 1 ? (
                    <IconButton name="trash-outline" label="Remove" onPress={() => setEdit({ ...edit, steps: edit.steps.filter((_x, j) => j !== i) })} />
                  ) : null}
                </View>
                <Select
                  label="Approver"
                  value={s.rule}
                  options={APPROVER_RULES.map((r) => ({ value: r, label: translate(APPROVER_RULE_LABELS[r]) }))}
                  onChange={(v) => setStep(i, { rule: v as ApproverRule, roleKey: null, userId: null })}
                />
                {s.rule === 'role' ? (
                  <Select
                    label="Position"
                    value={s.roleKey ?? null}
                    options={d.roles.map((r) => ({ value: r.key, label: r.label }))}
                    onChange={(v) => setStep(i, { roleKey: v })}
                  />
                ) : null}
                {s.rule === 'person' ? (
                  <Select
                    label="Person"
                    value={s.userId ?? null}
                    options={d.people.map((p) => ({ value: p.id, label: p.name, sub: p.title }))}
                    onChange={(v) => setStep(i, { userId: v })}
                  />
                ) : null}
                {edit.hasAmount ? (
                  <Field
                    label="Only from this amount (ETB)"
                    value={s.minAmount ? String(s.minAmount) : ''}
                    onChangeText={(v) => setStep(i, { minAmount: Number(v.replace(/[^\d]/g, '')) || null })}
                    keyboardType="number-pad"
                    optional
                  />
                ) : null}
              </View>
            ))}
            {edit.steps.length < 8 ? (
              <Button
                title="Add a step"
                small
                variant="ghost"
                icon="add"
                onPress={() => setEdit({ ...edit, steps: [...edit.steps, { rule: 'next_manager' }] })}
              />
            ) : null}
            {edit.id ? <SwitchRow title="In use" value={edit.active} onChange={(v) => setEdit({ ...edit, active: v })} last /> : null}
            <Button title="Save" onPress={save} loading={busy} disabled={edit.name.trim().length < 2} />
            {edit.id ? (
              <Button
                title="Delete this request type"
                variant="danger"
                onPress={async () => {
                  setError(null);
                  try {
                    await api(`${base}/types/${edit.id}`, { method: 'DELETE' });
                    qc.invalidateQueries({ queryKey: ['approvals-setup'] });
                    qc.invalidateQueries({ queryKey: ['approvals'] });
                    toast('Deleted');
                    setEdit(null);
                  } catch (e: any) {
                    setError(e.message);
                  }
                }}
              />
            ) : null}
          </View>
        ) : null}
      </Sheet>
    </Screen>
  );
}
