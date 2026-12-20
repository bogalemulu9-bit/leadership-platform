import { DOCUMENT_STATUS_LABELS, type DocumentAudience, type DocumentStatus } from '@blp/shared';
import React, { useState } from 'react';
import { RefreshControl, View } from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../models/api';
import { useAuth } from '../../controllers/AuthContext';
import { translate, tx } from '../../i18n/index';
import { openFetchedUrl } from '../../services/open';
import { useTheme } from '../../theme/theme';
import { dateText, dateTimeText } from '../../utils/dates';
import { DateField } from '../../components/DateTime';
import { pickAndUpload } from '../approvals/ApprovalScreens';
import {
  Badge,
  Banner,
  Button,
  Card,
  Chips,
  EmptyState,
  Field,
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

interface Summary {
  id: string;
  title: string;
  typeName: string;
  referenceNo: string | null;
  office: string | null;
  status: DocumentStatus;
  version: number;
  mustConfirm: boolean;
  effectiveOn: string | null;
  reviewOn: string | null;
  publishedAt: string | null;
  updatedAt: string;
  tags: string[];
  confirmed: boolean;
}
interface Detail extends Summary {
  typeId: string;
  description: string | null;
  audience: DocumentAudience;
  unitIds: string[];
  roleKeys: string[];
  audienceText: string;
  createdBy: string;
  approvalId: string | null;
  versions: { version: number; note: string | null; at: string; fileName: string; size: number; by: string | null }[];
  readers: { total: number; opened: number; confirmed: number } | null;
  can: { edit: boolean; publish: boolean; newVersion: boolean; archive: boolean; restore: boolean; delete: boolean; confirm: boolean };
}
interface Kind {
  id: string;
  name: string;
  description: string | null;
  needsSignoff: boolean;
  mustConfirm: boolean;
}
interface Choices {
  units: { id: string; name: string; depth: number }[];
  roles: { key: string; label: string }[];
  canChooseAll: boolean;
}
const TONE: Record<DocumentStatus, 'good' | 'accent' | 'neutral'> = { draft: 'neutral', pending: 'accent', published: 'good', archived: 'neutral' };
const refresh = (qc: ReturnType<typeof useQueryClient>) =>
  ['documents', 'today', 'approvals', 'notifications'].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
const openVersion = (id: string, version?: number) =>
  openFetchedUrl(async () => (await api<{ data: { url: string } }>(`/documents/${id}/file${version ? `?version=${version}` : ''}`)).data.url);

type Box = 'library' | 'toconfirm' | 'mine';

/** The library I read, what I must still confirm, and (publishers) my documents and drafts. */
export function DocumentsScreen({ navigation }: any) {
  const [box, setBox] = useState<Box>('library');
  const [typeId, setTypeId] = useState<string>('');
  const [search, setSearch] = useState('');
  const kinds = useQuery({ queryKey: ['documents', 'types'], queryFn: () => api<{ items: Kind[] }>('/documents/types').then((r) => r.items) });
  const qs = new URLSearchParams({ box, ...(typeId ? { typeId } : {}), ...(search.trim().length >= 2 ? { q: search.trim() } : {}) });
  const q = useQuery({
    queryKey: ['documents', 'list', qs.toString()],
    queryFn: () => api<{ data: { items: Summary[]; canPublish: boolean } }>(`/documents?${qs}`).then((r) => r.data),
  });
  const items = q.data?.items ?? [];
  const empty: Record<Box, [string, string]> = {
    library: ['No documents yet', 'Policies, procedures, circulars and forms for you come here.'],
    toconfirm: ['Nothing to confirm', 'Documents you must read and confirm come here.'],
    mine: ['No documents of yours', 'Add a circular, a form or a policy for your offices.'],
  };
  return (
    <Screen
      refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} />}
      footer={q.data?.canPublish ? <Button title="Add a document" icon="add" onPress={() => navigation.navigate('DocumentForm')} /> : undefined}
    >
      <Chips
        options={[
          { value: 'library', label: translate('Library') },
          { value: 'toconfirm', label: translate('To confirm') },
          ...(q.data?.canPublish ? [{ value: 'mine', label: translate('Mine and drafts') }] : []),
        ]}
        value={box}
        onChange={(v) => setBox(v as Box)}
      />
      <Field label="" value={search} onChangeText={setSearch} placeholder="Search title, number or tag" />
      {kinds.data?.length ? (
        <Chips
          options={[{ value: '', label: translate('All') }, ...kinds.data.map((k) => ({ value: k.id, label: translate(k.name) }))]}
          value={typeId}
          onChange={setTypeId}
        />
      ) : null}
      <Section>
        {items.map((d, i) => (
          <Row
            key={d.id}
            icon="document-text-outline"
            title={d.title}
            subtitle={[
              translate(d.typeName),
              d.referenceNo,
              d.office,
              d.version > 1 ? tx('version {0}', String(d.version)) : null,
              d.publishedAt ? dateText(d.publishedAt.slice(0, 10), { month: 'short' }) : null,
            ]
              .filter(Boolean)
              .join(' · ')}
            right={
              d.status !== 'published' ? (
                <Badge text={translate(DOCUMENT_STATUS_LABELS[d.status])} tone={TONE[d.status]} />
              ) : d.mustConfirm && !d.confirmed ? (
                <Badge text={translate('Read and confirm')} tone="accent" />
              ) : undefined
            }
            chevron
            last={i === items.length - 1}
            onPress={() => navigation.navigate('DocumentDetail', { id: d.id })}
          />
        ))}
      </Section>
      {!items.length && !q.isLoading ? <EmptyState icon="library-outline" title={empty[box][0]} body={empty[box][1]} /> : null}
    </Screen>
  );
}

function Readers({
  value,
  onChange,
  choices,
}: {
  value: { audience: DocumentAudience; unitIds: string[]; roleKeys: string[] };
  onChange: (v: any) => void;
  choices?: Choices;
}) {
  if (!choices) return null;
  const opts: { value: DocumentAudience; label: string }[] = [
    ...(choices.canChooseAll ? [{ value: 'all' as const, label: translate('Everyone') }] : []),
    { value: 'units', label: translate('Some offices') },
    ...(choices.canChooseAll ? [{ value: 'roles' as const, label: translate('Some positions') }] : []),
  ];
  const toggle = (list: string[], v: string) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
  return (
    <View style={{ gap: 8 }}>
      <Txt v="label">Who reads it</Txt>
      <Chips options={opts} value={value.audience} onChange={(v) => onChange({ ...value, audience: v })} />
      {value.audience === 'units' ? (
        <Chips
          options={choices.units.map((u) => ({ value: u.id, label: u.name }))}
          value=""
          selected={value.unitIds}
          onChange={(v) => onChange({ ...value, unitIds: toggle(value.unitIds, v) })}
        />
      ) : null}
      {value.audience === 'roles' ? (
        <Chips
          options={choices.roles.map((r) => ({ value: r.key, label: r.label }))}
          value=""
          selected={value.roleKeys}
          onChange={(v) => onChange({ ...value, roleKeys: toggle(value.roleKeys, v) })}
        />
      ) : null}
      {value.audience === 'units' ? <Txt v="small">The offices under the ones you choose read it too.</Txt> : null}
    </View>
  );
}

/** A new document (or its details): kind, title and the file are required; the rest is optional. It is saved as a draft. */
export function DocumentForm({ navigation, route }: any) {
  const qc = useQueryClient();
  const toast = useToast();
  const { me } = useAuth();
  const editing: Detail | undefined = route.params?.doc;
  const kinds = useQuery({ queryKey: ['documents', 'types'], queryFn: () => api<{ items: Kind[] }>('/documents/types').then((r) => r.items) });
  const choices = useQuery({ queryKey: ['documents', 'audience'], queryFn: () => api<{ data: Choices }>('/documents/audience').then((r) => r.data) });
  const [typeId, setTypeId] = useState<string | null>(editing?.typeId ?? null);
  const [title, setTitle] = useState(editing?.title ?? '');
  const [file, setFile] = useState<{ id: string; name: string } | null>(null);
  const [description, setDescription] = useState(editing?.description ?? '');
  const [ref, setRef] = useState(editing?.referenceNo ?? '');
  const [readers, setReaders] = useState({
    audience: editing?.audience ?? ((me?.user.role === 'bank_admin' ? 'all' : 'units') as DocumentAudience),
    unitIds: editing?.unitIds ?? (me?.unit?.id ? [me.unit.id] : []),
    roleKeys: editing?.roleKeys ?? [],
  });
  const [mustConfirm, setMustConfirm] = useState<boolean | null>(editing ? editing.mustConfirm : null);
  const [effectiveOn, setEffectiveOn] = useState<string | null>(editing?.effectiveOn ?? null);
  const [reviewOn, setReviewOn] = useState<string | null>(editing?.reviewOn ?? null);
  const [tags, setTags] = useState((editing?.tags ?? []).join(', '));
  const [busy, setBusy] = useState(false);
  const { err, setErr, bind } = useFormState();
  const kind = kinds.data?.find((k) => k.id === typeId);
  const confirmNeeded = mustConfirm ?? kind?.mustConfirm ?? false;
  const submit = async () => {
    if (!typeId) return setErr({ banner: '', fields: { typeId: 'Choose the kind of document' } });
    if (title.trim().length < 3) return setErr({ banner: '', fields: { title: 'Give the document a title' } });
    if (!editing && !file) return setErr({ banner: 'Attach the file', fields: {} });
    setBusy(true);
    const body = {
      typeId,
      title: title.trim(),
      description: description.trim() || null,
      referenceNo: ref.trim() || null,
      ...readers,
      mustConfirm: confirmNeeded,
      effectiveOn,
      reviewOn,
      tags: tags
        .split(',')
        .map((x) => x.trim())
        .filter(Boolean),
    };
    try {
      if (editing) {
        await api(`/documents/${editing.id}`, { method: 'PATCH', body });
        refresh(qc);
        toast('Saved');
        navigation.goBack();
      } else {
        const r = await api<{ data: { id: string } }>('/documents', { body: { ...body, fileId: file!.id } });
        refresh(qc);
        toast('Saved as a draft');
        navigation.replace('DocumentDetail', { id: r.data.id });
      }
    } catch (e) {
      setErr(formErrors(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Screen footer={<Button title={editing ? 'Save' : 'Save as a draft'} onPress={submit} loading={busy} />}>
      <Banner text={err?.banner} />
      <Select
        label="Kind of document"
        value={typeId}
        options={(kinds.data ?? []).map((k) => ({
          value: k.id,
          label: translate(k.name),
          sub: [k.description, k.needsSignoff ? translate('needs sign-off') : null].filter(Boolean).join(' · ') || undefined,
        }))}
        onChange={bind('typeId', setTypeId)}
        error={err?.fields.typeId}
      />
      <Field label="Title" value={title} onChangeText={bind('title', setTitle)} error={err?.fields.title} placeholder="For example: Cash limits for branches" />
      {!editing ? (
        file ? (
          <Row
            icon="document-attach-outline"
            title={file.name}
            subtitle={translate('Tap to change')}
            onPress={() =>
              pickAndUpload()
                .then((f) => f && setFile(f))
                .catch((e) => toast(e.message))
            }
          />
        ) : (
          <Button
            title="Attach the file"
            icon="attach"
            variant="secondary"
            onPress={() =>
              pickAndUpload()
                .then((f) => f && setFile(f))
                .catch((e) => toast(e.message))
            }
          />
        )
      ) : null}
      <Readers value={readers} onChange={setReaders} choices={choices.data} />
      <MoreDetails label="Description, number, confirmation, dates and tags" defaultOpen={!!editing}>
        <Field label="Description" value={description} onChangeText={setDescription} optional multiline />
        <Field label="Reference number" value={ref} onChangeText={setRef} optional placeholder="For example: AR/045/2026" />
        <SwitchRow title="Readers must confirm they read it" value={confirmNeeded} onChange={setMustConfirm} />
        <DateField label="In force from" value={effectiveOn} onChange={setEffectiveOn} optional />
        <DateField label="Review by" value={reviewOn} onChange={setReviewOn} optional />
        <Field label="Tags" value={tags} onChangeText={setTags} optional placeholder="cash, vault, loans" />
      </MoreDetails>
    </Screen>
  );
}

export function DocumentDetail({ route, navigation }: any) {
  const id: string = route.params.id;
  const t = useTheme();
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({ queryKey: ['documents', 'one', id], queryFn: () => api<{ data: Detail }>(`/documents/${id}`).then((r) => r.data) });
  const [sheet, setSheet] = useState<'version' | 'readers' | null>(null);
  const [file, setFile] = useState<{ id: string; name: string } | null>(null);
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const who = useQuery({
    queryKey: ['documents', 'readers', id],
    enabled: sheet === 'readers',
    queryFn: () =>
      api<{ items: { id: string; name: string; office: string | null; openedAt: string | null; confirmedAt: string | null }[] }>(
        `/documents/${id}/readers`,
      ).then((r) => r.items),
  });
  const d = q.data;
  if (!d) return <Screen>{q.error ? <Banner text={(q.error as any).message} /> : null}</Screen>;
  const run = async (fn: () => Promise<any>, msg: string, after?: () => void) => {
    setError(null);
    setBusy(true);
    try {
      const r = await fn();
      refresh(qc);
      toast(r?.data?.status === 'pending' ? translate('Sent for sign-off') : translate(msg));
      after?.();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  const footer = d.can.confirm ? (
    <Button title="I have read it" icon="checkmark-done" onPress={() => run(() => api(`/documents/${id}/confirm`, { method: 'POST' }), 'Confirmed')} />
  ) : d.can.publish ? (
    <Button title="Publish" icon="send" onPress={() => run(() => api(`/documents/${id}/publish`, { method: 'POST' }), 'Published')} />
  ) : undefined;
  return (
    <Screen refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} />} footer={footer}>
      <Card style={{ gap: 6 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
          <Txt v="title" style={{ flex: 1 }}>
            {d.title}
          </Txt>
          <Badge text={translate(DOCUMENT_STATUS_LABELS[d.status])} tone={TONE[d.status]} />
        </View>
        <Txt v="muted">{[translate(d.typeName), d.referenceNo, tx('version {0}', String(d.version))].filter(Boolean).join(' · ')}</Txt>
        {d.description ? <Txt>{d.description}</Txt> : null}
        {d.confirmed ? <Badge text={translate('You confirmed you read it')} tone="good" /> : null}
        <Button title="Open the document" icon="open-outline" variant="secondary" onPress={() => openVersion(id).catch((e) => toast(e.message))} />
      </Card>
      <Banner text={error} />
      {d.status === 'pending' && d.approvalId ? (
        <Row
          icon="time-outline"
          iconColor={t.c.accent}
          title="Waiting for sign-off"
          subtitle={translate('Open the request')}
          chevron
          onPress={() => navigation.navigate('ApprovalDetail', { id: d.approvalId })}
        />
      ) : null}
      <Section>
        <Row title={d.audienceText ? translate(d.audienceText) : '—'} subtitle={translate('Who reads it')} />
        {d.office ? <Row title={d.office} subtitle={translate('Office')} /> : null}
        <Row title={d.createdBy} subtitle={translate('Added by')} />
        {d.effectiveOn ? <Row title={dateText(d.effectiveOn)} subtitle={translate('In force from')} /> : null}
        {d.reviewOn ? <Row title={dateText(d.reviewOn)} subtitle={translate('Review by')} /> : null}
        {d.tags.length ? <Row title={d.tags.join(', ')} subtitle={translate('Tags')} /> : null}
        <Row title={translate(d.mustConfirm ? 'Readers must confirm' : 'No confirmation needed')} subtitle={translate('Confirmation')} last />
      </Section>

      {d.readers ? (
        <Section title="Readers">
          <Row
            icon="people-outline"
            title={tx('{0} of {1} confirmed', String(d.readers.confirmed), String(d.readers.total))}
            subtitle={tx('{0} opened it', String(d.readers.opened))}
            chevron
            last
            onPress={() => setSheet('readers')}
          />
        </Section>
      ) : null}

      <Section title="Versions">
        {d.versions.map((v, i) => (
          <Row
            key={v.version}
            icon="document-outline"
            title={tx('Version {0} · {1}', String(v.version), v.fileName)}
            subtitle={[v.note, v.by, dateTimeText(v.at)].filter(Boolean).join(' · ')}
            chevron={v.version === d.version || d.can.edit}
            last={i === d.versions.length - 1}
            onPress={v.version === d.version || d.can.edit ? () => openVersion(id, v.version).catch((e) => toast(e.message)) : undefined}
          />
        ))}
      </Section>

      {d.can.edit || d.can.newVersion || d.can.archive || d.can.restore || d.can.delete ? (
        <Section title="Actions">
          {d.can.edit ? (
            <Row icon="create-outline" title="Change the details or readers" chevron onPress={() => navigation.navigate('DocumentForm', { doc: d })} />
          ) : null}
          {d.can.newVersion ? (
            <Row
              icon="cloud-upload-outline"
              title="Upload a new version"
              chevron
              onPress={() => {
                setError(null);
                setFile(null);
                setNote('');
                setSheet('version');
              }}
            />
          ) : null}
          {d.can.archive ? (
            <Row
              icon="archive-outline"
              title="Archive"
              chevron
              onPress={() => run(() => api(`/documents/${id}/status`, { body: { status: 'archived' } }), 'Archived')}
            />
          ) : null}
          {d.can.restore ? (
            <Row
              icon="refresh-outline"
              title="Restore"
              chevron
              onPress={() => run(() => api(`/documents/${id}/status`, { body: { status: 'published' } }), 'Restored')}
            />
          ) : null}
          {d.can.delete ? (
            <Row
              icon="trash-outline"
              iconColor={t.c.danger}
              title="Delete"
              last
              onPress={() =>
                run(
                  () => api(`/documents/${id}`, { method: 'DELETE' }),
                  'Deleted',
                  () => navigation.goBack(),
                )
              }
            />
          ) : null}
        </Section>
      ) : null}

      <Sheet visible={sheet === 'version'} onClose={() => setSheet(null)} title={translate('Upload a new version')}>
        <View style={{ padding: 16, gap: 10 }}>
          <Banner text={error} />
          {file ? <Row icon="document-attach-outline" title={file.name} /> : null}
          <Button
            title={file ? 'Choose another file' : 'Choose the file'}
            variant="secondary"
            icon="attach"
            onPress={() =>
              pickAndUpload()
                .then((f) => f && setFile(f))
                .catch((e) => toast(e.message))
            }
          />
          <Field label="What changed" value={note} onChangeText={setNote} optional multiline />
          {d.status === 'published' ? <Txt v="small">Readers are told, and must confirm again when confirmation is needed.</Txt> : null}
          <Button
            title="Upload"
            loading={busy}
            disabled={!file}
            onPress={() =>
              run(
                () => api(`/documents/${id}/versions`, { body: { fileId: file!.id, note: note.trim() || null } }),
                'Uploaded',
                () => setSheet(null),
              )
            }
          />
        </View>
      </Sheet>
      <Sheet visible={sheet === 'readers'} onClose={() => setSheet(null)} title={translate('Readers')}>
        <View style={{ padding: 16 }}>
          {(who.data ?? []).map((r, i, a) => (
            <Row
              key={r.id}
              icon={r.confirmedAt ? 'checkmark-circle' : r.openedAt ? 'eye-outline' : 'ellipse-outline'}
              iconColor={r.confirmedAt ? t.c.success : undefined}
              title={r.name}
              subtitle={[
                r.office,
                r.confirmedAt ? tx('confirmed {0}', dateTimeText(r.confirmedAt)) : r.openedAt ? translate('opened, not confirmed') : translate('not opened'),
              ]
                .filter(Boolean)
                .join(' · ')}
              last={i === a.length - 1}
            />
          ))}
        </View>
      </Sheet>
    </Screen>
  );
}
