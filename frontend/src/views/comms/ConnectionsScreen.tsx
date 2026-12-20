import * as Clipboard from 'expo-clipboard';
import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../models/api';
import { Badge, Banner, Button, Card, Field, Loading, Row, Screen, Section, Segmented, Txt, useToast } from '../../components/index';

interface Conn {
  sms: { provider: 'test' | 'africastalking' | 'http'; config: Record<string, any>; enabled: boolean } | null;
  telegram: { botUsername: string; botName: string; token: string; status: string } | null;
  telegramGroups: { id: string; name: string; connected: boolean; linkCode: string | null; isActive: boolean }[];
}

/** Bank Admin: the bank's SMS provider and Telegram bot. Keys are stored encrypted and shown only as ••••1234. */
export function ConnectionsScreen({ navigation }: any) {
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({ queryKey: ['connections'], queryFn: () => api<{ data: Conn }>('/connections').then((r) => r.data) });
  const [provider, setProvider] = useState<'test' | 'africastalking' | 'http'>('test');
  const [f, setF] = useState<Record<string, string>>({});
  const [testTo, setTestTo] = useState('');
  const [token, setToken] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!q.data?.sms) return;
    setProvider(q.data.sms.provider);
    const c = q.data.sms.config;
    setF(Object.fromEntries(Object.entries(c).filter(([k, v]) => k !== 'provider' && typeof v === 'string' && !v.startsWith('••••')) as [string, string][]));
  }, [q.data?.sms?.provider]);

  if (!q.data) return <Loading />;
  const d = q.data;
  const set = (k: string) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  const run = async (fn: () => Promise<any>, msg: string) => {
    setBusy(true);
    setError(null);
    try {
      const r = await fn();
      qc.invalidateQueries({ queryKey: ['connections'] });
      qc.invalidateQueries({ queryKey: ['broadcastOptions'] });
      toast(r?.data?.note ? `${msg} (${r.data.note})` : msg);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  const smsBody = () =>
    provider === 'test'
      ? { provider }
      : provider === 'africastalking'
        ? { provider, username: f.username ?? '', apiKey: f.apiKey || undefined, senderId: f.senderId || null }
        : {
            provider,
            url: f.url ?? '',
            method: 'POST',
            contentType: f.contentType === 'form' ? 'form' : 'json',
            bodyTemplate: f.bodyTemplate || '{"to":"{to}","message":"{text}","from":"{sender}"}',
            headerName: f.headerName || null,
            headerValue: f.headerValue || undefined,
            senderId: f.senderId || null,
          };
  const secretHint = (k: string) => (d.sms?.config?.[k] ? `Saved (${d.sms.config[k]}). Leave empty to keep it.` : undefined);

  return (
    <Screen>
      <Banner text={error} />
      <Card style={{ gap: 12 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <Txt v="h3" style={{ flex: 1 }}>
            SMS
          </Txt>
          {d.sms ? (
            <Badge text={d.sms.provider === 'test' ? 'Test mode' : 'Connected'} tone={d.sms.provider === 'test' ? 'accent' : 'good'} />
          ) : (
            <Badge text="Not connected" />
          )}
        </View>
        <Segmented
          value={provider}
          onChange={setProvider}
          options={[
            { value: 'test', label: 'Test mode' },
            { value: 'africastalking', label: "Africa's Talking" },
            { value: 'http', label: 'Other gateway' },
          ]}
        />
        {provider === 'test' ? <Txt v="muted">Messages are logged but not really sent. Use it to try broadcasts before you have a provider.</Txt> : null}
        {provider === 'africastalking' ? (
          <>
            <Field label="Username" value={f.username ?? ''} onChangeText={set('username')} autoCapitalize="none" />
            <Field label="API key" value={f.apiKey ?? ''} onChangeText={set('apiKey')} secure hint={secretHint('apiKey')} />
            <Field
              label="Sender ID"
              value={f.senderId ?? ''}
              onChangeText={set('senderId')}
              optional
              autoCapitalize="characters"
              hint="Up to 11 letters, approved by the provider"
            />
          </>
        ) : null}
        {provider === 'http' ? (
          <>
            <Txt v="muted">For Ethio Telecom bulk SMS or any SMS aggregator with a web address. Ask the provider for the details.</Txt>
            <Field label="Gateway address" value={f.url ?? ''} onChangeText={set('url')} autoCapitalize="none" placeholder="https://sms.provider.et/api/send" />
            <Field
              label="Request body"
              value={f.bodyTemplate ?? '{"to":"{to}","message":"{text}","from":"{sender}"}'}
              onChangeText={set('bodyTemplate')}
              autoCapitalize="none"
              multiline
              hint="{to}, {text} and {sender} are filled in"
            />
            <Field
              label="Key header name"
              value={f.headerName ?? ''}
              onChangeText={set('headerName')}
              optional
              autoCapitalize="none"
              placeholder="Authorization"
            />
            <Field label="Key header value" value={f.headerValue ?? ''} onChangeText={set('headerValue')} optional secure hint={secretHint('headerValue')} />
            <Field label="Sender ID" value={f.senderId ?? ''} onChangeText={set('senderId')} optional />
          </>
        ) : null}
        <Button
          title="Save SMS connection"
          onPress={() => run(() => api('/connections/sms', { method: 'PUT', body: smsBody() }), 'SMS connection saved')}
          loading={busy}
        />
        {d.sms ? (
          <View style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-end' }}>
            <View style={{ flex: 1 }}>
              <Field label="Send a test SMS to" value={testTo} onChangeText={setTestTo} keyboardType="phone-pad" optional />
            </View>
            <Button
              title="Test"
              variant="secondary"
              onPress={() => run(() => api('/connections/sms/test', { body: { to: testTo } }), 'Test SMS sent')}
              disabled={!testTo.trim() || busy}
            />
          </View>
        ) : null}
      </Card>

      <Card style={{ gap: 12 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <Txt v="h3" style={{ flex: 1 }}>
            Telegram bot
          </Txt>
          {d.telegram ? <Badge text={`@${d.telegram.botUsername}`} tone="good" /> : <Badge text="Not connected" />}
        </View>
        {d.telegram ? (
          <Txt v="small">{d.telegram.status}</Txt>
        ) : (
          <Txt v="muted">
            In Telegram, open @BotFather, send /newbot, choose a name, and paste the token here. Then leaders can connect their Telegram groups from Messages.
          </Txt>
        )}
        <Field
          label="Bot token"
          value={token}
          onChangeText={setToken}
          secure
          autoCapitalize="none"
          hint={d.telegram ? `Saved (${d.telegram.token}). Paste a new one to replace it.` : undefined}
        />
        <Button
          title="Connect bot"
          onPress={() => run(() => api('/connections/telegram', { method: 'PUT', body: { botToken: token.trim() } }), 'Telegram bot connected')}
          loading={busy}
          disabled={!token.trim()}
        />
      </Card>

      {d.telegramGroups.length ? (
        <Section title="Telegram groups">
          {d.telegramGroups.map((g, i) => (
            <Row
              key={g.id}
              icon="paper-plane-outline"
              title={g.name}
              subtitle={!g.isActive ? 'Disconnected' : g.connected ? 'Connected' : `Waiting for /connect ${g.linkCode}`}
              last={i === d.telegramGroups.length - 1}
            />
          ))}
        </Section>
      ) : null}
      <Txt v="small">WhatsApp groups cannot be connected yet: WhatsApp's business service does not support group chats like Telegram does.</Txt>
      <MicrosoftConnection />
      <Section title="AI assistant">
        <Row
          icon="sparkles-outline"
          title="AI services and rules"
          subtitle="Any AI: free, paid or on your own server. What it may read."
          chevron
          last
          onPress={() => navigation.navigate('AiSetup')}
        />
      </Section>
    </Screen>
  );
}

/** Bank Admin: the app registration the bank's IT makes in Microsoft Entra, for "Sign in with Microsoft". */
function MicrosoftConnection() {
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({ queryKey: ['connections', 'microsoft'], queryFn: () => api<{ data: any }>('/connections/microsoft').then((r) => r.data) });
  const [tenantId, setTenant] = useState('');
  const [clientId, setClient] = useState('');
  const [secret, setSecret] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (q.data?.tenantId) setTenant(q.data.tenantId);
    if (q.data?.clientId) setClient(q.data.clientId);
  }, [q.data?.tenantId, q.data?.clientId]);
  const save = async (enabled = true) => {
    setBusy(true);
    setError(null);
    try {
      await api('/connections/microsoft', { method: 'PUT', body: { tenantId, clientId, clientSecret: secret || undefined, enabled } });
      setSecret('');
      qc.invalidateQueries({ queryKey: ['connections', 'microsoft'] });
      toast(enabled ? 'Microsoft sign-in saved' : 'Microsoft sign-in switched off');
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  if (!q.data) return null;
  return (
    <Section title="Microsoft 365 (Outlook) sign-in">
      <View style={{ padding: 16, gap: 12 }}>
        <Banner text={error} />
        <Txt v="small">
          Lets people connect their Outlook mailbox by signing in on Microsoft's page, with the bank's MFA, instead of typing a mailbox password. The bank's IT
          registers the app once in Microsoft Entra (see docs/EMAIL-MICROSOFT.md) and gives you the three values below.
        </Txt>
        <Row
          icon="link-outline"
          title="Redirect URI for IT"
          subtitle={q.data.redirectUri}
          onPress={async () => {
            await Clipboard.setStringAsync(q.data.redirectUri);
            toast('Copied');
          }}
          last
        />
        <Field label="Directory (tenant) ID" value={tenantId} onChangeText={setTenant} autoCapitalize="none" />
        <Field label="Application (client) ID" value={clientId} onChangeText={setClient} autoCapitalize="none" />
        <Field
          label="Client secret"
          value={secret}
          onChangeText={setSecret}
          secure
          autoCapitalize="none"
          hint={q.data.clientSecret ? `Saved (${q.data.clientSecret}). Leave empty to keep it.` : 'The secret value (not the secret ID)'}
        />
        <Button title="Save" onPress={() => save(true)} loading={busy} />
        {q.data.enabled ? <Button title="Switch off" variant="ghost" onPress={() => save(false)} /> : null}
      </View>
    </Section>
  );
}
