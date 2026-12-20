import React, { useLayoutEffect, useState } from 'react';
import { RefreshControl, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { LETTER_STATUS_LABELS } from '@blp/shared';
import { api } from '../../models/api';
import type { LetterListItem, SignerProfile } from '../../models/types';
import { useAuth } from '../../controllers/AuthContext';
import { friendlyDate } from '../../utils/dates';
import { useTheme } from '../../theme/theme';
import { Badge, Banner, Button, Card, Chips, EmptyState, IconButton, Screen, Txt } from '../../components/index';

type Box = 'waiting' | 'drafts' | 'signed';

export const letterTone = (s: LetterListItem['status']) =>
  s === 'signed' ? 'good' : s === 'withdrawn' ? 'bad' : s === 'submitted' ? 'accent' : s === 'changes_requested' ? 'bad' : 'neutral';

export function LettersScreen({ navigation }: any) {
  const t = useTheme();
  const { me } = useAuth();
  const canSign = !!me?.permissions.includes('letters.sign');
  const [box, setBox] = useState<Box>('waiting');
  const q = useQuery({ queryKey: ['letters', box], queryFn: () => api<{ items: LetterListItem[] }>(`/letters?box=${box}`).then((r) => r.items) });
  const waiting = useQuery({ queryKey: ['letters', 'waiting'], queryFn: () => api<{ items: LetterListItem[] }>('/letters?box=waiting').then((r) => r.items) });
  const profile = useQuery({
    queryKey: ['letterProfile'],
    enabled: canSign,
    queryFn: () => api<{ data: SignerProfile }>('/letters/profile').then((r) => r.data),
  });

  useLayoutEffect(() => {
    if (canSign)
      navigation.setOptions({
        headerRight: () => (
          <IconButton name="settings-outline" label="Letter settings" color={t.c.onPrimary} onPress={() => navigation.navigate('LetterSettings')} />
        ),
      });
  }, [navigation, canSign, t]);

  const empty: Record<Box, { title: string; body: string }> = {
    waiting: {
      title: 'Nothing waiting for you',
      body: canSign ? 'Letters your assistant sends for signature appear here.' : 'Letters returned with changes appear here.',
    },
    drafts: { title: 'No drafts', body: 'Write a letter, or start from a ready template.' },
    signed: { title: 'No signed letters yet', body: 'Signed letters get a memo number, your signature and stamp, and a PDF you can share.' },
  };
  const n = waiting.data?.length ?? 0;

  return (
    <Screen
      refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} />}
      footer={<Button title="Write a letter" icon="create-outline" onPress={() => navigation.navigate('LetterForm', {})} />}
    >
      {canSign && profile.data && !profile.data.hasSignature ? (
        <Card style={{ gap: 10 }}>
          <Banner tone="info" text="Add your signature and stamp once. Then you can sign letters from anywhere." />
          <Button title="Set up signature and stamp" variant="secondary" icon="brush-outline" onPress={() => navigation.navigate('LetterSettings')} />
        </Card>
      ) : null}
      <Chips
        value={box}
        onChange={setBox}
        options={[
          { value: 'waiting', label: n ? `Waiting (${n})` : 'Waiting' },
          { value: 'drafts', label: 'Drafts' },
          { value: 'signed', label: 'Signed' },
        ]}
      />
      {q.data?.length ? (
        q.data.map((l) => {
          const mineToSign = l.signerId === me?.user.id && l.status === 'submitted';
          return (
            <Card
              key={l.id}
              onPress={() => navigation.navigate('LetterDetail', { id: l.id })}
              style={{
                gap: 6,
                borderLeftWidth: 4,
                borderLeftColor: mineToSign || l.status === 'changes_requested' ? t.c.accent : l.status === 'signed' ? t.c.success : t.c.border,
              }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Txt v="small" style={{ flex: 1 }}>
                  {l.memoNumber ?? (l.language === 'am' ? 'Amharic' : 'English')} · {friendlyDate((l.signedAt ?? l.updatedAt).slice(0, 10))}
                </Txt>
                <Badge text={mineToSign ? 'To sign' : LETTER_STATUS_LABELS[l.status]} tone={letterTone(l.status) as any} />
              </View>
              <Txt v="h3" numberOfLines={2}>
                {l.subject}
              </Txt>
              <Txt v="muted" numberOfLines={1}>
                To {l.recipientName}
              </Txt>
              {l.drafterId !== l.signerId ? (
                <Txt v="small">{l.signerId === me?.user.id ? `Written by ${l.drafterName}` : `For ${l.signerNameNow} to sign`}</Txt>
              ) : null}
            </Card>
          );
        })
      ) : q.isLoading ? null : (
        <EmptyState icon="mail-open-outline" title={empty[box].title} body={empty[box].body} />
      )}
    </Screen>
  );
}
