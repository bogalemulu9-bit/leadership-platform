import { EXPENSE_STATUS_LABELS, type ExpenseStatus } from '@blp/shared';
import React, { useEffect, useState } from 'react';
import { RefreshControl, View } from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../models/api';
import { translate, tx } from '../../i18n/index';
import { openFetchedUrl } from '../../services/open';
import { useTheme } from '../../theme/theme';
import { dateText, todayISO } from '../../utils/dates';
import { DateField } from '../../components/DateTime';
import { pickAndUpload } from '../approvals/ApprovalScreens';
import {
  Badge,
  Banner,
  Button,
  Card,
  Chips,
  EmptyState,
  Field,
  MoreDetails,
  Row,
  Screen,
  Section,
  Select,
  Sheet,
  Txt,
  formErrors,
  useFormState,
  useToast,
} from '../../components/index';

interface Line {
  budget: number;
  spent: number;
  pending: number;
  left: number;
  pct: number | null;
}
interface Overview {
  canSee: boolean;
  years: { key: string; label: string }[];
  year: string;
  settings: { approvalRequired: boolean; warnAt: number };
  unit?: { id: string; name: string; parentId: string | null };
  units?: { id: string; name: string; depth: number }[];
  total?: Line;
  ownBudget?: number;
  categories?: (Line & { categoryId: string; name: string; own: number })[];
  children?: (Line & { id: string; name: string })[];
  canSet?: boolean;
}
interface Expense {
  id: string;
  amount: number;
  category: string;
  office: string;
  description: string;
  vendor: string | null;
  spentOn: string;
  status: ExpenseStatus;
  approvalId: string | null;
  by: string;
  receipts: number;
}

export const birr = (n: number) => `${Intl.NumberFormat('en', { maximumFractionDigits: 0 }).format(n)} ETB`;
const TONE: Record<ExpenseStatus, 'good' | 'accent' | 'bad' | 'neutral'> = { pending: 'accent', approved: 'good', rejected: 'bad', cancelled: 'neutral' };
const refresh = (qc: ReturnType<typeof useQueryClient>) =>
  ['budget', 'approvals', 'today', 'notifications'].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));

/** Spent (solid) and waiting for approval (light) against the budget. */
function Bar({ l, warnAt }: { l: Line; warnAt: number }) {
  const t = useTheme();
  const pct = (n: number) => (l.budget > 0 ? Math.min(100, (n / l.budget) * 100) : n > 0 ? 100 : 0);
  const used = l.pct ?? (l.spent > 0 ? 101 : 0);
  const color = used > 100 ? t.c.danger : used >= warnAt ? t.c.accent : t.c.success;
  return (
    <View style={{ height: 6, borderRadius: 3, backgroundColor: t.c.border, overflow: 'hidden', flexDirection: 'row' }}>
      <View style={{ width: `${pct(l.spent)}%`, height: 6, backgroundColor: color }} />
      <View style={{ width: `${Math.max(0, Math.min(100 - pct(l.spent), pct(l.pending)))}%`, height: 6, backgroundColor: color, opacity: 0.35 }} />
    </View>
  );
}

function LineText({ l }: { l: Line }) {
  return (
    <Txt v="small">
      {[
        l.budget ? tx('{0} of {1}', birr(l.spent), birr(l.budget)) : tx('spent {0}, no budget', birr(l.spent)),
        l.pct !== null ? `${l.pct}%` : null,
        l.pending ? tx('{0} awaiting approval', birr(l.pending)) : null,
        l.budget ? (l.left >= 0 ? tx('{0} remaining', birr(l.left)) : tx('{0} over', birr(-l.left))) : null,
      ]
        .filter(Boolean)
        .join(' · ')}
    </Txt>
  );
}

/** One office's budget against spending, by category and by the offices under it. People who see no budget get their expenses. */
export function BudgetScreen({ navigation }: any) {
  const qc = useQueryClient();
  const toast = useToast();
  const [year, setYear] = useState<string | null>(null);
  const [unitId, setUnitId] = useState<string | null>(null);
  const [edit, setEdit] = useState<Record<string, string> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const qs = [year ? `year=${year}` : null, unitId ? `unitId=${unitId}` : null].filter(Boolean).join('&');
  const q = useQuery({
    queryKey: ['budget', 'overview', year, unitId],
    queryFn: () => api<{ data: Overview }>(`/budget${qs ? `?${qs}` : ''}`).then((r) => r.data),
  });
  const d = q.data;
  if (!d) return <Screen>{q.error ? <Banner text={(q.error as any).message} /> : null}</Screen>;
  if (!d.canSee) return <ExpensesScreen navigation={navigation} route={{ params: { box: 'mine', title: 'My expenses' } }} />;
  const save = async () => {
    if (!edit) return;
    setBusy(true);
    setError(null);
    try {
      await api('/budget/lines', {
        method: 'PUT',
        body: {
          unitId: d.unit!.id,
          year: d.year,
          items: Object.entries(edit).map(([categoryId, v]) => ({ categoryId, amount: Number(v.replace(/[^\d.]/g, '')) || 0 })),
        },
      });
      refresh(qc);
      toast('Budget saved');
      setEdit(null);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Screen
      refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} />}
      footer={<Button title="Record an expense" icon="add" onPress={() => navigation.navigate('ExpenseForm', { unitId: d.unit!.id })} />}
    >
      <Chips options={d.years.map((y) => ({ value: y.key, label: y.key }))} value={d.year} onChange={setYear} />
      {(d.units?.length ?? 0) > 1 ? (
        <Select
          label="Office"
          value={d.unit!.id}
          options={d.units!.map((u) => ({ value: u.id, label: `${'  '.repeat(Math.max(0, u.depth - 1))}${u.name}` }))}
          onChange={setUnitId}
        />
      ) : null}
      <Card style={{ gap: 8 }}>
        <Txt v="h3">{d.unit!.name}</Txt>
        <Txt v="h2">{birr(d.total!.spent)}</Txt>
        <Bar l={d.total!} warnAt={d.settings.warnAt} />
        <LineText l={d.total!} />
        <Txt v="small">{d.years.find((y) => y.key === d.year)?.label}</Txt>
      </Card>

      <Section title="By category">
        {d.categories!.map((c, i) => (
          <View key={c.categoryId}>
            <Row
              title={translate(c.name)}
              chevron
              last={i === d.categories!.length - 1}
              onPress={() => navigation.navigate('Expenses', { box: 'office', unitId: d.unit!.id, categoryId: c.categoryId, year: d.year, title: c.name })}
              subtitle={undefined}
            />
            <View style={{ paddingHorizontal: 14, paddingBottom: 12, marginTop: -6, gap: 4 }}>
              <Bar l={c} warnAt={d.settings.warnAt} />
              <LineText l={c} />
            </View>
          </View>
        ))}
      </Section>

      {d.children!.length ? (
        <Section title={tx('Offices under {0}', d.unit!.name)}>
          {d.children!.map((c, i) => (
            <View key={c.id}>
              <Row title={c.name} chevron last={i === d.children!.length - 1} onPress={() => setUnitId(c.id)} />
              <View style={{ paddingHorizontal: 14, paddingBottom: 12, marginTop: -6, gap: 4 }}>
                <Bar l={c} warnAt={d.settings.warnAt} />
                <LineText l={c} />
              </View>
            </View>
          ))}
        </Section>
      ) : null}

      <Section>
        <Row
          icon="receipt-outline"
          title="Expenses of this office"
          chevron
          onPress={() => navigation.navigate('Expenses', { box: 'office', unitId: d.unit!.id, year: d.year })}
        />
        <Row icon="person-outline" title="My expenses" chevron onPress={() => navigation.navigate('Expenses', { box: 'mine' })} />
        {d.canSet ? (
          <Row
            icon="create-outline"
            title={tx('Set the budget of {0}', d.unit!.name)}
            subtitle={tx('Its own budget: {0}', birr(d.ownBudget ?? 0))}
            chevron
            onPress={() => {
              setError(null);
              setEdit(Object.fromEntries(d.categories!.map((c) => [c.categoryId, c.own ? String(c.own) : ''])));
            }}
          />
        ) : null}
        <Row
          icon="download-outline"
          title="Download as Excel"
          last
          onPress={() =>
            openFetchedUrl(
              async () => (await api<{ data: { url: string } }>('/budget/export-link', { body: { year: d.year, unitId: d.unit!.id } })).data.url,
            ).catch((e) => toast(e.message))
          }
        />
      </Section>

      <Sheet visible={!!edit} onClose={() => setEdit(null)} title={tx('{0} · {1}', d.unit!.name, d.year)}>
        {edit ? (
          <View style={{ padding: 16, gap: 10 }}>
            <Banner text={error} />
            <Txt v="small">The budget of this office itself. The offices under it have their own.</Txt>
            {d.categories!.map((c) => (
              <Field
                key={c.categoryId}
                label={`${translate(c.name)} (ETB)`}
                value={edit[c.categoryId] ?? ''}
                onChangeText={(v) => setEdit({ ...edit, [c.categoryId]: v })}
                keyboardType="decimal-pad"
                optional
              />
            ))}
            <Button title="Save the budget" onPress={save} loading={busy} />
          </View>
        ) : null}
      </Sheet>
    </Screen>
  );
}

/** Expenses: mine, or of an office (and a category). Those that went through approval open the request. */
export function ExpensesScreen({ navigation, route }: any) {
  const t = useTheme();
  const p = route.params ?? {};
  const [box, setBox] = useState<'mine' | 'office'>(p.box ?? 'mine');
  useEffect(() => {
    if (p.title) navigation.setOptions?.({ title: translate(p.title) });
  }, [p.title]);
  const qs = new URLSearchParams({
    box,
    ...(box === 'office' && p.unitId ? { unitId: p.unitId } : {}),
    ...(p.categoryId ? { categoryId: p.categoryId } : {}),
    ...(p.year ? { year: p.year } : {}),
  });
  const q = useQuery({
    queryKey: ['budget', 'expenses', qs.toString()],
    queryFn: () => api<{ items: Expense[] }>(`/budget/expenses?${qs}`).then((r) => r.items),
  });
  const items = q.data ?? [];
  const total = items.filter((e) => e.status === 'approved').reduce((a, e) => a + e.amount, 0);
  return (
    <Screen
      refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} />}
      footer={<Button title="Record an expense" icon="add" onPress={() => navigation.navigate('ExpenseForm', p.unitId ? { unitId: p.unitId } : {})} />}
    >
      {p.unitId ? (
        <Chips
          options={[
            { value: 'office', label: translate('This office') },
            { value: 'mine', label: translate('Mine') },
          ]}
          value={box}
          onChange={setBox}
        />
      ) : null}
      {items.length ? <Txt v="small">{tx('{0} approved', birr(total))}</Txt> : null}
      <Section>
        {items.map((e, i) => (
          <Row
            key={e.id}
            icon="receipt-outline"
            iconColor={e.status === 'rejected' ? t.c.danger : undefined}
            title={`${birr(e.amount)} · ${e.description}`}
            subtitle={[translate(e.category), box === 'office' ? e.by : e.office, dateText(e.spentOn, { month: 'short' }), e.vendor]
              .filter(Boolean)
              .join(' · ')}
            right={<Badge text={translate(EXPENSE_STATUS_LABELS[e.status])} tone={TONE[e.status]} />}
            last={i === items.length - 1}
            onPress={e.approvalId ? () => navigation.navigate('ApprovalDetail', { id: e.approvalId }) : undefined}
          />
        ))}
      </Section>
      {!items.length && !q.isLoading ? (
        <EmptyState icon="receipt-outline" title="No expenses yet" body="Record what you paid for work: fuel, supplies, repairs, travel." />
      ) : null}
    </Screen>
  );
}

/** A new expense: amount, category and what it was for. Date, who was paid, the office and receipts are optional. */
export function ExpenseForm({ navigation, route }: any) {
  const qc = useQueryClient();
  const toast = useToast();
  const cats = useQuery({
    queryKey: ['budget', 'categories'],
    queryFn: () => api<{ items: { id: string; name: string }[] }>('/budget/categories').then((r) => r.items),
  });
  const ov = useQuery({ queryKey: ['budget', 'overview', null, null], queryFn: () => api<{ data: Overview }>('/budget').then((r) => r.data) });
  const [amount, setAmount] = useState('');
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [description, setDescription] = useState('');
  const [spentOn, setSpentOn] = useState<string | null>(todayISO());
  const [vendor, setVendor] = useState('');
  const [unitId, setUnitId] = useState<string | null>(route.params?.unitId ?? null);
  const [files, setFiles] = useState<{ id: string; name: string }[]>([]);
  const [busy, setBusy] = useState(false);
  const { err, setErr, bind } = useFormState();
  const submit = async () => {
    const n = Number(amount.replace(/[^\d.]/g, ''));
    if (!n) return setErr({ banner: '', fields: { amount: 'Enter the amount' } });
    if (!categoryId) return setErr({ banner: '', fields: { categoryId: 'Choose a category' } });
    if (description.trim().length < 3) return setErr({ banner: '', fields: { description: 'Say what it was for' } });
    setBusy(true);
    try {
      const r = await api<{ data: { status: ExpenseStatus; approvalId: string | null } }>('/budget/expenses', {
        body: {
          amount: n,
          categoryId,
          description: description.trim(),
          ...(spentOn ? { spentOn } : {}),
          vendor: vendor.trim() || null,
          ...(unitId ? { unitId } : {}),
          fileIds: files.map((f) => f.id),
        },
      });
      refresh(qc);
      toast(r.data.approvalId ? 'Sent for approval' : 'Expense recorded');
      navigation.goBack();
    } catch (e) {
      setErr(formErrors(e));
    } finally {
      setBusy(false);
    }
  };
  const units = ov.data?.units ?? [];
  return (
    <Screen
      footer={<Button title={ov.data?.settings.approvalRequired === false ? 'Record the expense' : 'Send for approval'} onPress={submit} loading={busy} />}
    >
      <Banner text={err?.banner} />
      <Field label="Amount (ETB)" value={amount} onChangeText={bind('amount', setAmount)} error={err?.fields.amount} keyboardType="decimal-pad" />
      <Select
        label="Category"
        value={categoryId}
        options={(cats.data ?? []).map((c) => ({ value: c.id, label: translate(c.name) }))}
        onChange={bind('categoryId', setCategoryId)}
        error={err?.fields.categoryId}
      />
      <Field
        label="What was it for?"
        value={description}
        onChangeText={bind('description', setDescription)}
        error={err?.fields.description}
        placeholder="For example: Fuel for the market day car"
      />
      <MoreDetails label="Date, paid to, office and receipt">
        <DateField label="Date" value={spentOn} onChange={setSpentOn} error={err?.fields.spentOn} />
        <Field label="Paid to" value={vendor} onChangeText={setVendor} optional placeholder="Shop or company" />
        {units.length > 1 ? (
          <Select
            label="Office"
            value={unitId}
            options={units.map((u) => ({ value: u.id, label: u.name }))}
            onChange={setUnitId}
            optional
            placeholder="My office"
          />
        ) : null}
        {files.map((f) => (
          <Row
            key={f.id}
            icon="document-attach-outline"
            title={f.name}
            subtitle={translate('Tap to remove')}
            onPress={() => setFiles(files.filter((x) => x.id !== f.id))}
          />
        ))}
        <Button
          title="Attach a receipt"
          small
          variant="ghost"
          icon="attach"
          onPress={() =>
            pickAndUpload()
              .then((f) => f && setFiles((x) => [...x, f]))
              .catch((e) => toast(e.message))
          }
        />
      </MoreDetails>
    </Screen>
  );
}
