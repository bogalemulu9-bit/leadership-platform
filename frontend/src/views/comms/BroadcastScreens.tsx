import React, { useMemo, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, View } from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { smsSegments, VIP_CONSENT_LABELS, VIP_CONSENT_METHODS } from '@blp/shared';
import { api } from '../../models/api';
import type { Assignee } from '../../models/types';
import { useAuth } from '../../controllers/AuthContext';
import { friendlyDate, todayISO } from '../../utils/dates';
import { useTheme } from '../../theme/theme';
import { ConfirmPinSheet } from '../../components/ConfirmPin';
import { DateField } from '../../components/DateTime';
import {
  Badge,
  Banner,
  Button,
  Card,
  Chips,
  EmptyState,
  Field,
  Icon,
  Loading,
  MoreDetails,
  Row,
  Screen,
  Section,
  Select,
  Sheet,
  SwitchRow,
  Txt,
  formErrors,
  useFormState,
  useToast,
} from '../../components/index';

interface Options {
  units: { id: string; name: string; level: number }[];
  roles: { key: string; label: string }[];
  telegramGroups: { id: string; name: string }[];
  smsConnected: boolean;
  telegramConnected: boolean;
  canVip: boolean;
  vipCount: number;
}
interface Preview {
  label: string;
  recipients: number;
  names: string[];
  withoutPhone: string[];
  sms: { recipients: number; segments: number; encoding: string; total: number };
  telegramGroups: string[];
}

/** Write once, reach many: app notification, SMS and/or Telegram groups. Shows the count before sending. */
export function BroadcastScreen({ navigation }: any) {
  const t = useTheme();
  const { me } = useAuth();
  const toast = useToast();
  const qc = useQueryClient();
  const o = useQuery({ queryKey: ['broadcastOptions'], queryFn: () => api<{ data: Options }>('/broadcasts/options').then((r) => r.data) });
  const people = useQuery({
    queryKey: ['assignees'],
    queryFn: () =>
      api<{ items: Assignee[] }>('/tasks/assignees')
        .then((r) => r.items)
        .catch(() => [] as Assignee[]),
  });
  const [message, setMessage] = useState('');
  const [to, setTo] = useState<string>('');
  const [unitId, setUnitId] = useState<string | null>(me?.unit?.id ?? null);
  const [picked, setPicked] = useState<string[]>([]);
  const [pickOpen, setPickOpen] = useState(false);
  const [app, setApp] = useState(true);
  const [sms, setSms] = useState(false);
  const [groups, setGroups] = useState<string[]>([]);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [pin, setPin] = useState(false);
  const [busy, setBusy] = useState(false);
  const { err, setErr } = useFormState();

  const isVip = to === 'vip';
  const channels = isVip ? ['sms'] : [...(app ? ['app'] : []), ...(sms ? ['sms'] : []), ...(groups.length ? ['telegram'] : [])];
  const target = useMemo(() => {
    if (to === 'vip') return { type: 'vip' };
    if (to === 'unit') return { type: 'unit', unitId };
    if (to === 'users') return { type: 'users', userIds: picked };
    if (to.startsWith('role:')) return { type: 'role', roleKey: to.slice(5), ...(unitId ? { unitId } : {}) };
    return null;
  }, [to, unitId, picked]);
  const seg = smsSegments(`${message}\n- ${me?.user.fullName ?? ''}`);

  if (!o.data) return <Loading />;
  const d = o.data;
  const toOptions = [
    ...d.roles.filter((r) => r.key !== 'assistant').map((r) => ({ value: `role:${r.key}`, label: `All ${r.label}s` })),
    { value: 'unit', label: 'Everyone in a unit' },
    { value: 'users', label: 'Choose people' },
    ...(d.canVip ? [{ value: 'vip', label: `VIP list (${d.vipCount} with consent)`, sub: 'SMS only' }] : []),
  ];

  const check = async () => {
    const fields: Record<string, string> = {};
    if (message.trim().length < 2) fields.message = 'Write the message';
    if (!target) fields.to = 'Choose who receives it';
    if (to === 'users' && !picked.length) fields.to = 'Choose at least one person';
    if (!channels.length) fields.channels = 'Choose at least one way to send';
    if (Object.keys(fields).length) return setErr({ banner: '', fields });
    setBusy(true);
    try {
      const r = await api<{ data: Preview }>('/broadcasts/preview', { body: { message: message.trim(), target, channels, telegramChannelIds: groups } });
      setPreview(r.data);
    } catch (e) {
      setErr(formErrors(e));
    } finally {
      setBusy(false);
    }
  };
  const send = async (stepUpToken?: string) => {
    const r = await api<{ data: { recipients: number } }>('/broadcasts', {
      body: { message: message.trim(), target, channels, telegramChannelIds: groups, stepUpToken },
    });
    setPreview(null);
    setPin(false);
    qc.invalidateQueries({ queryKey: ['broadcasts'] });
    toast(`Sent to ${r.data.recipients} ${r.data.recipients === 1 ? 'person' : 'people'}`);
    navigation.goBack();
  };

  return (
    <Screen footer={<Button title="Check before sending" icon="eye-outline" onPress={check} loading={busy} />}>
      <Banner text={err?.banner} />
      <Field label="Message" value={message} onChangeText={setMessage} multiline error={err?.fields.message} />
      {(sms || isVip) && message ? (
        <Txt v="small">
          SMS: {seg.length} characters · {seg.segments} part{seg.segments === 1 ? '' : 's'} per person
          {seg.encoding === 'Unicode' ? ' (Amharic uses more parts)' : ''}. Your name is added at the end.
        </Txt>
      ) : null}
      <Select label="Send to" value={to} onChange={setTo} options={toOptions} error={err?.fields.to} />
      {to.startsWith('role:') || to === 'unit' ? (
        <Select
          label="In"
          value={unitId ?? ''}
          onChange={setUnitId}
          options={d.units.map((u) => ({ value: u.id, label: u.name, indent: u.level - (d.units[0]?.level ?? 1) }))}
        />
      ) : null}
      {to === 'users' ? (
        <Button
          title={picked.length ? `${picked.length} chosen` : 'Choose people'}
          variant="secondary"
          icon="people-outline"
          onPress={() => setPickOpen(true)}
        />
      ) : null}

      {isVip ? (
        <Banner tone="info" text="VIPs receive SMS only, and only those who agreed (consent recorded). You will confirm with your PIN." />
      ) : (
        <Section title="Send by">
          <SwitchRow title="App notification" value={app} onChange={setApp} />
          <SwitchRow
            title="SMS"
            subtitle={d.smsConnected ? 'To people with a phone number in their profile' : 'Not connected yet: ask your Bank Admin'}
            value={sms && d.smsConnected}
            onChange={(v) => d.smsConnected && setSms(v)}
            last={!d.telegramGroups.length}
          />
          {d.telegramGroups.length ? (
            <View style={{ padding: 12, gap: 8 }}>
              <Txt v="label">Telegram groups</Txt>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                {d.telegramGroups.map((g) => {
                  const on = groups.includes(g.id);
                  return (
                    <Pressable
                      key={g.id}
                      onPress={() => setGroups((x) => (on ? x.filter((y) => y !== g.id) : [...x, g.id]))}
                      accessibilityRole="checkbox"
                      accessibilityState={{ checked: on }}
                      style={{
                        minHeight: 36,
                        paddingHorizontal: 12,
                        borderRadius: 18,
                        justifyContent: 'center',
                        backgroundColor: on ? '#229ED9' : t.c.surface,
                        borderWidth: 1,
                        borderColor: on ? '#229ED9' : t.c.border,
                      }}
                    >
                      <Txt v="label" color={on ? '#FFFFFF' : t.c.text}>
                        {g.name}
                      </Txt>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          ) : null}
        </Section>
      )}
      {err?.fields.channels ? <Txt color={t.c.danger}>{err.fields.channels}</Txt> : null}

      <Sheet visible={pickOpen} onClose={() => setPickOpen(false)} title="Choose people">
        <View style={{ maxHeight: 480 }}>
          <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 28, gap: 4 }}>
            {(people.data ?? [])
              .filter((p) => p.id !== me?.user.id)
              .map((p) => {
                const on = picked.includes(p.id);
                return (
                  <Pressable
                    key={p.id}
                    onPress={() => setPicked((x) => (on ? x.filter((y) => y !== p.id) : [...x, p.id]))}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: on }}
                    style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48 }}
                  >
                    <Icon name={on ? 'checkbox' : 'square-outline'} color={on ? t.c.link : t.c.muted} />
                    <View style={{ flex: 1 }}>
                      <Txt>{p.fullName}</Txt>
                      <Txt v="small">
                        {p.roleLabel}
                        {p.unitName ? ` · ${p.unitName}` : ''}
                      </Txt>
                    </View>
                  </Pressable>
                );
              })}
            <Button title="Done" onPress={() => setPickOpen(false)} />
          </ScrollView>
        </View>
      </Sheet>

      <Sheet visible={!!preview && !pin} onClose={() => setPreview(null)} title="Ready to send?">
        {preview ? (
          <View style={{ padding: 16, paddingBottom: 28, gap: 12 }}>
            <Card style={{ gap: 6 }}>
              <Txt v="h3">{preview.label}</Txt>
              <Txt>
                {preview.recipients} {preview.recipients === 1 ? 'person' : 'people'}
                {preview.telegramGroups.length ? ` + ${preview.telegramGroups.length} Telegram group${preview.telegramGroups.length === 1 ? '' : 's'}` : ''}
              </Txt>
              {preview.names.length ? (
                <Txt v="small">
                  {preview.names.join(', ')}
                  {preview.recipients > preview.names.length ? ', …' : ''}
                </Txt>
              ) : null}
            </Card>
            {channels.includes('sms') ? (
              <Card style={{ gap: 4 }}>
                <Txt v="label">
                  {preview.sms.total} SMS ({preview.sms.recipients} × {preview.sms.segments} part{preview.sms.segments === 1 ? '' : 's'})
                </Txt>
                {preview.withoutPhone.length ? (
                  <Txt v="small" color={t.c.danger}>
                    No phone number, will get the app notification only: {preview.withoutPhone.join(', ')}
                  </Txt>
                ) : null}
              </Card>
            ) : null}
            <Button
              title={channels.includes('sms') ? 'Send (confirm with PIN)' : 'Send now'}
              icon="send"
              onPress={() => (channels.includes('sms') ? setPin(true) : send().catch((e) => toast(e.message)))}
            />
          </View>
        ) : null}
      </Sheet>
      <ConfirmPinSheet
        visible={pin}
        title="Send broadcast"
        note="SMS costs money and goes out at once."
        onClose={() => setPin(false)}
        onSetPin={() => navigation.navigate('SetPin')}
        onConfirmed={(tok) => send(tok)}
      />
    </Screen>
  );
}

interface BroadcastItem {
  id: string;
  message: string;
  channels: string[];
  targetLabel: string;
  recipientCount: number;
  smsCount: number;
  createdAt: string;
  stats: Record<string, number> | null;
}
const statLine = (s: Record<string, number> | null) => {
  if (!s) return '';
  const sum = (st: string) =>
    Object.entries(s)
      .filter(([k]) => k.endsWith(`.${st}`))
      .reduce((a, [, n]) => a + n, 0);
  return [
    sum('sent') && `${sum('sent')} sent`,
    sum('queued') && `${sum('queued')} sending`,
    sum('failed') && `${sum('failed')} failed`,
    sum('skipped') && `${sum('skipped')} skipped`,
  ]
    .filter(Boolean)
    .join(' · ');
};

export function BroadcastsScreen({ navigation }: any) {
  const q = useQuery({ queryKey: ['broadcasts'], queryFn: () => api<{ items: BroadcastItem[] }>('/broadcasts').then((r) => r.items) });
  return (
    <Screen
      refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} />}
      footer={<Button title="New broadcast" icon="megaphone-outline" onPress={() => navigation.navigate('Broadcast')} />}
    >
      {q.data?.length ? (
        q.data.map((b) => (
          <Card key={b.id} onPress={() => navigation.navigate('BroadcastDetail', { id: b.id })} style={{ gap: 6 }}>
            <Txt v="small">
              {friendlyDate(b.createdAt.slice(0, 10))} · {b.targetLabel}
            </Txt>
            <Txt numberOfLines={3}>{b.message}</Txt>
            <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
              {b.channels.map((c) => (
                <Badge key={c} text={c === 'app' ? 'App' : c === 'sms' ? `SMS ×${b.smsCount}` : 'Telegram'} />
              ))}
            </View>
            <Txt v="small">{statLine(b.stats)}</Txt>
          </Card>
        ))
      ) : q.isLoading ? null : (
        <EmptyState
          icon="megaphone-outline"
          title="No broadcasts yet"
          body="Send one message to all branch managers, an area, chosen people or the VIP list."
        />
      )}
    </Screen>
  );
}

export function BroadcastDetail({ route }: any) {
  const t = useTheme();
  const q = useQuery({
    queryKey: ['broadcast', route.params.id],
    refetchInterval: 5000,
    queryFn: () =>
      api<{
        data: BroadcastItem & { deliveries: { id: string; channel: string; name: string; address: string | null; status: string; error: string | null }[] };
      }>(`/broadcasts/${route.params.id}`).then((r) => r.data),
  });
  if (!q.data) return <Loading />;
  const b = q.data;
  return (
    <Screen>
      <Card style={{ gap: 6 }}>
        <Txt v="small">{b.targetLabel}</Txt>
        <Txt>{b.message}</Txt>
        <Txt v="small">{statLine(b.stats)}</Txt>
      </Card>
      <Section title="Delivery">
        {b.deliveries.map((d, i) => (
          <Row
            key={d.id}
            icon={d.channel === 'sms' ? 'chatbox-outline' : d.channel === 'telegram' ? 'paper-plane-outline' : 'notifications-outline'}
            iconColor={d.status === 'failed' ? t.c.danger : d.status === 'sent' ? t.c.success : undefined}
            title={d.name}
            subtitle={`${d.channel.toUpperCase()} · ${d.status}${d.address && d.channel === 'sms' ? ` · ${d.address}` : ''}${d.error ? ` · ${d.error}` : ''}`}
            last={i === b.deliveries.length - 1}
          />
        ))}
      </Section>
    </Screen>
  );
}

interface Vip {
  id: string;
  name: string;
  phone: string;
  title: string | null;
  department: string | null;
  note: string | null;
  consentAt: string | null;
  consentMethod: (typeof VIP_CONSENT_METHODS)[number] | null;
  optedOutAt: string | null;
  canReceive: boolean;
}

export function VipsScreen({ navigation }: any) {
  const q = useQuery({ queryKey: ['vips'], queryFn: () => api<{ items: Vip[] }>('/vips').then((r) => r.items) });
  return (
    <Screen
      refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} />}
      footer={<Button title="Add VIP" icon="add" onPress={() => navigation.navigate('VipForm', {})} />}
    >
      <Banner tone="info" text="Only VIPs who agreed (consent date and how) can receive SMS. Anyone can opt out at any time." />
      {q.data?.length ? (
        q.data.map((v) => (
          <Card key={v.id} onPress={() => navigation.navigate('VipForm', { vip: v })} style={{ gap: 4 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Txt v="h3" style={{ flex: 1 }}>
                {v.name}
              </Txt>
              <Badge text={v.optedOutAt ? 'Opted out' : v.consentAt ? 'Consent given' : 'No consent'} tone={v.canReceive ? 'good' : 'bad'} />
            </View>
            <Txt v="muted">{[v.title, v.phone].filter(Boolean).join(' · ')}</Txt>
          </Card>
        ))
      ) : q.isLoading ? null : (
        <EmptyState icon="star-outline" title="No VIPs yet" body="Add the CEO office and VPs who agreed to get short SMS updates." />
      )}
    </Screen>
  );
}

export function VipForm({ navigation, route }: any) {
  const v: Vip | undefined = route.params?.vip;
  const qc = useQueryClient();
  const toast = useToast();
  const [name, setName] = useState(v?.name ?? '');
  const [phone, setPhone] = useState(v?.phone ?? '');
  const [title, setTitle] = useState(v?.title ?? '');
  const [consent, setConsent] = useState(!!v?.consentAt);
  const [date, setDate] = useState<string | null>(v?.consentAt?.slice(0, 10) ?? todayISO());
  const [method, setMethod] = useState<string>(v?.consentMethod ?? 'written');
  const [note, setNote] = useState(v?.note ?? '');
  const [busy, setBusy] = useState(false);
  const { err, setErr, bind } = useFormState();
  const done = (msg: string) => {
    qc.invalidateQueries({ queryKey: ['vips'] });
    qc.invalidateQueries({ queryKey: ['broadcastOptions'] });
    toast(msg);
    navigation.goBack();
  };
  const save = async () => {
    setBusy(true);
    try {
      const body = {
        name: name.trim(),
        phone,
        title: title.trim() || null,
        note: note.trim() || null,
        consentDate: consent ? date : null,
        consentMethod: consent ? method : null,
      };
      if (v) await api(`/vips/${v.id}`, { method: 'PATCH', body });
      else await api('/vips', { body });
      done('Saved');
    } catch (e) {
      setErr(formErrors(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Screen footer={<Button title="Save" onPress={save} loading={busy} />}>
      <Banner text={err?.banner} />
      <Field label="Name" value={name} onChangeText={bind('name', setName)} autoCapitalize="words" error={err?.fields.name} />
      <Field
        label="Phone"
        value={phone}
        onChangeText={bind('phone', setPhone)}
        keyboardType="phone-pad"
        error={err?.fields.phone}
        placeholder="0911 23 45 67"
      />
      <SwitchRow title="They agreed to receive SMS" subtitle="Record when and how" value={consent} onChange={setConsent} last />
      {consent ? (
        <>
          <DateField label="Agreed on" value={date} onChange={setDate} />
          <Chips value={method} onChange={setMethod} options={VIP_CONSENT_METHODS.map((m) => ({ value: m, label: VIP_CONSENT_LABELS[m] }))} />
          {err?.fields.consentMethod ? <Txt>{err.fields.consentMethod}</Txt> : null}
        </>
      ) : null}
      <MoreDetails>
        <Field label="Title" value={title} onChangeText={setTitle} optional />
        <Field label="Note" value={note} onChangeText={setNote} optional multiline />
      </MoreDetails>
      {v ? (
        <Button
          title={v.optedOutAt ? 'They want SMS again' : 'They asked to stop (opt out)'}
          variant="ghost"
          onPress={async () => {
            await api(`/vips/${v.id}`, { method: 'PATCH', body: { optedOut: !v.optedOutAt } }).catch((e) => toast(e.message));
            done(v.optedOutAt ? 'Opt-out removed' : 'Opted out: no more SMS');
          }}
        />
      ) : null}
    </Screen>
  );
}
