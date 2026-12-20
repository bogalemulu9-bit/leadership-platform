import { tx } from '../../i18n/index';
import React, { useState } from 'react';
import { Platform, RefreshControl, View } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { MODULE_KEYS, MODULE_LABELS } from '@blp/shared';
import { api } from '../../models/api';
import { useAuth } from '../../controllers/AuthContext';
import { friendlyDate } from '../../utils/dates';
import { openFetchedUrl } from '../../services/open';
import { useTheme } from '../../theme/theme';
import {
  Badge,
  Banner,
  Button,
  Card,
  Chips,
  EmptyState,
  Field,
  Loading,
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

// ---------------- Go-live checklist (Bank Admin) ----------------

interface Check {
  key: string;
  level: 'required' | 'recommended' | 'optional';
  ok: boolean;
  title: string;
  detail: string;
  screen?: string;
}

export function GoLiveScreen({ navigation }: any) {
  const t = useTheme();
  const q = useQuery({
    queryKey: ['checklist'],
    queryFn: () => api<{ data: { ready: boolean; items: Check[] } }>('/onboarding/checklist').then((r) => r.data),
  });
  if (!q.data) return <Loading />;
  const groups: { level: Check['level']; title: string }[] = [
    { level: 'required', title: 'Needed to start' },
    { level: 'recommended', title: 'Before inviting the pilot group' },
    { level: 'optional', title: 'When ready' },
  ];
  const done = q.data.items.filter((i) => i.ok).length;
  return (
    <Screen refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} />}>
      <Card style={{ gap: 6 }}>
        <Txt v="h2">{q.data.ready ? 'Ready to start the pilot' : 'Not ready yet'}</Txt>
        <Txt v="muted">
          {done} of {q.data.items.length} checks done
        </Txt>
      </Card>
      {groups.map((g) => {
        const items = q.data!.items.filter((i) => i.level === g.level);
        if (!items.length) return null;
        return (
          <Section key={g.level} title={g.title}>
            {items.map((i, n) => (
              <Row
                key={i.key}
                icon={i.ok ? 'checkmark-circle' : g.level === 'required' ? 'close-circle' : 'ellipse-outline'}
                iconColor={i.ok ? t.c.success : g.level === 'required' ? t.c.danger : t.c.accent}
                title={i.title}
                subtitle={i.detail}
                chevron={!!i.screen && !i.ok}
                onPress={i.screen && !i.ok ? () => navigation.navigate(i.screen) : undefined}
                last={n === items.length - 1}
              />
            ))}
          </Section>
        );
      })}
      {!q.data.items.find((i) => i.key === 'structure')?.ok ? (
        <Button title="Import branches and people" icon="cloud-upload-outline" onPress={() => navigation.navigate('Onboarding')} />
      ) : null}
    </Screen>
  );
}

// ---------------- Bulk onboarding (Bank Admin) ----------------

interface Preview {
  id: string;
  units: { new: number; exists: number; errors: number };
  people: { new: number; exists: number; errors: number };
  errors: { sheet: string; row: number; message: string }[];
  byRole: { role: string; n: number }[];
}

export function OnboardingScreen() {
  const t = useTheme();
  const qc = useQueryClient();
  const toast = useToast();
  const [preview, setPreview] = useState<Preview | null>(null);
  const [result, setResult] = useState<{ id: string; unitsCreated: number; usersCreated: number; hasWelcomeList: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const imports = useQuery({
    queryKey: ['imports'],
    queryFn: () =>
      api<{ items: { id: string; fileName: string; status: string; result: any; hasWelcomeList: boolean; createdAt: string }[] }>('/onboarding/imports').then(
        (r) => r.items,
      ),
  });

  const template = () =>
    openFetchedUrl(async () => (await api<{ data: { url: string } }>('/onboarding/template-link', { body: {} })).data.url).catch((e) => toast(e.message));
  const welcome = (id: string) =>
    openFetchedUrl(async () => (await api<{ data: { url: string } }>(`/onboarding/${id}/welcome-link`, { body: {} })).data.url).catch((e) => toast(e.message));
  const choose = async () => {
    setError(null);
    const r = await DocumentPicker.getDocumentAsync({
      type: ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', '*/*'],
      copyToCacheDirectory: true,
    });
    if (r.canceled || !r.assets?.[0]) return;
    const a = r.assets[0];
    setBusy(true);
    try {
      const form = new FormData();
      if (a.file) form.append('file', a.file, a.name);
      else form.append('file', { uri: a.uri, name: a.name, type: a.mimeType ?? 'application/octet-stream' } as any);
      setPreview((await api<{ data: Preview }>('/onboarding/preview', { form })).data);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  const doImport = async () => {
    setBusy(true);
    try {
      const r = await api<{ data: { unitsCreated: number; usersCreated: number; hasWelcomeList: boolean } }>(`/onboarding/${preview!.id}/import`, { body: {} });
      setResult({ id: preview!.id, ...r.data });
      setPreview(null);
      ['imports', 'checklist', 'users', 'orgUnits', 'adminUsers'].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  const forget = async (id: string) => {
    await api(`/onboarding/${id}/welcome`, { method: 'DELETE' }).catch(() => null);
    setResult((r) => (r ? { ...r, hasWelcomeList: false } : r));
    qc.invalidateQueries({ queryKey: ['imports'] });
    toast('Welcome list deleted');
  };

  if (result) {
    return (
      <Screen footer={<Button title="Done" variant="secondary" onPress={() => setResult(null)} />}>
        <Card style={{ gap: 6 }}>
          <Txt v="h2">Imported</Txt>
          <Txt>
            {result.unitsCreated} units and {result.usersCreated} people added.
          </Txt>
        </Card>
        {result.hasWelcomeList ? (
          <Card style={{ gap: 10 }}>
            <Txt v="h3">Welcome list</Txt>
            <Txt v="muted">Each new person, with a temporary password that works once. Hand them out privately (not in a group), then delete the list.</Txt>
            <Button title="Download welcome list" icon="download-outline" onPress={() => welcome(result.id)} />
            <Button title="Delete the list now" variant="ghost" onPress={() => forget(result.id)} />
          </Card>
        ) : null}
      </Screen>
    );
  }
  if (preview) {
    return (
      <Screen
        footer={
          <View style={{ gap: 8 }}>
            <Button
              title={`Import ${preview.units.new} units and ${preview.people.new} people`}
              onPress={doImport}
              loading={busy}
              disabled={!preview.units.new && !preview.people.new}
            />
            <Button title="Cancel" variant="ghost" onPress={() => setPreview(null)} />
          </View>
        }
      >
        <Banner text={error} />
        <Card style={{ gap: 8 }}>
          <Txt v="h3">Structure</Txt>
          <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
            <Badge text={`${preview.units.new} new`} tone="good" />
            <Badge text={`${preview.units.exists} already there`} />
            {preview.units.errors ? <Badge text={`${preview.units.errors} with errors`} tone="bad" /> : null}
          </View>
          <Txt v="h3">People</Txt>
          <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
            <Badge text={`${preview.people.new} new`} tone="good" />
            <Badge text={`${preview.people.exists} already there`} />
            {preview.people.errors ? <Badge text={`${preview.people.errors} with errors`} tone="bad" /> : null}
          </View>
          {preview.byRole.length ? <Txt v="small">{preview.byRole.map((r) => `${r.n} ${r.role}`).join(' · ')}</Txt> : null}
        </Card>
        {preview.errors.length ? (
          <Section title="Rows with errors (skipped)">
            {preview.errors.slice(0, 60).map((e, i) => (
              <Row
                key={i}
                icon="alert-circle-outline"
                iconColor={t.c.danger}
                title={e.message}
                subtitle={tx('{0}, row {1}', e.sheet, e.row)}
                last={i === Math.min(59, preview.errors.length - 1)}
              />
            ))}
          </Section>
        ) : null}
        <Txt v="small">Units and people already in the app are kept as they are. You can fix the file and upload it again at any time.</Txt>
      </Screen>
    );
  }
  return (
    <Screen footer={<Button title="Choose the filled file" icon="document-attach-outline" onPress={choose} loading={busy} />}>
      <Banner text={error} />
      <Card style={{ gap: 10 }}>
        <Txt v="h3">Set up the whole region in one go</Txt>
        <Txt v="muted">
          One Excel file with two sheets: Structure (regions, areas, branches with codes) and People (name, email, role, unit, phone). Easiest on a computer.
        </Txt>
        <Button title="Download the Excel template" icon="download-outline" variant="secondary" onPress={template} />
        {Platform.OS === 'web' ? null : <Txt v="small">Tip: fill it on a computer, email it to yourself, then choose it here.</Txt>}
      </Card>
      {imports.data?.length ? (
        <Section title="Earlier imports">
          {imports.data.map((i, n) => (
            <Row
              key={i.id}
              icon={i.status === 'imported' ? 'checkmark-done-outline' : 'time-outline'}
              title={i.fileName}
              subtitle={`${friendlyDate(i.createdAt.slice(0, 10))} · ${i.status === 'imported' ? `${i.result?.unitsCreated ?? 0} units, ${i.result?.usersCreated ?? 0} people` : 'not imported'}${i.hasWelcomeList ? ' · welcome list kept' : ''}`}
              right={i.hasWelcomeList ? <Button title="List" small variant="ghost" onPress={() => welcome(i.id)} /> : undefined}
              last={n === imports.data!.length - 1}
            />
          ))}
        </Section>
      ) : null}
    </Screen>
  );
}

// ---------------- Usage (Bank Admin) ----------------

interface Usage {
  days: number;
  total: number;
  active: number;
  daily: { day: string; users: number }[];
  modules: { entity: string; n: number }[];
  people: { id: string; fullName: string; role: string; unitName: string | null; lastLoginAt: string | null; actions: number; activeDays: number }[];
}

const ENTITY: Record<string, string> = {
  mailbox: 'Email setup',
  signer_profile: 'Letter settings',
  feedback: 'Feedback',
  vip: 'VIP list',
  telegram_group: 'Telegram groups',
  upload_kpi: 'Weekly KPI file',
  upload_watchlist: 'Watchlist file',
  letter_signature: 'Signature',
  letter_stamp: 'Stamp',
  task: 'Tasks',
  appointment: 'Calendar',
  note: 'Notes',
  directive: 'Directives',
  letter: 'Letters',
  broadcast: 'Broadcasts',
  finding: 'Findings',
  visit: 'Visits',
  key_customer: 'Key customers',
  watchlist_loan: 'Watchlist',
  email: 'Email',
  contact: 'Contacts',
  report_schedule: 'Reports',
};

export function UsageScreen() {
  const t = useTheme();
  const [days, setDays] = useState<'7' | '14' | '30'>('14');
  const q = useQuery({ queryKey: ['usage', days], queryFn: () => api<{ data: Usage }>(`/onboarding/usage?days=${days}`).then((r) => r.data) });
  const d = q.data;
  const max = Math.max(1, ...(d?.daily.map((x) => x.users) ?? [1]));
  return (
    <Screen refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} />}>
      <Chips
        value={days}
        onChange={setDays}
        options={[
          { value: '7', label: '7 days' },
          { value: '14', label: '14 days' },
          { value: '30', label: '30 days' },
        ]}
      />
      {!d ? (
        <Loading />
      ) : (
        <>
          <Card style={{ gap: 10 }}>
            <Txt v="h2">
              {d.active} of {d.total} people used the app
            </Txt>
            <Txt v="small">People active each day</Txt>
            <View
              style={{ height: 70, flexDirection: 'row', alignItems: 'flex-end', gap: 3 }}
              accessibilityLabel={d.daily.map((x) => `${x.day}: ${x.users}`).join(', ')}
            >
              {d.daily.length ? (
                d.daily.map((x) => (
                  <View key={x.day} style={{ flex: 1, height: Math.max(3, (x.users / max) * 70), backgroundColor: t.c.link, borderRadius: 3 }} />
                ))
              ) : (
                <Txt v="small">No activity yet</Txt>
              )}
            </View>
          </Card>
          {d.modules.length ? (
            <Section title="What people did">
              {d.modules.map((m, i) => (
                <Row
                  key={m.entity}
                  icon="pulse-outline"
                  title={ENTITY[m.entity] ?? m.entity.replace(/_/g, ' ')}
                  right={<Txt v="label">{m.n}</Txt>}
                  last={i === d.modules.length - 1}
                />
              ))}
            </Section>
          ) : null}
          <Section title="People">
            {d.people.map((p, i) => (
              <Row
                key={p.id}
                icon={p.activeDays ? 'person' : 'person-outline'}
                iconColor={p.activeDays ? t.c.success : t.c.muted}
                title={p.fullName}
                subtitle={`${p.role}${p.unitName ? ` · ${p.unitName}` : ''} · ${p.lastLoginAt ? `last signed in ${friendlyDate(p.lastLoginAt.slice(0, 10))}` : 'never signed in'}`}
                right={
                  <Txt v="small">
                    {p.activeDays} day{p.activeDays === 1 ? '' : 's'}
                  </Txt>
                }
                last={i === d.people.length - 1}
              />
            ))}
          </Section>
        </>
      )}
    </Screen>
  );
}

// ---------------- Feedback ----------------

interface Fb {
  id: string;
  kind: 'problem' | 'idea' | 'praise';
  moduleKey: string | null;
  message: string;
  status: 'new' | 'planned' | 'done' | 'wont';
  adminNote: string | null;
  createdAt: string;
  userName?: string;
  bankName?: string;
}
const KIND = { problem: 'Problem', idea: 'Idea', praise: 'Works well' } as const;
const STATUS = { new: 'New', planned: 'Planned', done: 'Done', wont: 'Not planned' } as const;
const statusTone = (s: Fb['status']) => (s === 'done' ? 'good' : s === 'planned' ? 'accent' : s === 'wont' ? 'neutral' : 'bad');

/** Everyone: tell us in a few words. Mandatory: what kind, and the message. */
export function FeedbackScreen() {
  const { me } = useAuth();
  const qc = useQueryClient();
  const toast = useToast();
  const [kind, setKind] = useState<Fb['kind']>('problem');
  const [moduleKey, setModuleKey] = useState<string>('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const { err, setErr, bind } = useFormState();
  const mine = useQuery({ queryKey: ['feedbackMine'], queryFn: () => api<{ items: Fb[] }>('/feedback/mine').then((r) => r.items) });
  const send = async () => {
    if (message.trim().length < 5) return setErr({ banner: '', fields: { message: 'Write a few words' } });
    setBusy(true);
    try {
      await api('/feedback', { body: { kind, moduleKey: moduleKey || null, message: message.trim(), appInfo: `${Platform.OS} 1.6` } });
      setMessage('');
      qc.invalidateQueries({ queryKey: ['feedbackMine'] });
      toast('Thank you. Your Bank Admin will answer here.');
    } catch (e) {
      setErr(formErrors(e));
    } finally {
      setBusy(false);
    }
  };
  const modules = MODULE_KEYS.filter((m) => me?.modules.includes(m));
  return (
    <Screen footer={<Button title="Send feedback" icon="send" onPress={send} loading={busy} />}>
      <Banner text={err?.banner} />
      <Chips value={kind} onChange={setKind} options={(Object.keys(KIND) as Fb['kind'][]).map((k) => ({ value: k, label: KIND[k] }))} />
      <Field
        label={kind === 'problem' ? 'What went wrong?' : kind === 'idea' ? 'What would help you?' : 'What works well?'}
        value={message}
        onChangeText={bind('message', setMessage)}
        multiline
        error={err?.fields.message}
      />
      <Select
        label="Part of the app"
        optional
        value={moduleKey}
        onChange={setModuleKey}
        options={[...modules.map((m) => ({ value: m, label: MODULE_LABELS[m] })), { value: 'other', label: 'Something else' }]}
      />
      {mine.data?.length ? (
        <Section title="What you sent">
          {mine.data.map((f, i) => (
            <Row
              key={f.id}
              icon={f.kind === 'problem' ? 'bug-outline' : f.kind === 'idea' ? 'bulb-outline' : 'heart-outline'}
              title={f.message}
              subtitle={`${STATUS[f.status]}${f.adminNote ? ` · ${f.adminNote}` : ''}`}
              right={<Badge text={STATUS[f.status]} tone={statusTone(f.status) as any} />}
              last={i === mine.data!.length - 1}
            />
          ))}
        </Section>
      ) : null}
    </Screen>
  );
}

/** Bank Admin (own bank) and Super Admin (all banks): read and answer feedback. */
export function FeedbackAdminScreen() {
  const t = useTheme();
  const { me } = useAuth();
  const isSuper = me?.user.role === 'super_admin';
  const qc = useQueryClient();
  const toast = useToast();
  const [open, setOpen] = useState<Fb | null>(null);
  const [status, setStatus] = useState<Fb['status']>('planned');
  const [note, setNote] = useState('');
  const q = useQuery({ queryKey: ['feedbackAll'], queryFn: () => api<{ items: Fb[] }>('/feedback').then((r) => r.items) });
  const save = async () => {
    try {
      await api(`/feedback/${open!.id}`, { method: 'PATCH', body: { status, adminNote: note.trim() || null } });
      qc.invalidateQueries({ queryKey: ['feedbackAll'] });
      setOpen(null);
      toast('Answered: the sender is told');
    } catch (e: any) {
      toast(e.message);
    }
  };
  const counts = (q.data ?? []).reduce((a: Record<string, number>, f) => ((a[f.status] = (a[f.status] ?? 0) + 1), a), {});
  return (
    <Screen refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} />}>
      {q.data?.length ? (
        <>
          <Txt v="muted">
            {counts.new ?? 0} new · {counts.planned ?? 0} planned · {counts.done ?? 0} done
          </Txt>
          {q.data.map((f) => (
            <Card
              key={f.id}
              onPress={() => {
                setOpen(f);
                setStatus(f.status === 'new' ? 'planned' : f.status);
                setNote(f.adminNote ?? '');
              }}
              style={{ gap: 6, borderLeftWidth: 4, borderLeftColor: f.kind === 'problem' ? t.c.danger : f.kind === 'idea' ? t.c.accent : t.c.success }}
            >
              <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
                <Txt v="small" style={{ flex: 1 }}>
                  {KIND[f.kind]} · {f.userName}
                  {isSuper && f.bankName ? ` · ${f.bankName}` : ''} · {friendlyDate(f.createdAt.slice(0, 10))}
                  {f.moduleKey ? ` · ${MODULE_LABELS[f.moduleKey as keyof typeof MODULE_LABELS] ?? f.moduleKey}` : ''}
                </Txt>
                <Badge text={STATUS[f.status]} tone={statusTone(f.status) as any} />
              </View>
              <Txt>{f.message}</Txt>
              {f.adminNote ? <Txt v="small">Answer: {f.adminNote}</Txt> : null}
            </Card>
          ))}
        </>
      ) : q.isLoading ? null : (
        <EmptyState icon="chatbox-ellipses-outline" title="No feedback yet" body="Pilot users send problems and ideas from Settings > Send feedback." />
      )}
      <Sheet visible={!!open} onClose={() => setOpen(null)} title="Answer">
        <View style={{ padding: 16, paddingBottom: 28, gap: 12 }}>
          <Txt v="muted">{open?.message}</Txt>
          <Chips value={status} onChange={setStatus} options={(Object.keys(STATUS) as Fb['status'][]).map((s) => ({ value: s, label: STATUS[s] }))} />
          <Field label="Answer to the sender" value={note} onChangeText={setNote} optional multiline />
          <Button title="Save and tell the sender" onPress={save} />
        </View>
      </Sheet>
    </Screen>
  );
}
