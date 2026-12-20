import { APPROVAL_STATUS_LABELS, type ApprovalStatus, type ApprovalStepStatus } from '@blp/shared';
import React, { useState } from 'react';
import { RefreshControl, View } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../models/api';
import { useAuth } from '../../controllers/AuthContext';
import { translate, tx } from '../../i18n/index';
import { openFetchedUrl } from '../../services/open';
import { useTheme } from '../../theme/theme';
import { dateText, dateTimeText } from '../../utils/dates';
import { PeoplePicker } from '../../components/PeoplePicker';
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

interface Summary {
  id: string;
  typeName: string;
  title: string;
  amount: number | null;
  status: ApprovalStatus;
  requesterName: string;
  requesterTitle: string;
  createdAt: string;
  steps: { done: number; total: number };
  waitingFor: string | null;
  myTurn: boolean;
}
interface Step {
  id: string;
  stepNo: number;
  approverName: string;
  approverTitle: string;
  status: ApprovalStepStatus;
  comment: string | null;
  decidedAt: string | null;
}
interface Detail extends Summary {
  details: string | null;
  hasAmount: boolean;
  round: number;
  stepList: Step[];
  history: { round: number; steps: Step[] }[];
  files: { id: string; name: string; mimeType: string; size: number }[];
  notes: { text: string; sub?: string; warn?: boolean }[];
  source: { type: string; id: string } | null;
  can: { decide: boolean; edit: boolean; cancel: boolean; reassign: boolean; attach: boolean };
}
interface RequestType {
  id: string;
  name: string;
  description: string | null;
  hasAmount: boolean;
}

const TONE: Record<ApprovalStatus, 'good' | 'accent' | 'bad' | 'neutral'> = {
  pending: 'accent',
  approved: 'good',
  rejected: 'bad',
  returned: 'accent',
  cancelled: 'neutral',
};
const birr = (n: number) => `${Intl.NumberFormat('en', { maximumFractionDigits: 2 }).format(n)} ETB`;
const toNumber = (s: string) => (s.trim() ? Number(s.replace(/[^\d.]/g, '')) : null);
const refresh = (qc: ReturnType<typeof useQueryClient>) => ['approvals', 'today', 'notifications'].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));

/** Pick a file and upload it as a private file of this person; returns its id and name. */
export async function pickAndUpload(): Promise<{ id: string; name: string } | null> {
  const r = await DocumentPicker.getDocumentAsync({ copyToCacheDirectory: true, multiple: false });
  if (r.canceled || !r.assets?.[0]) return null;
  const a = r.assets[0];
  const form = new FormData();
  if (a.file) form.append('file', a.file, a.name);
  else form.append('file', { uri: a.uri, name: a.name, type: a.mimeType ?? 'application/octet-stream' } as any);
  const res = await api<{ data: { id: string } }>('/files?private=true', { form });
  return { id: res.data.id, name: a.name };
}

type Box = 'todo' | 'mine' | 'done' | 'all';

/** To approve, my requests, decided by me, and (admin) every request. */
export function ApprovalsScreen({ navigation, route }: any) {
  const { me } = useAuth();
  const admin = me?.user.role === 'bank_admin';
  const [box, setBox] = useState<Box>(route.params?.box ?? 'todo');
  const q = useQuery({ queryKey: ['approvals', box], queryFn: () => api<{ items: Summary[] }>(`/approvals?box=${box}`).then((r) => r.items) });
  const items = q.data ?? [];
  const empty: Record<Box, [string, string]> = {
    todo: ['Nothing waiting for you', 'Requests that need your approval come here.'],
    mine: ['No requests yet', 'Ask for a purchase, an expense, travel or anything that needs approval.'],
    done: ['Nothing decided yet', 'Requests you approved, sent back or rejected come here.'],
    all: ['No requests yet', 'Every request in the organisation comes here.'],
  };
  return (
    <Screen
      refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} />}
      footer={<Button title="New request" icon="add" onPress={() => navigation.navigate('ApprovalForm')} />}
    >
      <Chips
        options={[
          { value: 'todo', label: translate('To approve') },
          { value: 'mine', label: translate('My requests') },
          { value: 'done', label: translate('Decided') },
          ...(admin ? [{ value: 'all', label: translate('All') }] : []),
        ]}
        value={box}
        onChange={(v) => setBox(v as Box)}
      />
      {items.map((r) => (
        <Card key={r.id} onPress={() => navigation.navigate('ApprovalDetail', { id: r.id })} style={{ gap: 4 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
            <Txt v="h3" style={{ flex: 1 }}>
              {r.title}
            </Txt>
            <Badge text={translate(r.myTurn ? 'Your turn' : APPROVAL_STATUS_LABELS[r.status])} tone={r.myTurn ? 'bad' : TONE[r.status]} />
          </View>
          <Txt v="small">
            {[
              translate(r.typeName),
              r.amount !== null ? birr(r.amount) : null,
              box === 'mine' ? null : r.requesterName,
              dateText(r.createdAt.slice(0, 10), { month: 'short' }),
            ]
              .filter(Boolean)
              .join(' · ')}
          </Txt>
          {r.status === 'pending' && r.waitingFor && !r.myTurn ? (
            <Txt v="small">{tx('Step {0} of {1} · with {2}', String(r.steps.done + 1), String(r.steps.total), r.waitingFor)}</Txt>
          ) : null}
        </Card>
      ))}
      {!items.length && !q.isLoading ? <EmptyState icon="checkmark-done-outline" title={empty[box][0]} body={empty[box][1]} /> : null}
    </Screen>
  );
}

/** A new request: the kind and what is asked are required; the amount when the kind has one. Details and files are optional. */
export function ApprovalForm({ navigation }: any) {
  const qc = useQueryClient();
  const toast = useToast();
  const types = useQuery({ queryKey: ['approvals', 'types'], queryFn: () => api<{ items: RequestType[] }>('/approvals/types').then((r) => r.items) });
  const [typeId, setTypeId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [amount, setAmount] = useState('');
  const [details, setDetails] = useState('');
  const [files, setFiles] = useState<{ id: string; name: string }[]>([]);
  const [busy, setBusy] = useState(false);
  const { err, setErr, bind } = useFormState();
  const type = types.data?.find((x) => x.id === typeId);
  const amountNum = toNumber(amount);
  const route = useQuery({
    queryKey: ['approvals', 'preview', typeId, type?.hasAmount ? amountNum : null],
    enabled: !!typeId,
    queryFn: () =>
      api<{ items: { name: string; title: string }[] }>(
        `/approvals/preview?typeId=${typeId}${type?.hasAmount && amountNum !== null ? `&amount=${amountNum}` : ''}`,
      ).then((r) => r.items),
  });
  const submit = async () => {
    if (!typeId) return setErr({ banner: '', fields: { typeId: 'Choose what kind of request this is' } });
    if (title.trim().length < 3) return setErr({ banner: '', fields: { title: 'Say what you are asking for' } });
    setBusy(true);
    try {
      const r = await api<{ data: { id: string } }>('/approvals', {
        body: {
          typeId,
          title: title.trim(),
          details: details.trim() || null,
          ...(type?.hasAmount ? { amount: amountNum } : {}),
          fileIds: files.map((f) => f.id),
        },
      });
      refresh(qc);
      toast('Request sent');
      navigation.replace('ApprovalDetail', { id: r.data.id });
    } catch (e) {
      setErr(formErrors(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Screen footer={<Button title="Send for approval" onPress={submit} loading={busy} />}>
      <Banner text={err?.banner} />
      <Select
        label="Kind of request"
        value={typeId}
        options={(types.data ?? []).map((x) => ({ value: x.id, label: translate(x.name), sub: x.description ?? undefined }))}
        onChange={bind('typeId', setTypeId)}
        error={err?.fields.typeId}
      />
      <Field
        label="What are you asking for?"
        value={title}
        onChangeText={bind('title', setTitle)}
        error={err?.fields.title}
        placeholder="For example: New generator for Hawassa branch"
      />
      {type?.hasAmount ? (
        <Field label="Amount (ETB)" value={amount} onChangeText={bind('amount', setAmount)} error={err?.fields.amount} keyboardType="decimal-pad" />
      ) : null}
      {route.data?.length ? <Txt v="small">{tx('Goes to: {0}', route.data.map((p) => p.name).join(' → '))}</Txt> : null}
      <MoreDetails label="Details and attachments">
        <Field label="Details" value={details} onChangeText={setDetails} optional multiline placeholder="Why it is needed, quotations, dates…" />
        {files.map((f) => (
          <Row
            key={f.id}
            icon="document-attach-outline"
            title={f.name}
            onPress={() => setFiles(files.filter((x) => x.id !== f.id))}
            subtitle={translate('Tap to remove')}
          />
        ))}
        <Button
          title="Attach a file"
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

const STEP_ICON: Record<ApprovalStepStatus, string> = {
  approved: 'checkmark-circle',
  rejected: 'close-circle',
  returned: 'arrow-undo-circle',
  pending: 'time-outline',
  waiting: 'ellipse-outline',
};
const STEP_LABEL: Record<ApprovalStepStatus, string> = {
  approved: 'Approved',
  rejected: 'Rejected',
  returned: 'Sent back',
  pending: 'Deciding now',
  waiting: 'Next',
};

function Steps({ steps }: { steps: Step[] }) {
  const t = useTheme();
  const color = (s: ApprovalStepStatus) =>
    s === 'approved' ? t.c.success : s === 'rejected' ? t.c.danger : s === 'returned' || s === 'pending' ? t.c.accent : t.c.muted;
  return (
    <>
      {steps.map((s, i) => (
        <Row
          key={s.id}
          icon={STEP_ICON[s.status] as any}
          iconColor={color(s.status)}
          title={s.approverName}
          subtitle={[s.approverTitle, translate(STEP_LABEL[s.status]), s.decidedAt ? dateTimeText(s.decidedAt) : null, s.comment ? `“${s.comment}”` : null]
            .filter(Boolean)
            .join(' · ')}
          last={i === steps.length - 1}
        />
      ))}
    </>
  );
}

export function ApprovalDetail({ route }: any) {
  const t = useTheme();
  const id: string = route.params.id;
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({ queryKey: ['approvals', 'one', id], queryFn: () => api<{ data: Detail }>(`/approvals/${id}`).then((r) => r.data) });
  const [sheet, setSheet] = useState<'approve' | 'return' | 'reject' | 'edit' | 'reassign' | null>(null);
  const [comment, setComment] = useState('');
  const [title, setTitle] = useState('');
  const [amount, setAmount] = useState('');
  const [details, setDetails] = useState('');
  const [person, setPerson] = useState<Record<string, boolean>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const d = q.data;
  const run = async (fn: () => Promise<any>, msg: string) => {
    setError(null);
    setBusy(true);
    try {
      await fn();
      refresh(qc);
      toast(msg);
      setSheet(null);
      setComment('');
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  if (!d) return <Screen>{q.error ? <Banner text={(q.error as any).message} /> : null}</Screen>;
  const open = (s: typeof sheet) => {
    setError(null);
    setComment('');
    if (s === 'edit') {
      setTitle(d.title);
      setAmount(d.amount === null ? '' : String(d.amount));
      setDetails(d.details ?? '');
    }
    if (s === 'reassign') setPerson({});
    setSheet(s);
  };
  const decide = (decision: 'approve' | 'return' | 'reject') =>
    run(
      () => api(`/approvals/${id}/decide`, { body: { decision, comment: comment.trim() || null } }),
      decision === 'approve' ? 'Approved' : decision === 'return' ? 'Sent back' : 'Rejected',
    );
  const footer = d.can.decide ? (
    <View style={{ gap: 8 }}>
      <Button title="Approve" icon="checkmark" onPress={() => open('approve')} />
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <View style={{ flex: 1 }}>
          <Button title="Send back" variant="secondary" onPress={() => open('return')} />
        </View>
        <View style={{ flex: 1 }}>
          <Button title="Reject" variant="danger" onPress={() => open('reject')} />
        </View>
      </View>
    </View>
  ) : d.can.edit ? (
    <Button title="Change and send again" onPress={() => open('edit')} />
  ) : undefined;
  const sheetTitle: Record<NonNullable<typeof sheet>, string> = {
    approve: 'Approve',
    return: 'Send back for changes',
    reject: 'Reject',
    edit: 'Change and send again',
    reassign: 'Give to someone else',
  };
  return (
    <Screen refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} />} footer={footer}>
      <Card style={{ gap: 6 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
          <Txt v="title" style={{ flex: 1 }}>
            {d.title}
          </Txt>
          <Badge text={translate(APPROVAL_STATUS_LABELS[d.status])} tone={TONE[d.status]} />
        </View>
        <Txt v="muted">{translate(d.typeName)}</Txt>
        {d.amount !== null ? <Txt v="h2">{birr(d.amount)}</Txt> : null}
        {d.details ? <Txt>{d.details}</Txt> : null}
        <Txt v="small">{tx('From {0} · {1}', [d.requesterName, d.requesterTitle].filter(Boolean).join(', '), dateTimeText(d.createdAt))}</Txt>
      </Card>
      <Banner text={error} />
      {d.notes.length ? (
        <Section title={d.source?.type === 'expense' ? 'Budget' : d.source?.type === 'asset_repair' ? 'The asset' : 'About this request'}>
          {d.notes.map((n, i) => (
            <Row
              key={i}
              icon={n.warn ? 'warning-outline' : 'wallet-outline'}
              iconColor={n.warn ? t.c.danger : undefined}
              title={n.text}
              subtitle={n.sub}
              last={i === d.notes.length - 1}
            />
          ))}
        </Section>
      ) : null}

      <Section title={tx('Approval steps ({0} of {1})', String(d.steps.done), String(d.steps.total))}>
        <Steps steps={d.stepList} />
      </Section>

      {d.files.length || d.can.attach ? (
        <Section title="Attachments">
          {d.files.map((f, i) => (
            <Row
              key={f.id}
              icon="document-outline"
              title={f.name}
              subtitle={`${Math.max(1, Math.round(f.size / 1024))} KB`}
              chevron
              last={i === d.files.length - 1 && !d.can.attach}
              onPress={() =>
                openFetchedUrl(async () => (await api<{ data: { url: string } }>(`/approvals/${id}/files/${f.id}/link`)).data.url).catch((e) =>
                  toast(e.message),
                )
              }
            />
          ))}
          {d.can.attach ? (
            <Row
              icon="attach"
              title="Attach a file"
              last
              onPress={() =>
                pickAndUpload()
                  .then((f) => (f ? run(() => api(`/approvals/${id}/files`, { body: { fileId: f.id } }), 'Added') : undefined))
                  .catch((e) => toast(e.message))
              }
            />
          ) : null}
        </Section>
      ) : null}

      {d.history.map((h) => (
        <Section key={h.round} title={tx('Earlier round {0}', String(h.round))}>
          <Steps steps={h.steps} />
        </Section>
      ))}

      {d.can.reassign ? <Button title="Give the waiting step to someone else" variant="secondary" onPress={() => open('reassign')} /> : null}
      {d.can.cancel ? (
        <Button
          title="Cancel this request"
          variant="ghost"
          onPress={() => run(() => api(`/approvals/${id}/cancel`, { method: 'POST' }), 'Request cancelled')}
        />
      ) : null}

      <Sheet visible={!!sheet} onClose={() => setSheet(null)} title={sheet ? translate(sheetTitle[sheet]) : ''}>
        <Banner text={error} />
        {sheet === 'approve' || sheet === 'return' || sheet === 'reject' ? (
          <>
            <Field
              label={sheet === 'approve' ? 'Comment' : sheet === 'return' ? 'What needs to change?' : 'Why is it rejected?'}
              value={comment}
              onChangeText={setComment}
              optional={sheet === 'approve'}
              multiline
            />
            <Button
              title={sheetTitle[sheet]}
              variant={sheet === 'reject' ? 'danger' : 'primary'}
              loading={busy}
              disabled={sheet !== 'approve' && comment.trim().length < 2}
              onPress={() => decide(sheet)}
            />
          </>
        ) : null}
        {sheet === 'edit' ? (
          <>
            <Field label="What are you asking for?" value={title} onChangeText={setTitle} />
            {d.hasAmount ? <Field label="Amount (ETB)" value={amount} onChangeText={setAmount} keyboardType="decimal-pad" /> : null}
            <Field label="Details" value={details} onChangeText={setDetails} optional multiline />
            <Button
              title="Send again"
              loading={busy}
              disabled={title.trim().length < 3}
              onPress={() =>
                run(
                  () =>
                    api(`/approvals/${id}/resubmit`, {
                      body: { title: title.trim(), details: details.trim() || null, ...(d.hasAmount ? { amount: toNumber(amount) } : {}) },
                    }),
                  'Request sent',
                )
              }
            />
          </>
        ) : null}
        {sheet === 'reassign' ? (
          <>
            <Txt v="small">For example when the approver is on leave. Choose one person.</Txt>
            <PeoplePicker
              value={person}
              onChange={(v) =>
                setPerson(
                  Object.fromEntries(
                    Object.keys(v)
                      .slice(-1)
                      .map((k) => [k, false]),
                  ),
                )
              }
            />
            <Button
              title="Give it to them"
              loading={busy}
              disabled={!Object.keys(person).length}
              onPress={() => run(() => api(`/approvals/${id}/reassign`, { body: { approverId: Object.keys(person)[0] } }), 'Given to someone else')}
            />
          </>
        ) : null}
      </Sheet>
    </Screen>
  );
}
