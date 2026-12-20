import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../models/api';
import { Banner, Button, Card, Field, Segmented, Select, SwitchRow, Section, Sheet, Txt, useToast } from '../../components/index';

// The AI assistant in the app: write a letter, write an email, summarise an email, a morning briefing.
// Names are hidden before anything is sent, and put back in the answer.

type Status = {
  enabled: boolean;
  provider?: string;
  features?: { letters: boolean; email: boolean; briefing: boolean; ask?: boolean; translate?: boolean };
  remainingToday?: number;
  data?: Record<string, string>;
  dataOff?: string[];
};
export function useAi() {
  return useQuery({ queryKey: ['ai-status'], queryFn: () => api<{ data: Status }>('/ai/status').then((r) => r.data), staleTime: 60000 });
}
const PRIVACY = 'Names, emails and phone numbers are hidden before sending, then put back.';

/** "Write with AI" for letters: fills the subject and the letter. Shown only when the Bank Admin switched it on. */
export function AiLetterButton({
  language,
  recipient,
  current,
  onDone,
}: {
  language: 'en' | 'am';
  recipient?: string;
  current?: string;
  onDone: (subject: string, body: string) => void;
}) {
  const ai = useAi();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [improve, setImprove] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!ai.data?.features?.letters) return null;
  const go = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ data: { subject: string; body: string } }>('/ai/letter', {
        body: { instruction: text, language, recipient: recipient || undefined, current: improve && current ? current : undefined },
      });
      onDone(r.data.subject, r.data.body);
      qc.invalidateQueries({ queryKey: ['ai-status'] });
      setOpen(false);
      setText('');
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <Button title="Write with AI" icon="sparkles-outline" variant="secondary" onPress={() => setOpen(true)} />
      <Sheet visible={open} onClose={() => setOpen(false)} title="Write the letter with AI">
        <Banner text={error} />
        <Field
          label="What should the letter say?"
          value={text}
          onChangeText={setText}
          multiline
          placeholder="For example: thank Hawassa branch for reaching 120% of the deposit plan in November"
        />
        {current && current.trim().length > 20 ? <SwitchRow title="Improve my draft instead" value={improve} onChange={setImprove} last /> : null}
        <Txt v="small">
          {language === 'am' ? 'Written in Amharic. ' : 'Written in English. '}
          {PRIVACY} Always read it before you submit.
        </Txt>
        <Button title="Write it" onPress={go} loading={busy} disabled={text.trim().length < 5} />
      </Sheet>
    </>
  );
}

/** "Write with AI" for emails. The answer goes above what is already written. */
export function AiEmailButton({ replyTo, onDone }: { replyTo?: string; onDone: (text: string) => void }) {
  const ai = useAi();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [tone, setTone] = useState<'formal' | 'friendly' | 'short'>('formal');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!ai.data?.features?.email) return null;
  const go = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ data: { body: string } }>('/ai/email', { body: { instruction: text, tone, replyTo } });
      onDone(r.data.body);
      qc.invalidateQueries({ queryKey: ['ai-status'] });
      setOpen(false);
      setText('');
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <Button title="Write with AI" icon="sparkles-outline" variant="ghost" onPress={() => setOpen(true)} />
      <Sheet visible={open} onClose={() => setOpen(false)} title="Write the email with AI">
        <Banner text={error} />
        <Field
          label="What should it say?"
          value={text}
          onChangeText={setText}
          multiline
          placeholder={replyTo ? 'For example: agree, and ask for the figures by Friday' : 'For example: ask the area managers for the weekly NPL report'}
        />
        <Segmented
          label="Tone"
          value={tone}
          onChange={setTone}
          options={[
            { value: 'formal', label: 'Formal' },
            { value: 'friendly', label: 'Friendly' },
            { value: 'short', label: 'Short' },
          ]}
        />
        <Txt v="small">{PRIVACY}</Txt>
        <Button title="Write it" onPress={go} loading={busy} disabled={text.trim().length < 3} />
      </Sheet>
    </>
  );
}

/** A short summary of a received email with what to do. */
export function AiSummary({ messageId }: { messageId: string }) {
  const ai = useAi();
  const [summary, setSummary] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  if (!ai.data?.features?.email) return null;
  if (summary) {
    return (
      <Card style={{ gap: 6 }}>
        <Txt v="label">Summary by AI</Txt>
        <Txt selectable>{summary}</Txt>
      </Card>
    );
  }
  return (
    <Button
      title="Summarise with AI"
      icon="sparkles-outline"
      variant="secondary"
      loading={busy}
      onPress={async () => {
        setBusy(true);
        try {
          setSummary((await api<{ data: { summary: string } }>('/ai/summarize-email', { body: { messageId } })).data.summary);
        } catch (e: any) {
          toast(e.message);
        } finally {
          setBusy(false);
        }
      }}
    />
  );
}

/** On Today: a briefing written from the person's own tasks, directives, letters and branch figures. */
export function AiBriefing() {
  const ai = useAi();
  const [text, setText] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  if (!ai.data?.features?.briefing) return null;
  return (
    <Card style={{ gap: 8 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <Txt v="h3">Briefing</Txt>
        <Txt v="small">by AI</Txt>
      </View>
      {text ? <Txt selectable>{text}</Txt> : <Txt v="muted">What needs you today, from your tasks, directives, letters and branches.</Txt>}
      <Button
        title={text ? 'Write again' : 'Brief me'}
        icon="sparkles-outline"
        variant={text ? 'ghost' : 'secondary'}
        loading={busy}
        onPress={async () => {
          setBusy(true);
          try {
            setText((await api<{ data: { briefing: string } }>('/ai/briefing', { body: {} })).data.briefing);
          } catch (e: any) {
            toast(e.message);
          } finally {
            setBusy(false);
          }
        }}
      />
    </Card>
  );
}
