import { tx } from '../../i18n/index';
import React, { useState } from 'react';
import { Image, RefreshControl, View } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FINDING_SEVERITIES, FINDING_SOURCE_LABELS, FINDING_SOURCES, FINDING_STATUS_LABELS, SEVERITY_LABELS } from '@blp/shared';
import { api, uploadFile } from '../../models/api';
import type { Assignee, Finding } from '../../models/types';
import { addDaysISO, friendlyDate, todayISO } from '../../utils/dates';
import { useTheme } from '../../theme/theme';
import { AuthImage } from '../../components/AuthImage';
import { DateField } from '../../components/DateTime';
import {
  Badge,
  Banner,
  Button,
  Card,
  Chips,
  EmptyState,
  Field,
  Loading,
  MoreDetails,
  Row,
  Screen,
  Section,
  Segmented,
  Select,
  Sheet,
  Txt,
  formErrors,
  useFormState,
  useToast,
} from '../../components/index';
import { BranchSelect } from './common';

const sevTone = (s: Finding['severity']) => (s === 'high' ? 'bad' : s === 'medium' ? 'accent' : 'neutral');

export function FindingsScreen({ navigation, route }: any) {
  const t = useTheme();
  const unitId: string | undefined = route.params?.unitId;
  const [box, setBox] = useState<'open' | 'mine' | 'closed'>('open');
  const q = useQuery({
    queryKey: ['findings', box, unitId],
    queryFn: () =>
      api<{ items: Finding[] }>(
        `/findings?status=${box === 'closed' ? 'closed' : 'open'}${box === 'mine' ? '&mine=1' : ''}${unitId ? `&unitId=${unitId}` : ''}`,
      ).then((r) => r.items),
  });
  return (
    <Screen
      refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} />}
      footer={<Button title="Record a finding" icon="add" onPress={() => navigation.navigate('FindingForm', { unitId })} />}
    >
      <Chips
        value={box}
        onChange={setBox}
        options={[
          { value: 'open', label: 'Open' },
          { value: 'mine', label: 'For me' },
          { value: 'closed', label: 'Closed' },
        ]}
      />
      {q.data?.length ? (
        q.data.map((f) => (
          <Card
            key={f.id}
            onPress={() => navigation.navigate('FindingDetail', { id: f.id })}
            style={{ gap: 6, borderLeftWidth: 4, borderLeftColor: f.overdue ? t.c.danger : f.status === 'closed' ? t.c.success : t.c.border }}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Txt v="small" style={{ flex: 1 }} color={f.overdue ? t.c.danger : undefined}>
                {f.status === 'closed' ? 'Closed' : f.overdue ? `Overdue · ${friendlyDate(f.dueDate)}` : tx('Due {0}', friendlyDate(f.dueDate))} · {f.unitName}
              </Txt>
              <Badge text={SEVERITY_LABELS[f.severity]} tone={sevTone(f.severity) as any} />
            </View>
            <Txt v="h3" numberOfLines={3}>
              {f.finding}
            </Txt>
            <Txt v="small">
              {FINDING_SOURCE_LABELS[f.source]} · {f.responsibleName ?? 'No one responsible yet'} · {FINDING_STATUS_LABELS[f.status]}
            </Txt>
          </Card>
        ))
      ) : q.isLoading ? null : (
        <EmptyState
          icon="shield-checkmark-outline"
          title={box === 'closed' ? 'Nothing closed yet' : 'No open findings'}
          body="Record findings from internal audit, the regulator or your own visits, and follow them to closure."
        />
      )}
    </Screen>
  );
}

/** Mandatory: branch, the finding, due date. Source, severity and responsible person have sensible defaults. */
export function FindingForm({ navigation, route }: any) {
  const editing: Finding | undefined = route.params?.finding;
  const qc = useQueryClient();
  const toast = useToast();
  const people = useQuery({
    queryKey: ['assignees'],
    queryFn: () =>
      api<{ items: Assignee[] }>('/tasks/assignees')
        .then((r) => r.items)
        .catch(() => [] as Assignee[]),
  });
  const [unitId, setUnitId] = useState<string | null>(editing?.orgUnitId ?? route.params?.unitId ?? null);
  const [text, setText] = useState(editing?.finding ?? '');
  const [due, setDue] = useState<string | null>(editing?.dueDate ?? addDaysISO(todayISO(), 14));
  const [severity, setSeverity] = useState<Finding['severity']>(editing?.severity ?? 'medium');
  const [source, setSource] = useState<Finding['source']>(editing?.source ?? 'internal_audit');
  const [who, setWho] = useState<string | null>(editing?.responsibleId ?? null);
  const [busy, setBusy] = useState(false);
  const { err, setErr, bind } = useFormState();
  const save = async () => {
    const fields: Record<string, string> = {};
    if (!unitId) fields.orgUnitId = 'Choose the branch';
    if (text.trim().length < 3) fields.finding = 'Write the finding';
    if (!due) fields.dueDate = 'Choose the due date';
    if (Object.keys(fields).length) return setErr({ banner: '', fields });
    setBusy(true);
    try {
      const body = { finding: text.trim(), dueDate: due, severity, source, responsibleId: who };
      if (editing) await api(`/findings/${editing.id}`, { method: 'PATCH', body });
      else await api('/findings', { body: { ...body, orgUnitId: unitId } });
      ['findings', 'finding', 'branch', 'today'].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
      toast(editing ? 'Saved' : 'Finding recorded');
      navigation.goBack();
    } catch (e) {
      setErr(formErrors(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Screen footer={<Button title={editing ? 'Save' : 'Record finding'} onPress={save} loading={busy} />}>
      <Banner text={err?.banner} />
      {!editing ? <BranchSelect value={unitId} onChange={bind('orgUnitId', setUnitId)} error={err?.fields.orgUnitId} /> : null}
      <Field label="Finding" value={text} onChangeText={bind('finding', setText)} multiline error={err?.fields.finding} />
      <DateField label="Close by" value={due} onChange={bind('dueDate', setDue)} error={err?.fields.dueDate} />
      <Segmented label="Severity" value={severity} onChange={setSeverity} options={FINDING_SEVERITIES.map((s) => ({ value: s, label: SEVERITY_LABELS[s] }))} />
      <MoreDetails>
        <Txt v="label">Source</Txt>
        <Chips value={source} onChange={setSource} options={FINDING_SOURCES.map((s) => ({ value: s, label: FINDING_SOURCE_LABELS[s] }))} />
        <Select
          label="Responsible"
          optional
          value={who ?? '__none'}
          onChange={(v) => setWho(v === '__none' ? null : v)}
          options={[
            { value: '__none', label: 'Not yet' },
            ...(people.data ?? []).map((p) => ({ value: p.id, label: p.fullName, sub: `${p.roleLabel}${p.unitName ? ` · ${p.unitName}` : ''}` })),
          ]}
          error={err?.fields.responsibleId}
        />
      </MoreDetails>
    </Screen>
  );
}

export function FindingDetail({ navigation, route }: any) {
  const t = useTheme();
  const id: string = route.params.id;
  const qc = useQueryClient();
  const toast = useToast();
  const [closing, setClosing] = useState(false);
  const [note, setNote] = useState('');
  const [photo, setPhoto] = useState<ImagePicker.ImagePickerAsset | null>(null);
  const [busy, setBusy] = useState(false);
  const q = useQuery({ queryKey: ['finding', id], queryFn: () => api<{ data: Finding }>(`/findings/${id}`).then((r) => r.data) });
  const refresh = () => ['finding', 'findings', 'branch', 'today'].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
  const status = useMutation({
    mutationFn: (s: Finding['status']) => api(`/findings/${id}/status`, { body: { status: s } }),
    onSuccess: () => {
      refresh();
      toast('Updated');
    },
    onError: (e: any) => toast(e.message),
  });
  if (!q.data) return <Loading />;
  const f = q.data;
  const close = async () => {
    setBusy(true);
    try {
      const evidenceFileId = photo ? await uploadFile(photo, '?private=false') : undefined;
      await api(`/findings/${id}/status`, { body: { status: 'closed', closingNote: note.trim(), ...(evidenceFileId ? { evidenceFileId } : {}) } });
      setClosing(false);
      refresh();
      toast('Finding closed');
    } catch (e: any) {
      toast(e.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Screen>
      <Card style={{ gap: 8 }}>
        <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
          <Txt v="small" style={{ flex: 1 }} color={f.overdue ? t.c.danger : undefined}>
            {f.status === 'closed' ? 'Closed' : f.overdue ? `Overdue · ${friendlyDate(f.dueDate)}` : tx('Close by {0}', friendlyDate(f.dueDate))}
          </Txt>
          <Badge text={SEVERITY_LABELS[f.severity]} tone={sevTone(f.severity) as any} />
        </View>
        <Txt v="h2">{f.finding}</Txt>
        <Txt v="muted">
          {f.unitName} · {FINDING_SOURCE_LABELS[f.source]}
        </Txt>
      </Card>
      <Section>
        <Row icon="person-outline" title={f.responsibleName ?? 'No one yet'} subtitle="Responsible" />
        <Row icon="create-outline" title={f.creatorName ?? ''} subtitle="Recorded by" />
        <Row icon="flag-outline" title={FINDING_STATUS_LABELS[f.status]} subtitle="Status" last={!f.visitId} />
        {f.visitId ? (
          <Row icon="clipboard-outline" title="From a branch visit" chevron last onPress={() => navigation.navigate('VisitDetail', { id: f.visitId })} />
        ) : null}
      </Section>
      {f.status === 'closed' ? (
        <Card style={{ gap: 8 }}>
          <Txt v="label">How it was fixed</Txt>
          <Txt>{f.closingNote}</Txt>
          {f.evidenceFileId ? <AuthImage fileId={f.evidenceFileId} style={{ width: '100%', height: 220 }} label="Evidence" /> : null}
        </Card>
      ) : (
        <View style={{ gap: 10 }}>
          {f.status === 'open' ? (
            <Button title="Start work" icon="play-outline" variant="secondary" onPress={() => status.mutate('in_progress')} loading={status.isPending} />
          ) : null}
          <Button title="Close with evidence" icon="checkmark-circle-outline" onPress={() => setClosing(true)} />
        </View>
      )}
      {f.tasks?.length ? (
        <Section title="Tasks">
          {f.tasks.map((x, i) => (
            <Row
              key={x.id}
              icon={x.status === 'done' ? 'checkmark-circle' : 'ellipse-outline'}
              iconColor={x.status === 'done' ? t.c.success : undefined}
              title={x.title}
              subtitle={`${x.assigneeName} · ${friendlyDate(x.dueDate)}`}
              chevron
              last={i === f.tasks!.length - 1}
              onPress={() => navigation.navigate('TaskDetail', { id: x.id })}
            />
          ))}
        </Section>
      ) : null}
      <View style={{ gap: 4 }}>
        {f.status !== 'closed' ? (
          <Button
            title="Add a task for this finding"
            variant="ghost"
            icon="add"
            onPress={() => navigation.navigate('TaskForm', { from: { kind: 'finding', id: f.id }, title: f.finding.slice(0, 120), assign: true })}
          />
        ) : null}
        {f.can?.edit ? <Button title="Edit" variant="ghost" icon="create-outline" onPress={() => navigation.navigate('FindingForm', { finding: f })} /> : null}
        {f.status === 'closed' ? <Button title="Reopen" variant="ghost" onPress={() => status.mutate('in_progress')} /> : null}
      </View>
      <Sheet visible={closing} onClose={() => setClosing(false)} title="Close finding">
        <View style={{ padding: 16, paddingBottom: 28, gap: 12 }}>
          <Field label="What was done?" value={note} onChangeText={setNote} multiline />
          {photo ? (
            <Image
              source={{ uri: photo.uri }}
              style={{ width: '100%', height: 140, borderRadius: 10 }}
              resizeMode="contain"
              accessibilityLabel="Evidence photo"
            />
          ) : null}
          <Button
            title={photo ? 'Change photo' : 'Add a photo of the evidence'}
            small
            variant="secondary"
            icon="camera-outline"
            onPress={async () => {
              const r = await ImagePicker.launchImageLibraryAsync({ quality: 0.7 });
              if (!r.canceled && r.assets[0]) setPhoto(r.assets[0]);
            }}
          />
          <Button title="Close finding" onPress={close} loading={busy} disabled={note.trim().length < 3} />
        </View>
      </Sheet>
    </Screen>
  );
}
