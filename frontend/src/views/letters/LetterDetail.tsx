import { tx } from '../../i18n/index';
import React, { useState } from 'react';
import { View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { englishDateText, ethiopianDateText, LETTER_STATUS_LABELS } from '@blp/shared';
import { api } from '../../models/api';
import type { Letter } from '../../models/types';
import { useAuth } from '../../controllers/AuthContext';
import { dateTimeText, friendlyDate } from '../../utils/dates';
import { openFetchedUrl } from '../../services/open';
import { useTheme } from '../../theme/theme';
import { ConfirmPinSheet } from '../../components/ConfirmPin';
import { Badge, Banner, Button, Card, Field, Loading, Row, Screen, Section, Sheet, Txt, useToast } from '../../components/index';
import { letterTone } from './LettersScreen';
import { ShareSheet } from './ShareSheet';

const EVENT_TEXT: Record<string, string> = {
  submitted: 'sent it for signature',
  changes_requested: 'asked for changes',
  edited: 'edited the letter',
  signed: 'signed it',
  withdrawn: 'withdrew it',
  shared: 'made a share link',
  comment: '',
};

const when = (iso: string) => dateTimeText(iso);

export function LetterDetail({ navigation, route }: any) {
  const t = useTheme();
  const id: string = route.params.id;
  const { me } = useAuth();
  const qc = useQueryClient();
  const toast = useToast();
  const [sheet, setSheet] = useState<null | 'sign' | 'changes' | 'withdraw' | 'withdrawPin' | 'share' | 'delete'>(null);
  const [text, setText] = useState('');
  const [comment, setComment] = useState('');
  const [opening, setOpening] = useState(false);
  const q = useQuery({ queryKey: ['letter', id], queryFn: () => api<{ data: Letter }>(`/letters/${id}`).then((r) => r.data) });
  const refresh = () => ['letter', 'letters', 'today', 'notifications'].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
  const act = (path: string, body?: any, method?: string) => api(`/letters/${id}${path}`, { body: body ?? {}, method });
  const done = (msg: string) => () => {
    refresh();
    setSheet(null);
    setText('');
    toast(msg);
  };

  const submit = useMutation({
    mutationFn: () => act('/submit', { note: text.trim() || null }),
    onSuccess: done('Sent for signature'),
    onError: (e: any) => toast(e.message),
  });
  const changes = useMutation({
    mutationFn: () => act('/request-changes', { comment: text.trim() }),
    onSuccess: done('Returned with your comments'),
    onError: (e: any) => toast(e.message),
  });
  const addComment = useMutation({
    mutationFn: () => act('/comments', { body: comment.trim() }),
    onSuccess: () => {
      setComment('');
      refresh();
    },
    onError: (e: any) => toast(e.message),
  });
  const copy = useMutation({
    mutationFn: () => api<{ data: { id: string } }>(`/letters/${id}/copy`, { body: {} }),
    onSuccess: (r) => {
      refresh();
      navigation.replace('LetterDetail', { id: r.data.id });
      toast('Copy made as a new draft');
    },
    onError: (e: any) => toast(e.message),
  });
  const remove = useMutation({
    mutationFn: () => api(`/letters/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      refresh();
      navigation.goBack();
    },
    onError: (e: any) => toast(e.message),
  });
  const unshare = useMutation({
    mutationFn: (shareId: string) => api(`/letters/${id}/shares/${shareId}`, { method: 'DELETE' }),
    onSuccess: done('Link switched off'),
    onError: (e: any) => toast(e.message),
  });

  const viewPdf = async () => {
    setOpening(true);
    try {
      await openFetchedUrl(async () => (await api<{ data: { url: string } }>(`/letters/${id}/pdf-link`, { body: {} })).data.url);
    } catch (e: any) {
      toast(e.message);
    } finally {
      setOpening(false);
    }
  };

  if (q.isLoading || !q.data) return <Loading />;
  const l = q.data;
  const isSigner = l.signerId === me?.user.id;
  const signed = l.status === 'signed' || l.status === 'withdrawn';
  const date = l.letterDate ? (l.language === 'am' ? ethiopianDateText(l.letterDate) : englishDateText(l.letterDate)) : null;
  const lastChange = [...l.events].reverse().find((e) => e.kind === 'changes_requested');
  const activeShares = l.shares.filter((s) => !s.expired);

  return (
    <Screen>
      <Card style={{ gap: 8 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Txt v="small" style={{ flex: 1 }}>
            {l.memoNumber ? `Ref ${l.memoNumber}` : 'No number until signed'}
            {date ? ` · ${date}` : ''}
          </Txt>
          <Badge text={isSigner && l.status === 'submitted' ? 'To sign' : LETTER_STATUS_LABELS[l.status]} tone={letterTone(l.status) as any} />
        </View>
        <Txt v="h2">{l.subject}</Txt>
        <Txt v="muted">
          To {l.recipientName}
          {l.recipientTitle ? `, ${l.recipientTitle}` : ''}
          {l.recipientOrg ? ` · ${l.recipientOrg}` : ''}
        </Txt>
        <Txt v="small">{l.drafterId === l.signerId ? `By ${l.signerNameNow}` : `Written by ${l.drafterName} · signed by ${l.signerNameNow}`}</Txt>
      </Card>

      {l.status === 'changes_requested' && lastChange ? <Banner tone="info" text={tx('{0} asked: {1}', lastChange.authorName, lastChange.body)} /> : null}
      {l.status === 'withdrawn' ? (
        <Banner
          text={
            l.withdrawReason
              ? tx('Withdrawn: {0}. The check page now shows it is no longer valid.', l.withdrawReason)
              : tx('Withdrawn. The check page now shows it is no longer valid.')
          }
        />
      ) : null}

      <Card style={{ gap: 10 }}>
        <Txt v="label">Letter</Txt>
        <Txt>{l.body}</Txt>
        {l.cc ? <Txt v="small">cc: {l.cc.split('\n').join(', ')}</Txt> : null}
      </Card>

      <View style={{ gap: 10 }}>
        {l.can.sign ? (
          l.signerReady ? (
            <Button title="Sign letter" icon="ribbon-outline" onPress={() => setSheet('sign')} />
          ) : (
            <Card style={{ gap: 10 }}>
              <Txt>Add your signature (and stamp) before you sign.</Txt>
              <Button title="Set up signature and stamp" icon="brush-outline" variant="secondary" onPress={() => navigation.navigate('LetterSettings')} />
            </Card>
          )
        ) : null}
        {l.can.submit ? <Button title={tx('Send to {0} for signature', l.signerNameNow)} icon="send-outline" onPress={() => setSheet('sign')} /> : null}
        {l.can.share ? <Button title="Share" icon="share-social-outline" onPress={() => setSheet('share')} /> : null}
        <Button title={signed ? 'View PDF' : 'Preview PDF'} icon="document-outline" variant="secondary" onPress={viewPdf} loading={opening} />
        {l.can.requestChanges ? <Button title="Ask for changes" icon="return-up-back-outline" variant="secondary" onPress={() => setSheet('changes')} /> : null}
        {l.can.edit ? <Button title="Edit" icon="create-outline" variant="secondary" onPress={() => navigation.navigate('LetterForm', { letter: l })} /> : null}
      </View>

      {activeShares.length ? (
        <Section title="Share links">
          {activeShares.map((s, i) => (
            <Row
              key={s.id}
              icon="link-outline"
              title={`Opened ${s.viewCount} ${s.viewCount === 1 ? 'time' : 'times'}`}
              subtitle={`${tx('Made {0}', friendlyDate(s.createdAt.slice(0, 10)))} · ${s.expiresAt ? tx('ends {0}', friendlyDate(s.expiresAt.slice(0, 10))) : tx('no end date')}`}
              right={<Button title="Switch off" small variant="ghost" onPress={() => unshare.mutate(s.id)} />}
              last={i === activeShares.length - 1}
            />
          ))}
        </Section>
      ) : null}

      <Section title="Activity">
        <Row icon="create-outline" title={tx('{0} wrote the draft', l.drafterName)} />
        {l.events.map((e, i) => (
          <Row
            key={e.id}
            icon={
              e.kind === 'comment'
                ? 'chatbubble-outline'
                : e.kind === 'signed'
                  ? 'ribbon-outline'
                  : e.kind === 'changes_requested'
                    ? 'return-up-back-outline'
                    : 'ellipse-outline'
            }
            iconColor={e.kind === 'signed' ? t.c.success : e.kind === 'changes_requested' || e.kind === 'withdrawn' ? t.c.danger : undefined}
            title={
              e.kind === 'comment'
                ? `${e.authorName}: ${e.body}`
                : `${e.authorName} ${EVENT_TEXT[e.kind]}${e.body && e.kind !== 'changes_requested' ? ` (${e.body})` : e.body ? `: ${e.body}` : ''}`
            }
            subtitle={when(e.createdAt)}
            last={i === l.events.length - 1}
          />
        ))}
      </Section>
      {l.drafterId !== l.signerId ? (
        <View style={{ gap: 8 }}>
          <Field
            label="Comment"
            value={comment}
            onChangeText={setComment}
            optional
            multiline
            placeholder={isSigner ? 'Add an idea or a question' : 'Reply to the signer'}
          />
          {comment.trim() ? <Button title="Send comment" small variant="secondary" onPress={() => addComment.mutate()} loading={addComment.isPending} /> : null}
        </View>
      ) : null}

      <View style={{ gap: 4 }}>
        <Button title="Make a copy" variant="ghost" icon="copy-outline" onPress={() => copy.mutate()} loading={copy.isPending} />
        {l.can.withdraw ? <Button title="Withdraw letter" variant="ghost" onPress={() => setSheet('withdraw')} /> : null}
        {l.can.delete ? <Button title="Delete draft" variant="ghost" onPress={() => setSheet('delete')} /> : null}
      </View>

      {/* Writer: send for signature (with an optional note). Signer: sign with PIN. */}
      {l.can.submit ? (
        <Sheet visible={sheet === 'sign'} onClose={() => setSheet(null)} title="Send for signature">
          <View style={{ padding: 16, paddingBottom: 28, gap: 12 }}>
            <Field label="Note to the signer" value={text} onChangeText={setText} optional multiline />
            <Button title={tx('Send to {0}', l.signerNameNow)} icon="send-outline" onPress={() => submit.mutate()} loading={submit.isPending} />
          </View>
        </Sheet>
      ) : (
        <ConfirmPinSheet
          visible={sheet === 'sign'}
          title="Sign letter"
          note="Your signature and stamp will be added, the letter gets the next memo number, and it can no longer be changed."
          onClose={() => setSheet(null)}
          onSetPin={() => navigation.navigate('SetPin')}
          onConfirmed={async (stepUpToken) => {
            const r = await api<{ data: { memoNumber: string } }>(`/letters/${id}/sign`, { body: { stepUpToken } });
            done(`Signed · Ref ${r.data.memoNumber}`)();
          }}
        />
      )}

      <Sheet visible={sheet === 'changes'} onClose={() => setSheet(null)} title="Ask for changes">
        <View style={{ padding: 16, paddingBottom: 28, gap: 12 }}>
          <Field label="What should change?" value={text} onChangeText={setText} multiline />
          <Button title={tx('Return to {0}', l.drafterName)} onPress={() => changes.mutate()} loading={changes.isPending} disabled={text.trim().length < 2} />
        </View>
      </Sheet>

      <Sheet visible={sheet === 'withdraw'} onClose={() => setSheet(null)} title="Withdraw this letter?">
        <View style={{ padding: 16, paddingBottom: 28, gap: 12 }}>
          <Txt v="muted">The letter stays on record, its share links stop working, and the check page shows it is no longer valid.</Txt>
          <Field label="Reason" value={text} onChangeText={setText} optional />
          <Button title="Continue" variant="danger" onPress={() => setSheet('withdrawPin')} />
        </View>
      </Sheet>
      <ConfirmPinSheet
        visible={sheet === 'withdrawPin'}
        title="Withdraw letter"
        onClose={() => setSheet(null)}
        onSetPin={() => navigation.navigate('SetPin')}
        onConfirmed={async (stepUpToken) => {
          await api(`/letters/${id}/withdraw`, { body: { stepUpToken, reason: text.trim() || null } });
          done('Letter withdrawn')();
        }}
      />

      <Sheet visible={sheet === 'delete'} onClose={() => setSheet(null)} title="Delete this draft?">
        <View style={{ padding: 16, paddingBottom: 28, gap: 10 }}>
          <Button title="Delete" variant="danger" loading={remove.isPending} onPress={() => remove.mutate()} />
          <Button title="Cancel" variant="ghost" onPress={() => setSheet(null)} />
        </View>
      </Sheet>

      {l.can.share ? <ShareSheet letterId={id} subject={l.subject} memo={l.memoNumber} visible={sheet === 'share'} onClose={() => setSheet(null)} /> : null}
    </Screen>
  );
}
