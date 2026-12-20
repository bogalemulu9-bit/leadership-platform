import { isQueued, sendOrQueue } from '../../services/offline';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, View } from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { FINDING_SEVERITIES, SEVERITY_LABELS } from '@blp/shared';
import { api } from '../../models/api';
import type { Assignee, Visit } from '../../models/types';
import { useAuth } from '../../controllers/AuthContext';
import { addDaysISO, friendlyDate, todayISO } from '../../utils/dates';
import { useTheme } from '../../theme/theme';
import { Badge, Banner, Button, Card, Field, Loading, Row, Screen, Section, Segmented, Select, Sheet, Txt, useToast } from '../../components/index';
import { DateField } from '../../components/DateTime';
import { pctColor } from './common';

type Ans = { answer: 'ok' | 'issue' | 'na'; note: string };

function Choice({ label, on, color, onPress }: { label: string; on: boolean; color: string; onPress: () => void }) {
  const t = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected: on }}
      style={{
        flex: 1,
        minHeight: 40,
        borderRadius: 10,
        alignItems: 'center',
        justifyContent: 'center',
        borderWidth: 1.5,
        borderColor: on ? color : t.c.border,
        backgroundColor: on ? color : t.c.surface,
      }}
    >
      <Txt v="label" color={on ? '#FFFFFF' : t.c.text}>
        {label}
      </Txt>
    </Pressable>
  );
}

/** Planned: tick each item (saved as you go), then finish. Done: score, issues, and one tap to make a task or finding. */
export function VisitDetail({ navigation, route }: any) {
  const t = useTheme();
  const id: string = route.params.id;
  const qc = useQueryClient();
  const toast = useToast();
  const { me } = useAuth();
  const canFollow = !!me?.permissions.includes('visits.use');
  const q = useQuery({ queryKey: ['visit', id], queryFn: () => api<{ data: Visit }>(`/visits/${id}`).then((r) => r.data) });
  const people = useQuery({ queryKey: ['assignees'], queryFn: () => api<{ items: Assignee[] }>('/tasks/assignees').then((r) => r.items) });
  const [answers, setAnswers] = useState<Record<string, Ans>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [issue, setIssue] = useState<{ key: string; text: string } | null>(null);
  const [what, setWhat] = useState<'task' | 'finding'>('task');
  const [who, setWho] = useState<string | null>(null);
  const [due, setDue] = useState<string | null>(addDaysISO(todayISO(), 7));
  const [severity, setSeverity] = useState<'low' | 'medium' | 'high'>('medium');
  const pending = useRef<Record<string, Ans>>({});
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!q.data?.answers) return;
    const m: Record<string, Ans> = {};
    for (const a of q.data.answers) m[a.itemKey] = { answer: a.answer, note: a.note ?? '' };
    setAnswers(m);
  }, [q.data?.id]);

  const flush = async () => {
    const batch = Object.entries(pending.current).filter(([, a]) => a.answer !== 'issue' || a.note.trim());
    if (!batch.length) return;
    for (const [k] of batch) delete pending.current[k];
    try {
      const list = batch.map(([itemKey, a]) => ({ itemKey, answer: a.answer, note: a.note.trim() || null }));
      const r = await sendOrQueue(`/visits/${id}/answers`, { method: 'PUT', body: { answers: list } }, `Visit answers: ${q.data?.unitName ?? 'branch'}`);
      if (isQueued(r)) {
        // Keep the answers on the screen when it is opened again offline.
        qc.setQueryData(['visit', id], (v: any) =>
          v ? { ...v, answers: [...v.answers.filter((x: any) => !list.some((n) => n.itemKey === x.itemKey)), ...list] } : v,
        );
      }
    } catch (e: any) {
      setError(e.message);
    }
  };
  const set = (key: string, a: Ans) => {
    setAnswers((s) => ({ ...s, [key]: a }));
    pending.current[key] = a;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(flush, 700);
  };

  const sections = useMemo(() => {
    const out: { section: string; items: { key: string; text: string }[] }[] = [];
    for (const it of q.data?.items ?? []) {
      const s = out.find((x) => x.section === it.section) ?? (out.push({ section: it.section, items: [] }), out[out.length - 1]);
      s.items.push(it);
    }
    return out;
  }, [q.data?.items]);

  if (!q.data) return <Loading />;
  const v = q.data;
  const total = v.items?.length ?? 0;
  const answered = Object.keys(answers).length;
  const refresh = () => ['visit', 'visits', 'today', 'branch', 'findings', 'tasks'].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));

  const finish = async () => {
    setBusy(true);
    setError(null);
    try {
      if (timer.current) clearTimeout(timer.current);
      const noNote = Object.entries(answers).find(([, a]) => a.answer === 'issue' && !a.note.trim());
      if (noNote) throw new Error('Write a short note for every issue');
      await flush();
      const r = await api<{ data: { score: number; issues: number } }>(`/visits/${id}/complete`, { body: {} });
      toast(`Visit done · score ${r.data.score}%`);
      refresh();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const makeFromIssue = async () => {
    if (!issue || !due) return;
    setBusy(true);
    try {
      await api(`/visits/${id}/issues/${issue.key}/${what}`, { body: { assigneeId: who, dueDate: due, severity } });
      toast(what === 'task' ? 'Task created' : 'Finding recorded');
      setIssue(null);
      refresh();
    } catch (e: any) {
      toast(e.message);
    } finally {
      setBusy(false);
    }
  };

  if (v.canEdit) {
    return (
      <Screen
        footer={<Button title={`Finish visit (${answered}/${total})`} icon="checkmark-done" onPress={finish} loading={busy} disabled={answered < total} />}
      >
        <Card style={{ gap: 6 }}>
          <Txt v="h3">{v.unitName}</Txt>
          <Txt v="muted">
            {friendlyDate(v.plannedDate)}
            {v.note ? ` · ${v.note}` : ''}
          </Txt>
          <View style={{ height: 6, borderRadius: 3, backgroundColor: t.c.border }}>
            <View style={{ width: `${total ? (answered / total) * 100 : 0}%`, height: 6, borderRadius: 3, backgroundColor: t.c.link }} />
          </View>
          <Txt v="small">Answers are saved as you go.</Txt>
        </Card>
        <Banner text={error} />
        {sections.map((s) => (
          <View key={s.section} style={{ gap: 10 }}>
            <Txt v="label">{s.section.toUpperCase()}</Txt>
            {s.items.map((it) => {
              const a = answers[it.key];
              return (
                <Card key={it.key} style={{ gap: 10 }}>
                  <Txt>{it.text}</Txt>
                  <View style={{ flexDirection: 'row', gap: 8 }}>
                    <Choice label="OK" on={a?.answer === 'ok'} color={t.c.success} onPress={() => set(it.key, { answer: 'ok', note: a?.note ?? '' })} />
                    <Choice label="Issue" on={a?.answer === 'issue'} color={t.c.danger} onPress={() => set(it.key, { answer: 'issue', note: a?.note ?? '' })} />
                    <Choice label="N/A" on={a?.answer === 'na'} color={t.c.muted} onPress={() => set(it.key, { answer: 'na', note: a?.note ?? '' })} />
                  </View>
                  {a?.answer === 'issue' ? (
                    <Field label="What is wrong?" value={a.note} onChangeText={(n) => set(it.key, { answer: 'issue', note: n })} multiline />
                  ) : null}
                </Card>
              );
            })}
          </View>
        ))}
      </Screen>
    );
  }

  const issues = (v.items ?? []).filter((it) => v.answers?.find((a) => a.itemKey === it.key)?.answer === 'issue');
  return (
    <Screen>
      <Card style={{ gap: 6, alignItems: 'center' }}>
        <Txt v="h3">{v.unitName}</Txt>
        {v.status === 'completed' ? (
          <>
            <Txt v="title" color={pctColor(t, v.score)}>
              {v.score ?? '–'}%
            </Txt>
            <Txt v="muted">
              {v.visitorName} · {friendlyDate((v as any).completedAt?.slice(0, 10))}
            </Txt>
          </>
        ) : (
          <Txt v="muted">{v.status === 'cancelled' ? 'Cancelled' : `Planned for ${friendlyDate(v.plannedDate)} by ${v.visitorName}`}</Txt>
        )}
      </Card>
      {issues.length ? (
        <Section title={`Issues (${issues.length})`}>
          {issues.map((it, i) => (
            <Row
              key={it.key}
              icon="alert-circle-outline"
              iconColor={t.c.danger}
              title={it.text}
              subtitle={v.answers?.find((a) => a.itemKey === it.key)?.note}
              chevron={v.status === 'completed' && canFollow}
              onPress={
                v.status === 'completed' && canFollow
                  ? () => {
                      setIssue({ key: it.key, text: it.text });
                      setWhat('task');
                    }
                  : undefined
              }
              last={i === issues.length - 1}
            />
          ))}
        </Section>
      ) : v.status === 'completed' ? (
        <Banner tone="good" text="No issues found." />
      ) : null}
      {v.findings?.length || v.tasks?.length ? (
        <Section title="Follow-up">
          {(v.findings ?? []).map((f) => (
            <Row
              key={f.id}
              icon="shield-checkmark-outline"
              title={f.finding}
              subtitle={`Finding · ${f.status.replace('_', ' ')}`}
              chevron
              onPress={() => navigation.navigate('FindingDetail', { id: f.id })}
            />
          ))}
          {(v.tasks ?? []).map((x) => (
            <Row
              key={x.id}
              icon="checkmark-done-outline"
              title={x.title}
              subtitle={`Task · ${x.assigneeName}`}
              chevron
              onPress={() => navigation.navigate('TaskDetail', { id: x.id })}
            />
          ))}
        </Section>
      ) : null}
      {v.status === 'completed' && v.answers ? (
        <Section title="All answers">
          {(v.items ?? []).map((it, i) => {
            const a = v.answers!.find((x) => x.itemKey === it.key);
            return (
              <Row
                key={it.key}
                icon={a?.answer === 'ok' ? 'checkmark-circle' : a?.answer === 'issue' ? 'close-circle' : 'remove-circle-outline'}
                iconColor={a?.answer === 'ok' ? t.c.success : a?.answer === 'issue' ? t.c.danger : t.c.muted}
                title={it.text}
                subtitle={it.section}
                last={i === (v.items?.length ?? 0) - 1}
              />
            );
          })}
        </Section>
      ) : null}

      <Sheet visible={!!issue} onClose={() => setIssue(null)} title="Follow up this issue">
        <View style={{ padding: 16, paddingBottom: 28, gap: 12 }}>
          <Txt v="muted">{issue?.text}</Txt>
          <Segmented
            value={what}
            onChange={setWhat}
            options={[
              { value: 'task', label: 'Task' },
              { value: 'finding', label: 'Audit finding' },
            ]}
          />
          <Select
            label={what === 'task' ? 'Assign to' : 'Responsible'}
            value={who ?? ''}
            onChange={setWho}
            options={(people.data ?? []).map((p) => ({ value: p.id, label: p.fullName, sub: `${p.roleLabel}${p.unitName ? ` · ${p.unitName}` : ''}` }))}
          />
          <DateField label="Due" value={due} onChange={setDue} />
          {what === 'finding' ? (
            <Segmented
              label="Severity"
              value={severity}
              onChange={setSeverity}
              options={FINDING_SEVERITIES.map((s) => ({ value: s, label: SEVERITY_LABELS[s] }))}
            />
          ) : null}
          <Button
            title={what === 'task' ? 'Create task' : 'Record finding'}
            onPress={makeFromIssue}
            loading={busy}
            disabled={!due || (what === 'task' && !who)}
          />
        </View>
      </Sheet>
      {v.status === 'completed' && canFollow && issues.length ? <Badge text="Tap an issue to turn it into a task or an audit finding" /> : null}
    </Screen>
  );
}
