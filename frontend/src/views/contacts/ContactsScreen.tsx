import { translate, tx } from '../../i18n/index';
import React, { useState } from 'react';
import { Linking, Platform, RefreshControl, View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as Clipboard from 'expo-clipboard';
import { api } from '../../models/api';
import type { Contact, MyContact } from '../../models/types';
import { useAuth } from '../../controllers/AuthContext';
import { dateText, todayISO } from '../../utils/dates';
import { PeoplePicker } from '../../components/PeoplePicker';
import { Avatar, Badge, Button, EmptyState, Field, Row, Screen, Section, Segmented, Sheet, Txt, useToast } from '../../components/index';

export function ContactsScreen({ navigation }: any) {
  const qc = useQueryClient();
  const toast = useToast();
  const { me } = useAuth();
  const office = !!me?.permissions.includes('contacts.use');
  const personal = !!me?.permissions.includes('notes.use');
  const [book, setBook] = useState<'mine' | 'office'>(personal ? 'mine' : 'office');
  const mine = book === 'mine';
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<(Contact & Partial<MyContact>) | null>(null);
  const [sendTo, setSendTo] = useState<Record<string, boolean> | null>(null);
  const base = mine ? '/contacts/mine' : '/contacts';
  const list = useQuery({
    queryKey: ['contacts', book, q.trim()],
    queryFn: () => api<{ items: (Contact & Partial<MyContact>)[] }>(`${base}${q.trim() ? `?q=${encodeURIComponent(q.trim())}` : ''}`).then((r) => r.items),
  });
  const send = useMutation({
    mutationFn: () => api(`/contacts/mine/${open!.id}/send`, { body: { userIds: Object.keys(sendTo ?? {}) } }),
    onSuccess: () => {
      setSendTo(null);
      setOpen(null);
      toast('Sent. A copy is in their contacts.');
    },
  });
  const followDone = useMutation({
    mutationFn: (id: string) => api(`/contacts/mine/${id}`, { method: 'PATCH', body: { followUpOn: null, followUpNote: null } }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['contacts'] });
      qc.invalidateQueries({ queryKey: ['today'] });
      setOpen(null);
      toast('Follow-up done');
    },
  });
  const today = todayISO();
  const remove = useMutation({
    mutationFn: (id: string) => api(`${base}/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['contacts'] });
      setOpen(null);
      toast('Deleted');
    },
  });
  const go = async (url: string, fallback: string) => {
    try {
      await Linking.openURL(url);
    } catch {
      await Clipboard.setStringAsync(fallback);
      toast('Copied');
    }
  };
  return (
    <Screen
      refreshControl={<RefreshControl refreshing={list.isRefetching} onRefresh={() => void list.refetch()} />}
      footer={<Button title="Add contact" icon="person-add-outline" onPress={() => navigation.navigate('ContactForm', { mine })} />}
    >
      {office && personal ? (
        <Segmented
          options={[
            { value: 'mine', label: translate('My contacts') },
            { value: 'office', label: translate('Office directory') },
          ]}
          value={book}
          onChange={setBook}
        />
      ) : null}
      <Field label="Search" value={q} onChangeText={setQ} placeholder={mine ? 'Name, organisation, phone or tag' : 'Name, title or department'} />
      {list.data?.length ? (
        <Section>
          {list.data.map((c, i) => (
            <Row
              key={c.id}
              title={c.name}
              subtitle={[c.title, c.organisation ?? c.department].filter(Boolean).join(' · ') || c.phone}
              right={
                c.followUpOn ? (
                  <Badge
                    text={c.followUpOn <= today ? translate('Follow up') : dateText(c.followUpOn, { month: 'short' })}
                    tone={c.followUpOn <= today ? 'accent' : 'neutral'}
                  />
                ) : undefined
              }
              chevron
              last={i === list.data!.length - 1}
              onPress={() => setOpen(c)}
            />
          ))}
        </Section>
      ) : list.isLoading ? null : (
        <EmptyState
          icon="call-outline"
          title={q ? 'No one matches' : 'No contacts yet'}
          body={
            mine
              ? 'People you deal with: customers, partners, officials. Only you see them. Add a follow-up date to be reminded on Today.'
              : 'Add Head Office people and departments. Everyone in your bank who uses contacts sees them.'
          }
        />
      )}
      <Sheet visible={!!open} onClose={() => setOpen(null)} title={open?.name ?? ''}>
        {open ? (
          <View style={{ padding: 16, gap: 10 }}>
            <View style={{ alignItems: 'center', gap: 6 }}>
              <Avatar name={open.name} size={56} />
              {open.title || open.department || open.organisation ? (
                <Txt v="muted">{[open.title, open.organisation, open.department].filter(Boolean).join(' · ')}</Txt>
              ) : null}
              {open.note ? <Txt center>{open.note}</Txt> : null}
              {open.tags?.length ? <Txt v="small">{open.tags.map((x) => `#${x}`).join(' ')}</Txt> : null}
            </View>
            {mine && open.followUpOn ? (
              <View style={{ gap: 6 }}>
                <Txt v="label">{tx('Follow up by {0}', dateText(open.followUpOn, { month: 'short' }))}</Txt>
                {open.followUpNote ? <Txt>{open.followUpNote}</Txt> : null}
                <Button
                  title="Follow-up done"
                  icon="checkmark"
                  variant="secondary"
                  small
                  loading={followDone.isPending}
                  onPress={() => followDone.mutate(open.id)}
                />
              </View>
            ) : null}
            <Button title={tx('Call {0}', open.phone)} icon="call" onPress={() => go(`tel:${open.phone.replace(/\s/g, '')}`, open.phone)} />
            <Button title="Send SMS" icon="chatbubble-outline" variant="secondary" onPress={() => go(`sms:${open.phone.replace(/\s/g, '')}`, open.phone)} />
            {open.email ? <Button title={open.email} icon="mail-outline" variant="secondary" onPress={() => go(`mailto:${open.email}`, open.email!)} /> : null}
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <View style={{ flex: 1 }}>
                <Button
                  title="Edit"
                  variant="ghost"
                  small
                  onPress={() => {
                    const c = open;
                    setOpen(null);
                    navigation.navigate('ContactForm', { contact: c, mine });
                  }}
                />
              </View>
              <View style={{ flex: 1 }}>
                <Button title="Delete" variant="ghost" small onPress={() => remove.mutate(open.id)} />
              </View>
            </View>
            {mine ? <Button title="Send to a colleague" icon="share-outline" variant="ghost" small onPress={() => setSendTo({})} /> : null}
            {Platform.OS === 'web' ? (
              <Txt v="small" center>
                On a computer, the number is copied if calling is not possible.
              </Txt>
            ) : null}
          </View>
        ) : null}
      </Sheet>
      <Sheet visible={!!sendTo && !!open} onClose={() => setSendTo(null)} title={tx('Send {0}', open?.name ?? '')}>
        <View style={{ padding: 16, gap: 12 }}>
          <Txt v="small">They get a copy in their own contacts, without your note and follow-up.</Txt>
          <PeoplePicker value={sendTo ?? {}} onChange={setSendTo} />
          <Button title="Send" disabled={!Object.keys(sendTo ?? {}).length} loading={send.isPending} onPress={() => send.mutate()} />
        </View>
      </Sheet>
    </Screen>
  );
}
