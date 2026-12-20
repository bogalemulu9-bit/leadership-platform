import { dateTimeText } from '../../utils/dates';
import { tx } from '../../i18n/index';
import { AiEmailButton, AiSummary } from '../ai/AiPieces';
import React, { useEffect, useLayoutEffect, useState } from 'react';
import { Platform, RefreshControl, View } from 'react-native';
import * as WebBrowser from 'expo-web-browser';
import * as DocumentPicker from 'expo-document-picker';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../models/api';
import { useAuth } from '../../controllers/AuthContext';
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
  IconButton,
  Loading,
  MoreDetails,
  Row,
  Screen,
  Section,
  Segmented,
  SwitchRow,
  Txt,
  formErrors,
  useFormState,
  useToast,
} from '../../components/index';
import { shortTime } from './MessagesScreen';

interface Account {
  id: string;
  emailAddress: string;
  displayName: string | null;
  status: string;
  lastError: string | null;
  lastSyncAt: string | null;
}
interface AccountInfo {
  account: Account | null;
  draftFor: { id: string; emailAddress: string; ownerName: string }[];
  microsoft?: boolean;
}
interface MailItem {
  id: string;
  fromAddr: string | null;
  fromName: string | null;
  toAddrs: string[];
  subject: string | null;
  receivedAt: string;
  isRead: boolean;
  hasAttachments: boolean;
}
export interface Draft {
  id: string;
  accountId: string;
  ownerId: string;
  authorId: string;
  authorName: string;
  ownerName: string;
  fromAddress: string;
  to: string[];
  cc: string[];
  bcc: string[];
  subject: string;
  body: string;
  attachmentIds: string[];
  inReplyTo: string | null;
  status: 'draft' | 'submitted' | 'sent' | 'failed';
  error: string | null;
  updatedAt: string;
}

/** Inbox, Sent and Drafts of the user's own mailbox. Assistants see only drafts they write for the person they assist. */
export function MailScreen({ navigation }: any) {
  const t = useTheme();
  const { me } = useAuth();
  const assistant = me?.user.role === 'assistant';
  const [box, setBox] = useState<'inbox' | 'sent' | 'drafts'>(assistant ? 'drafts' : 'inbox');
  const info = useQuery({ queryKey: ['mailAccount'], queryFn: () => api<{ data: AccountInfo }>('/mail/account').then((r) => r.data) });
  const list = useQuery({
    queryKey: ['mail', box],
    enabled: !!info.data?.account && box !== 'drafts',
    queryFn: () => api<{ data: { items: MailItem[]; error: string | null } }>(`/mail/messages?folder=${box}&refresh=1`).then((r) => r.data),
  });
  const drafts = useQuery({ queryKey: ['mailDrafts'], enabled: box === 'drafts', queryFn: () => api<{ items: Draft[] }>('/mail/drafts').then((r) => r.items) });
  useLayoutEffect(() => {
    if (info.data?.account)
      navigation.setOptions({
        headerRight: () => (
          <IconButton name="settings-outline" label="Mailbox settings" color={t.c.onPrimary} onPress={() => navigation.navigate('MailSetup')} />
        ),
      });
  }, [navigation, info.data?.account, t]);

  if (info.isLoading) return <Loading />;
  const canCompose = !!info.data?.account || !!info.data?.draftFor.length;
  if (!info.data?.account && !assistant) {
    return (
      <Screen footer={<Button title="Connect my mailbox" icon="mail-outline" onPress={() => navigation.navigate('MailSetup')} />}>
        <EmptyState
          icon="mail-outline"
          title="Your email, in the app"
          body="Read, reply and send with CC, BCC and attachments. Mail you send also appears in Outlook's Sent folder."
        />
        <Banner tone="info" text="Connect only if your bank's IT allows mail access (IMAP and SMTP) from outside the office network." />
      </Screen>
    );
  }
  if (assistant && !info.data?.draftFor.length) {
    return (
      <Screen>
        <EmptyState
          icon="mail-outline"
          title="Nothing to draft for yet"
          body="The person you assist has not connected a mailbox, or you are not linked yet (Bank Admin)."
        />
      </Screen>
    );
  }
  return (
    <Screen
      refreshControl={
        <RefreshControl refreshing={list.isRefetching || drafts.isRefetching} onRefresh={() => void (box === 'drafts' ? drafts.refetch() : list.refetch())} />
      }
      footer={
        canCompose ? (
          <Button
            title={assistant ? `Write for ${info.data!.draftFor[0].ownerName}` : 'Write an email'}
            icon="create-outline"
            onPress={() => navigation.navigate('MailCompose', {})}
          />
        ) : undefined
      }
    >
      {!assistant ? (
        <Chips
          value={box}
          onChange={setBox}
          options={[
            { value: 'inbox', label: 'Inbox' },
            { value: 'sent', label: 'Sent' },
            { value: 'drafts', label: 'Drafts' },
          ]}
        />
      ) : null}
      <Banner text={box !== 'drafts' ? list.data?.error : null} />
      {box === 'drafts' ? (
        drafts.data?.length ? (
          <Section>
            {drafts.data.map((d, i) => (
              <Row
                key={d.id}
                icon={d.status === 'failed' ? 'alert-circle-outline' : d.status === 'submitted' ? 'hourglass-outline' : 'document-text-outline'}
                iconColor={d.status === 'failed' ? t.c.danger : undefined}
                title={d.subject || '(no subject)'}
                subtitle={`${d.status === 'submitted' ? (d.authorId === me?.user.id ? 'Waiting for review' : tx('From {0}: please review', d.authorName)) : d.status === 'failed' ? 'Not sent' : 'Draft'} · ${d.to.join(', ') || 'no recipient yet'}`}
                chevron
                last={i === drafts.data!.length - 1}
                onPress={() => navigation.navigate('MailCompose', { draftId: d.id })}
              />
            ))}
          </Section>
        ) : drafts.isLoading ? null : (
          <EmptyState icon="document-text-outline" title="No drafts" />
        )
      ) : list.data?.items.length ? (
        <Section>
          {list.data.items.map((m, i) => (
            <Row
              key={m.id}
              icon={m.isRead ? 'mail-open-outline' : 'mail-unread'}
              iconColor={m.isRead ? undefined : t.c.link}
              title={`${box === 'sent' ? tx('To {0}', m.toAddrs[0] ?? '') : m.fromName || m.fromAddr || ''}`}
              subtitle={`${m.subject || '(no subject)'}${m.hasAttachments ? ' · 📎' : ''}`}
              right={<Txt v="small">{shortTime(m.receivedAt)}</Txt>}
              chevron
              last={i === list.data!.items.length - 1}
              onPress={() => navigation.navigate('MailRead', { id: m.id })}
            />
          ))}
        </Section>
      ) : list.isLoading ? (
        <Loading />
      ) : (
        <EmptyState icon="mail-outline" title={box === 'inbox' ? 'Inbox is empty' : 'Nothing sent yet'} />
      )}
    </Screen>
  );
}

export function MailRead({ navigation, route }: any) {
  const t = useTheme();
  const toast = useToast();
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ['mailMessage', route.params.id],
    queryFn: () =>
      api<{
        data: {
          id: string;
          subject: string;
          date: string;
          from: { name: string | null; address: string };
          to: { address: string }[];
          cc: { address: string }[];
          messageId: string;
          text: string;
          attachments: { index: number; filename: string; size: number }[];
        };
      }>(`/mail/messages/${route.params.id}`).then((r) => r.data),
  });
  useEffect(() => {
    if (q.data) qc.invalidateQueries({ queryKey: ['mail', 'inbox'] });
  }, [q.data]);
  if (q.isError)
    return (
      <Screen>
        <Banner text={(q.error as any)?.message} />
      </Screen>
    );
  if (!q.data) return <Loading />;
  const m = q.data;
  const quote = `\n\n--- On ${new Date(m.date).toLocaleString()}, ${m.from.name ?? m.from.address} wrote:\n${m.text
    .split('\n')
    .map((l) => `> ${l}`)
    .join('\n')}`;
  const reply = (all: boolean) =>
    navigation.navigate('MailCompose', {
      prefill: {
        to: [m.from.address],
        cc: all ? [...m.to, ...m.cc].map((x) => x.address) : [],
        subject: /^re:/i.test(m.subject) ? m.subject : `Re: ${m.subject}`,
        body: quote,
        inReplyTo: m.messageId,
      },
    });
  return (
    <Screen
      footer={
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <View style={{ flex: 1 }}>
            <Button title="Reply" icon="arrow-undo-outline" onPress={() => reply(false)} />
          </View>
          <View style={{ flex: 1 }}>
            <Button title="Reply all" variant="secondary" onPress={() => reply(true)} />
          </View>
          <View style={{ flex: 1 }}>
            <Button
              title="Forward"
              variant="secondary"
              onPress={() =>
                navigation.navigate('MailCompose', {
                  prefill: { subject: `Fwd: ${m.subject}`, body: `\n\n--- Forwarded message from ${m.from.address}:\n${m.text}` },
                })
              }
            />
          </View>
        </View>
      }
    >
      <Card style={{ gap: 6 }}>
        <Txt v="h2">{m.subject || '(no subject)'}</Txt>
        <Txt v="label">{m.from.name ? `${m.from.name} <${m.from.address}>` : m.from.address}</Txt>
        <Txt v="small">
          To {m.to.map((x) => x.address).join(', ')}
          {m.cc.length ? ` · cc ${m.cc.map((x) => x.address).join(', ')}` : ''}
        </Txt>
        <Txt v="small">{dateTimeText(m.date)}</Txt>
      </Card>
      {m.attachments.length ? (
        <Section title="Attachments">
          {m.attachments.map((a, i) => (
            <Row
              key={a.index}
              icon="attach-outline"
              title={a.filename}
              subtitle={`${Math.max(1, Math.round(a.size / 1024))} KB`}
              chevron
              last={i === m.attachments.length - 1}
              onPress={() =>
                openFetchedUrl(
                  async () => (await api<{ data: { url: string } }>(`/mail/messages/${m.id}/attachments/${a.index}/link`, { body: {} })).data.url,
                ).catch((e) => toast(e.message))
              }
            />
          ))}
        </Section>
      ) : null}
      <AiSummary messageId={m.id} />
      <Card>
        <Txt selectable>{m.text}</Txt>
      </Card>
      <Button
        title="Make a task from this email"
        variant="ghost"
        icon="checkmark-done-outline"
        onPress={() => navigation.navigate('TaskForm', { title: m.subject })}
      />
    </Screen>
  );
}

const splitAddrs = (s: string) =>
  s
    .split(/[,;\s]+/)
    .map((x) => x.trim())
    .filter(Boolean);

/** To, CC, BCC, subject, text and attachments. Mandatory: one recipient and a subject. */
export function MailCompose({ navigation, route }: any) {
  const t = useTheme();
  const { me } = useAuth();
  const toast = useToast();
  const qc = useQueryClient();
  const assistant = me?.user.role === 'assistant';
  const info = useQuery({ queryKey: ['mailAccount'], queryFn: () => api<{ data: AccountInfo }>('/mail/account').then((r) => r.data) });
  const existing = useQuery({
    queryKey: ['mailDraft', route.params?.draftId],
    enabled: !!route.params?.draftId,
    queryFn: () => api<{ items: Draft[] }>('/mail/drafts').then((r) => r.items.find((d) => d.id === route.params.draftId) ?? null),
  });
  const p = route.params?.prefill ?? {};
  const [draftId, setDraftId] = useState<string | null>(route.params?.draftId ?? null);
  const [to, setTo] = useState((p.to ?? []).join(', '));
  const [cc, setCc] = useState((p.cc ?? []).join(', '));
  const [bcc, setBcc] = useState('');
  const [subject, setSubject] = useState(p.subject ?? '');
  const [body, setBody] = useState(p.body ?? '');
  const [files, setFiles] = useState<{ id: string; name: string }[]>([]);
  const [accountId, setAccountId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const { err, setErr, bind } = useFormState();
  const d = existing.data;

  useEffect(() => {
    if (!d) return;
    setTo(d.to.join(', '));
    setCc(d.cc.join(', '));
    setBcc(d.bcc.join(', '));
    setSubject(d.subject);
    setBody(d.body);
    setFiles(d.attachmentIds.map((id, i) => ({ id, name: `Attachment ${i + 1}` })));
  }, [d?.id]);

  const owner = d ? d.ownerId === me?.user.id : !assistant;
  const payload = () => ({
    to: splitAddrs(to),
    cc: splitAddrs(cc),
    bcc: splitAddrs(bcc),
    subject: subject.trim(),
    body,
    attachmentIds: files.map((f) => f.id),
    ...(p.inReplyTo && !draftId ? { inReplyTo: p.inReplyTo } : {}),
  });
  const saveDraft = async () => {
    const body = payload();
    if (draftId) return (await api<{ data: Draft }>(`/mail/drafts/${draftId}`, { method: 'PATCH', body })).data;
    const r = await api<{ data: Draft }>('/mail/drafts', { body: { ...body, ...(assistant ? { accountId: accountId ?? info.data?.draftFor[0]?.id } : {}) } });
    setDraftId(r.data.id);
    return r.data;
  };
  const run = async (what: 'save' | 'send' | 'submit') => {
    const fields: Record<string, string> = {};
    if (what !== 'save' && !splitAddrs(to).length && !splitAddrs(cc).length && !splitAddrs(bcc).length) fields.to = 'Add at least one recipient';
    if (what !== 'save' && !subject.trim()) fields.subject = 'Write a subject';
    if (Object.keys(fields).length) return setErr({ banner: '', fields });
    setBusy(true);
    try {
      const saved = await saveDraft();
      if (what === 'send') await api(`/mail/drafts/${saved.id}/send`, { body: {} });
      if (what === 'submit') await api(`/mail/drafts/${saved.id}/submit`, { body: {} });
      ['mail', 'mailDrafts', 'mailDraft'].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
      toast(what === 'send' ? 'Sent' : what === 'submit' ? `Sent to ${saved.ownerName} for review` : 'Draft saved');
      navigation.goBack();
    } catch (e) {
      setErr(formErrors(e));
    } finally {
      setBusy(false);
    }
  };
  const attach = async () => {
    const r = await DocumentPicker.getDocumentAsync({ copyToCacheDirectory: true, multiple: false });
    if (r.canceled || !r.assets?.[0]) return;
    const a = r.assets[0];
    try {
      const form = new FormData();
      if (a.file) form.append('file', a.file, a.name);
      else form.append('file', { uri: a.uri, name: a.name, type: a.mimeType ?? 'application/octet-stream' } as any);
      const res = await api<{ data: { id: string } }>('/files?private=true', { form });
      setFiles((f) => [...f, { id: res.data.id, name: a.name }]);
    } catch (e: any) {
      toast(e.message);
    }
  };
  const from = d?.fromAddress ?? (assistant ? info.data?.draftFor[0]?.emailAddress : info.data?.account?.emailAddress);

  return (
    <Screen
      footer={
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <View style={{ flex: 1 }}>
            <Button title="Save draft" variant="secondary" onPress={() => run('save')} disabled={busy} />
          </View>
          <View style={{ flex: 1 }}>
            {owner ? (
              <Button title="Send" icon="send" onPress={() => run('send')} loading={busy} />
            ) : (
              <Button title="Send for review" icon="send" onPress={() => run('submit')} loading={busy} disabled={d?.status === 'submitted'} />
            )}
          </View>
        </View>
      }
    >
      <Banner text={err?.banner || d?.error} />
      {d && d.authorId !== d.ownerId && owner ? <Banner tone="info" text={tx('Drafted by {0}. Check it, change anything, then send.', d.authorName)} /> : null}
      <Txt v="small">From {from ?? '…'}</Txt>
      <Field
        label="To"
        value={to}
        onChangeText={bind('to', setTo)}
        keyboardType="email-address"
        autoCapitalize="none"
        error={err?.fields.to}
        hint="Separate addresses with commas"
      />
      <Field label="CC" value={cc} onChangeText={setCc} optional keyboardType="email-address" autoCapitalize="none" error={err?.fields.cc} />
      <MoreDetails label="BCC">
        <Field label="BCC (hidden)" value={bcc} onChangeText={setBcc} optional keyboardType="email-address" autoCapitalize="none" error={err?.fields.bcc} />
      </MoreDetails>
      <Field label="Subject" value={subject} onChangeText={bind('subject', setSubject)} error={err?.fields.subject} />
      <Field label="Message" value={body} onChangeText={setBody} multiline />
      <AiEmailButton replyTo={p.inReplyTo ? body : undefined} onDone={(text) => setBody((b: string) => (b.trim() ? `${text}\n\n${b}` : text))} />
      <Section title="Attachments" action={<Button title="Add" small variant="ghost" icon="attach-outline" onPress={attach} />}>
        {files.length ? (
          files.map((f, i) => (
            <Row
              key={f.id}
              icon="document-attach-outline"
              title={f.name}
              right={<IconButton name="close" label={tx('Remove {0}', f.name)} onPress={() => setFiles((x) => x.filter((y) => y.id !== f.id))} />}
              last={i === files.length - 1}
            />
          ))
        ) : (
          <Row icon="attach-outline" title="No attachments" subtitle="Up to 10 files, 20 MB in total" last />
        )}
      </Section>
      {d && d.status !== 'sent' ? (
        <Button
          title="Delete draft"
          variant="ghost"
          onPress={async () => {
            await api(`/mail/drafts/${d.id}`, { method: 'DELETE' }).catch(() => null);
            qc.invalidateQueries({ queryKey: ['mailDrafts'] });
            navigation.goBack();
          }}
        />
      ) : null}
    </Screen>
  );
}

const PRESETS: Record<string, { imapHost: string; imapPort: number; imapSecure: boolean; smtpHost: string; smtpPort: number; smtpSecure: boolean }> = {
  outlook: { imapHost: 'outlook.office365.com', imapPort: 993, imapSecure: true, smtpHost: 'smtp.office365.com', smtpPort: 587, smtpSecure: false },
  gmail: { imapHost: 'imap.gmail.com', imapPort: 993, imapSecure: true, smtpHost: 'smtp.gmail.com', smtpPort: 465, smtpSecure: true },
  other: { imapHost: '', imapPort: 993, imapSecure: true, smtpHost: '', smtpPort: 587, smtpSecure: false },
};

/** Mandatory: email, password, and the two server names (filled in for Outlook and Gmail). Both are tested before saving. */
export function MailSetup({ navigation }: any) {
  const qc = useQueryClient();
  const toast = useToast();
  const info = useQuery({ queryKey: ['mailAccount'], queryFn: () => api<{ data: AccountInfo }>('/mail/account').then((r) => r.data) });
  const [kind, setKind] = useState<'outlook' | 'gmail' | 'other'>('outlook');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [s, setS] = useState(PRESETS.outlook);
  const [username, setUsername] = useState('');
  const [selfSigned, setSelfSigned] = useState(false);
  const [busy, setBusy] = useState(false);
  const { err, setErr, bind } = useFormState();
  const choose = (k: typeof kind) => {
    setKind(k);
    setS(PRESETS[k]);
  };
  const [withPassword, setWithPassword] = useState(false);
  const ms = !!info.data?.microsoft;
  const showForm = !ms || withPassword;

  /** Microsoft's own sign-in page (with the bank's MFA). No mailbox password is typed in the app. */
  const signInMicrosoft = async () => {
    setBusy(true);
    setErr(null as any);
    const done = async () => {
      const r = await info.refetch();
      qc.invalidateQueries({ queryKey: ['mail'] });
      if (r.data?.account?.status === 'active') {
        toast('Mailbox connected');
        navigation.goBack();
      }
      setBusy(false);
    };
    try {
      const { data } = await api<{ data: { url: string } }>('/mail/microsoft/start', { body: {} });
      if (Platform.OS === 'web') {
        const w = window.open(data.url, 'blp-microsoft', 'width=520,height=700');
        const onMsg = (e: MessageEvent) => {
          if (typeof e.data === 'string' && e.data.startsWith('blp-mail-')) {
            window.removeEventListener('message', onMsg);
            void done();
          }
        };
        window.addEventListener('message', onMsg);
        if (!w) setBusy(false);
      } else {
        await WebBrowser.openAuthSessionAsync(data.url, 'blp://mail');
        await done();
      }
    } catch (e) {
      setErr(formErrors(e));
      setBusy(false);
    }
  };
  const save = async () => {
    setBusy(true);
    try {
      await api('/mail/account', {
        method: 'PUT',
        body: { emailAddress: email.trim(), password, username: username.trim() || undefined, ...s, allowSelfSigned: selfSigned },
      });
      ['mailAccount', 'mail'].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
      toast('Mailbox connected');
      navigation.goBack();
    } catch (e) {
      setErr(formErrors(e));
    } finally {
      setBusy(false);
    }
  };
  const acc = info.data?.account;
  return (
    <Screen footer={showForm ? <Button title="Test and connect" onPress={save} loading={busy} /> : undefined}>
      <Banner text={err?.banner} />
      {acc ? (
        <Card style={{ gap: 8 }}>
          <Txt v="label">Connected: {acc.emailAddress}</Txt>
          {acc.lastError ? <Txt v="small">{acc.lastError}</Txt> : null}
          {acc.status === 'reauth_needed' && ms ? (
            <Button title="Sign in with Microsoft again" icon="logo-microsoft" onPress={signInMicrosoft} loading={busy} />
          ) : null}
          <Button
            title="Disconnect"
            variant="ghost"
            onPress={async () => {
              await api('/mail/account', { method: 'DELETE' }).catch(() => null);
              ['mailAccount', 'mail'].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
              navigation.goBack();
            }}
          />
        </Card>
      ) : null}
      {ms ? (
        <Card style={{ gap: 10 }}>
          <Txt v="h3">Outlook / Microsoft 365</Txt>
          <Txt v="small">Sign in on Microsoft's page with your work account. Your password is not typed or kept in this app.</Txt>
          <Button title="Sign in with Microsoft" icon="logo-microsoft" onPress={signInMicrosoft} loading={busy && !withPassword} />
          {!withPassword ? <Button title="Use a password instead" variant="ghost" small onPress={() => setWithPassword(true)} /> : null}
        </Card>
      ) : null}
      {showForm ? (
        <>
          <Segmented
            value={kind}
            onChange={choose}
            options={[
              { value: 'outlook', label: 'Outlook / 365' },
              { value: 'gmail', label: 'Gmail' },
              { value: 'other', label: 'Other' },
            ]}
          />
          <Field
            label="Email address"
            value={email}
            onChangeText={bind('emailAddress', setEmail)}
            keyboardType="email-address"
            autoCapitalize="none"
            error={err?.fields.emailAddress}
          />
          <Field
            label="Password"
            value={password}
            onChangeText={bind('password', setPassword)}
            secure
            error={err?.fields.password}
            hint={kind === 'gmail' ? 'Use an app password from your Google account' : 'Your mailbox password, or an app password if your bank uses one'}
          />
          {kind === 'other' ? (
            <>
              <Field
                label="Incoming server (IMAP)"
                value={s.imapHost}
                onChangeText={(v) => setS({ ...s, imapHost: v })}
                autoCapitalize="none"
                error={err?.fields.imapHost}
                placeholder="mail.yourbank.com"
              />
              <Field
                label="Outgoing server (SMTP)"
                value={s.smtpHost}
                onChangeText={(v) => setS({ ...s, smtpHost: v })}
                autoCapitalize="none"
                error={err?.fields.smtpHost}
                placeholder="mail.yourbank.com"
              />
            </>
          ) : null}
          <MoreDetails label="Advanced">
            <Field label="Username" value={username} onChangeText={setUsername} optional autoCapitalize="none" hint="If different from the email address" />
            <Field label="IMAP port" value={String(s.imapPort)} onChangeText={(v) => setS({ ...s, imapPort: Number(v) || 0 })} keyboardType="number-pad" />
            <SwitchRow title="IMAP uses SSL" value={s.imapSecure} onChange={(v) => setS({ ...s, imapSecure: v })} />
            <Field label="SMTP port" value={String(s.smtpPort)} onChangeText={(v) => setS({ ...s, smtpPort: Number(v) || 0 })} keyboardType="number-pad" />
            <SwitchRow
              title="SMTP uses SSL (port 465)"
              subtitle="Off = STARTTLS (port 587)"
              value={s.smtpSecure}
              onChange={(v) => setS({ ...s, smtpSecure: v })}
            />
            <SwitchRow title="Accept the bank server's own certificate" subtitle="Only if IT asks you to" value={selfSigned} onChange={setSelfSigned} last />
          </MoreDetails>
          <Txt v="small">The password is stored encrypted and is used only to read and send your mail. Only you can read your mail in the app.</Txt>
        </>
      ) : null}
    </Screen>
  );
}
