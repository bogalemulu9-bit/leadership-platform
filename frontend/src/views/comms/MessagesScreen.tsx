import { dateText, isoOf } from '../../utils/dates';
import { dateLocale } from '../../i18n/index';
import React, { useLayoutEffect, useState } from 'react';
import { RefreshControl, View } from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../models/api';
import { useAuth } from '../../controllers/AuthContext';
import { useTheme } from '../../theme/theme';
import { Badge, Banner, Button, Card, EmptyState, Field, IconButton, Row, Screen, Section, Select, Sheet, Txt, useToast } from '../../components/index';

export interface Channel {
  id: string;
  kind: 'team' | 'telegram';
  name: string;
  level: number;
  members: number;
  unread: number;
  last: { body: string; sent_at: string; sender: string } | null;
}

export const shortTime = (iso: string) => {
  const d = new Date(iso);
  const today = new Date().toDateString() === d.toDateString();
  return today ? d.toLocaleTimeString(dateLocale(), { hour: '2-digit', minute: '2-digit' }) : dateText(isoOf(d), { month: 'short' });
};

/** One list: email, team groups (from the structure) and the bank's Telegram groups. */
export function MessagesScreen({ navigation }: any) {
  const t = useTheme();
  const { me } = useAuth();
  const qc = useQueryClient();
  const toast = useToast();
  const has = (m: string, p: string) => !!me?.modules.includes(m as any) && !!me.permissions.includes(p as any);
  const canBroadcast = has('broadcasts', 'broadcasts.send');
  const q = useQuery({
    queryKey: ['hub'],
    enabled: has('hub', 'hub.use'),
    refetchInterval: 15_000,
    queryFn: () => api<{ items: Channel[] }>('/hub').then((r) => r.items),
  });
  const mail = useQuery({
    queryKey: ['mail', 'inbox', 'summary'],
    enabled: has('email', 'email.use') && me?.user.role !== 'assistant',
    queryFn: () =>
      api<{ data: { unread: number; noAccount?: boolean } }>('/mail/messages?folder=inbox')
        .then((r) => (r.data.noAccount ? null : r.data))
        .catch(() => null),
  });
  const opts = useQuery({
    queryKey: ['broadcastOptions'],
    enabled: canBroadcast,
    queryFn: () =>
      api<{ data: { units: { id: string; name: string; level: number }[]; telegramConnected: boolean } }>('/broadcasts/options').then((r) => r.data),
  });
  const [connect, setConnect] = useState(false);
  const [name, setName] = useState('');
  const [unitId, setUnitId] = useState<string | null>(null);
  const [code, setCode] = useState<{ code: string; botUsername: string } | null>(null);

  useLayoutEffect(() => {
    if (canBroadcast)
      navigation.setOptions({
        headerRight: () => <IconButton name="megaphone-outline" label="Broadcast" color={t.c.onPrimary} onPress={() => navigation.navigate('Broadcast')} />,
      });
  }, [navigation, canBroadcast, t]);

  const makeCode = async () => {
    try {
      const r = await api<{ data: { code: string; botUsername: string } }>('/hub/telegram', { body: { name: name.trim(), orgUnitId: unitId } });
      setCode(r.data);
    } catch (e: any) {
      toast(e.message);
    }
  };

  const items = q.data ?? [];
  return (
    <Screen refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void (q.refetch(), mail.refetch())} />}>
      {has('email', 'email.use') ? (
        <Section>
          <Row
            icon="mail-outline"
            title={me?.user.role === 'assistant' ? 'Email drafts' : 'Email'}
            subtitle={
              me?.user.role === 'assistant' ? 'Write emails for the person you assist' : mail.data ? `${mail.data.unread} unread` : 'Connect your mailbox'
            }
            right={mail.data?.unread ? <Badge text={String(mail.data.unread)} tone="accent" /> : undefined}
            chevron
            last
            onPress={() => navigation.navigate('Mail')}
          />
        </Section>
      ) : null}
      {canBroadcast ? (
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <View style={{ flex: 1 }}>
            <Button title="Broadcast" icon="megaphone-outline" onPress={() => navigation.navigate('Broadcast')} />
          </View>
          <View style={{ flex: 1 }}>
            <Button title="Sent broadcasts" variant="secondary" onPress={() => navigation.navigate('Broadcasts')} />
          </View>
        </View>
      ) : null}
      {canBroadcast && me?.permissions.includes('vip.sms') ? (
        <Button title="VIP list (SMS consent)" variant="ghost" icon="star-outline" onPress={() => navigation.navigate('Vips')} />
      ) : null}
      {items.length ? (
        <Section title="Groups">
          {items.map((c, i) => (
            <Row
              key={c.id}
              icon={c.kind === 'telegram' ? 'paper-plane-outline' : 'people-outline'}
              iconColor={c.kind === 'telegram' ? '#229ED9' : undefined}
              title={c.name}
              subtitle={c.last ? `${c.last.sender}: ${c.last.body}`.slice(0, 80) : `${c.members} member${c.members === 1 ? '' : 's'}`}
              right={
                <View style={{ alignItems: 'flex-end', gap: 4 }}>
                  {c.last ? <Txt v="small">{shortTime(c.last.sent_at)}</Txt> : null}
                  {c.unread ? <Badge text={String(c.unread)} tone="accent" /> : null}
                </View>
              }
              last={i === items.length - 1}
              onPress={() => navigation.navigate('Chat', { id: c.id, name: c.name, kind: c.kind })}
            />
          ))}
        </Section>
      ) : q.isLoading ? null : has('hub', 'hub.use') ? (
        <EmptyState icon="chatbubbles-outline" title="No groups yet" body="Team groups appear for your branch, area and region." />
      ) : null}
      {canBroadcast && opts.data?.telegramConnected ? (
        <Button title="Connect a Telegram group" variant="ghost" icon="paper-plane-outline" onPress={() => setConnect(true)} />
      ) : null}

      <Sheet
        visible={connect}
        onClose={() => {
          setConnect(false);
          setCode(null);
          qc.invalidateQueries({ queryKey: ['hub'] });
        }}
        title="Connect a Telegram group"
      >
        <View style={{ padding: 16, paddingBottom: 28, gap: 12 }}>
          {code ? (
            <>
              <Txt>1. In Telegram, add @{code.botUsername} to the group.</Txt>
              <Txt>2. Send this message in the group:</Txt>
              <Card>
                <Txt v="h2" selectable>
                  /connect {code.code}
                </Txt>
              </Card>
              <Txt v="muted">The group then appears here, for everyone in the unit you chose. Messages flow both ways.</Txt>
            </>
          ) : (
            <>
              <Field label="Name" value={name} onChangeText={setName} placeholder="For example: Area 1 branch managers" />
              <Select
                label="Show it to everyone in"
                value={unitId ?? ''}
                onChange={setUnitId}
                options={(opts.data?.units ?? []).map((u) => ({ value: u.id, label: u.name, indent: u.level - 1 }))}
              />
              <Banner tone="info" text="Only groups you add the bank's bot to can be connected. Personal chats are never read." />
              <Button title="Get the code" onPress={makeCode} disabled={name.trim().length < 2 || !unitId} />
            </>
          )}
        </View>
      </Sheet>
    </Screen>
  );
}

export function ChatScreen({ navigation, route }: any) {
  const t = useTheme();
  const { me } = useAuth();
  const qc = useQueryClient();
  const toast = useToast();
  const { id, name, kind } = route.params;
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  useLayoutEffect(() => navigation.setOptions({ title: name }), [navigation, name]);
  const q = useQuery({
    queryKey: ['chat', id],
    refetchInterval: 5_000,
    queryFn: () =>
      api<{ data: { messages: { id: string; body: string; sentAt: string; senderUserId: string | null; senderName: string; delivery: string | null }[] } }>(
        `/hub/${id}/messages`,
      ).then((r) => r.data.messages),
  });
  const send = async () => {
    if (!text.trim()) return;
    setBusy(true);
    try {
      await api(`/hub/${id}/messages`, { body: { body: text.trim() } });
      setText('');
      qc.invalidateQueries({ queryKey: ['chat', id] });
      qc.invalidateQueries({ queryKey: ['hub'] });
    } catch (e: any) {
      toast(e.message);
    } finally {
      setBusy(false);
    }
  };
  const msgs = q.data ?? [];
  return (
    <Screen
      footer={
        <View style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-end' }}>
          <View style={{ flex: 1 }}>
            <Field label={kind === 'telegram' ? 'Message (also sent to Telegram)' : 'Message'} value={text} onChangeText={setText} multiline />
          </View>
          <View style={{ paddingBottom: 2 }}>
            <Button title="Send" icon="send" onPress={send} loading={busy} disabled={!text.trim()} />
          </View>
        </View>
      }
    >
      {msgs.length ? (
        msgs.map((m) => {
          const mine = m.senderUserId === me?.user.id;
          return (
            <View key={m.id} style={{ alignItems: mine ? 'flex-end' : 'flex-start' }}>
              <View
                style={{
                  maxWidth: '85%',
                  backgroundColor: mine ? t.c.primary : t.c.surface,
                  borderRadius: 14,
                  paddingHorizontal: 12,
                  paddingVertical: 8,
                  borderWidth: mine ? 0 : 1,
                  borderColor: t.c.border,
                  gap: 2,
                }}
              >
                {!mine ? (
                  <Txt v="label" color={t.c.link}>
                    {m.senderName}
                  </Txt>
                ) : null}
                <Txt color={mine ? t.c.onPrimary : t.c.text}>{m.body}</Txt>
                <Txt v="small" color={mine ? t.c.onPrimary : t.c.muted}>
                  {shortTime(m.sentAt)}
                  {m.delivery === 'queued' ? ' · sending to Telegram' : m.delivery === 'failed' ? ' · not delivered to Telegram' : ''}
                </Txt>
              </View>
            </View>
          );
        })
      ) : q.isLoading ? null : (
        <EmptyState icon="chatbubble-ellipses-outline" title="No messages yet" body="Say hello to the team." />
      )}
    </Screen>
  );
}
