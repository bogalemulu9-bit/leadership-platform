import { AI_DATA_AREAS, AI_DATA_LABELS, TRANSLATE_LANGUAGES, type AiDataArea } from '@blp/shared';
import * as Clipboard from 'expo-clipboard';
import React, { useState } from 'react';
import { View } from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../models/api';
import { getLang as getLanguage, translate, tx } from '../../i18n/index';
import { useTheme } from '../../theme/theme';
import { Badge, Banner, Button, Card, Chips, EmptyState, Field, Row, Screen, Section, Select, SwitchRow, Txt, useToast } from '../../components/index';
import { useAi } from './AiPieces';

interface Answer {
  question: string;
  answer: string;
  used: { label: string; count: number; local: boolean }[];
  skipped: AiDataArea[];
  service: string;
  local: boolean;
  masked: number;
}

const SUGGESTIONS = [
  'What are my appointments today?',
  'How many people did I serve last week?',
  'Which of my tasks are late?',
  'Which branches are below plan?',
  'Which letters are waiting for my signature?',
  'Who do I need to follow up with this week?',
];

/** Ask about my work: the AI answers from the app's data, read with my own access. */
export function AskScreen({ navigation }: any) {
  const t = useTheme();
  const ai = useAi();
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [answers, setAnswers] = useState<Answer[]>([]);
  const ask = async (question: string) => {
    if (question.trim().length < 3) return;
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ data: Omit<Answer, 'question'> }>('/ai/ask', {
        body: { question: question.trim(), language: getLanguage() === 'am' ? 'am' : 'en' },
      });
      setAnswers((a) => [{ question: question.trim(), ...r.data }, ...a].slice(0, 10));
      setQ('');
      void ai.refetch();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  if (ai.data && (!ai.data.enabled || !ai.data.features?.ask))
    return (
      <Screen>
        <EmptyState icon="sparkles-outline" title="The AI assistant is off" body="Your admin can connect an AI service and switch on “Ask about my work”." />
      </Screen>
    );
  return (
    <Screen
      footer={
        <View style={{ gap: 8 }}>
          <Field
            label="Ask about your work"
            value={q}
            onChangeText={setQ}
            multiline
            placeholder={translate('For example: how many people did I serve last week?')}
            onSubmitEditing={() => ask(q)}
          />
          <Button title="Ask" icon="sparkles-outline" loading={busy} disabled={q.trim().length < 3} onPress={() => ask(q)} />
        </View>
      }
    >
      <Banner text={error} />
      {!answers.length ? (
        <>
          <Txt v="muted">The answer comes only from what you are allowed to see in the app. Your notes, staff records and mail are never read.</Txt>
          <Chips options={SUGGESTIONS.map((s) => ({ value: s, label: translate(s) }))} value="" onChange={(v) => ask(translate(v))} />
        </>
      ) : null}
      {answers.map((a, i) => (
        <Card key={i} style={{ gap: 8 }}>
          <Txt v="label">{a.question}</Txt>
          <Txt>{a.answer}</Txt>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
            {a.used.map((u) => (
              <Badge key={u.label} text={`${translate(u.label)} (${u.count})`} />
            ))}
            {a.skipped.map((s) => (
              <Badge key={s} text={tx('{0}: off for the AI', translate(AI_DATA_LABELS[s].split(' (')[0]!))} tone="accent" />
            ))}
          </View>
          <Txt v="small" color={t.c.muted}>
            {a.local ? tx('Answered by {0} on your own server', a.service) : tx('Answered by {0}; names were hidden', a.service)}
          </Txt>
        </Card>
      ))}
      <Row icon="options-outline" title="What the AI may read about me" chevron onPress={() => navigation.navigate('MyAiData')} last />
      {ai.data?.remainingToday !== undefined ? (
        <Txt v="small" center>
          {tx('{0} AI requests left today', String(ai.data.remainingToday))}
        </Txt>
      ) : null}
    </Screen>
  );
}

/** Each person chooses which of their data the AI may read (within what the organisation allows). */
export function MyAiDataScreen() {
  const qc = useQueryClient();
  const toast = useToast();
  const st = useQuery({ queryKey: ['ai-status'], queryFn: () => api<{ data: any }>('/ai/status').then((r) => r.data) });
  const off: string[] = st.data?.dataOff ?? [];
  const org: Record<string, string> = st.data?.data ?? {};
  const set = async (area: AiDataArea, on: boolean) => {
    const next = on ? off.filter((x) => x !== area) : [...off, area];
    await api('/ai/my-data', { method: 'PUT', body: { off: next } });
    qc.invalidateQueries({ queryKey: ['ai-status'] });
    toast(on ? 'The AI may read this' : 'The AI will not read this');
  };
  return (
    <Screen>
      <Txt v="muted">Switch off anything you do not want the AI to read when it answers your questions. Your notes, staff records and mail are never read.</Txt>
      <Section>
        {AI_DATA_AREAS.map((a, i) => (
          <SwitchRow
            key={a}
            title={AI_DATA_LABELS[a]}
            subtitle={
              org[a] === 'off'
                ? translate('Switched off by your organisation')
                : org[a] === 'local'
                  ? translate('Only an AI on your organisation’s own server')
                  : translate('Cloud AI allowed, with names hidden')
            }
            value={org[a] !== 'off' && !off.includes(a)}
            onChange={(v) => (org[a] === 'off' ? undefined : void set(a, v))}
            last={i === AI_DATA_AREAS.length - 1}
          />
        ))}
      </Section>
    </Screen>
  );
}

/** Translate text into another language with the organisation's AI service. */
export function TranslateScreen() {
  const toast = useToast();
  const [text, setText] = useState('');
  const [to, setTo] = useState<string | null>(getLanguage() === 'am' ? 'en' : 'am');
  const [out, setOut] = useState<{ text: string; service: string; local: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const go = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ data: { text: string; service: string; local: boolean } }>('/ai/translate', { body: { text: text.trim(), to } });
      setOut(r.data);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Screen footer={<Button title="Translate" icon="language-outline" loading={busy} disabled={!text.trim() || !to} onPress={go} />}>
      <Banner text={error} />
      <Field label="Text" value={text} onChangeText={setText} multiline placeholder={translate('Write or paste the text')} />
      <Select label="Into" value={to} options={TRANSLATE_LANGUAGES.map((l) => ({ value: l.code, label: l.label }))} onChange={setTo} />
      {out ? (
        <Card style={{ gap: 8 }}>
          <Txt>{out.text}</Txt>
          <Txt v="small">{out.local ? tx('Translated by {0} on your own server', out.service) : tx('Translated by {0}; names were hidden', out.service)}</Txt>
          <Button
            title="Copy"
            icon="copy-outline"
            variant="secondary"
            small
            onPress={async () => {
              await Clipboard.setStringAsync(out.text);
              toast('Copied');
            }}
          />
        </Card>
      ) : null}
      <Txt v="small" center>
        Check important translations with someone who knows the language. Quality differs between languages and AI services.
      </Txt>
    </Screen>
  );
}
