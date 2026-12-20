import { isQueued, sendOrQueue } from '../../services/offline';
import React, { useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { NOTE_TYPE_LABELS, type NoteType } from '@blp/shared';
import { api } from '../../models/api';
import type { Note } from '../../models/types';
import { useAuth } from '../../controllers/AuthContext';
import { translate, tx } from '../../i18n/index';
import { useTheme } from '../../theme/theme';
import { PeoplePicker } from '../../components/PeoplePicker';
import {
  Badge,
  Banner,
  Button,
  Card,
  Chips,
  Field,
  Icon,
  Loading,
  MoreDetails,
  Row,
  Screen,
  Section,
  Sheet,
  SwitchRow,
  Txt,
  formErrors,
  useFormState,
  useToast,
} from '../../components/index';

/** A short list the person can add to, edit and remove from (agenda points, decisions). */
function ListEditor({
  label,
  items,
  onChange,
  placeholder,
  action,
}: {
  label: string;
  items: string[];
  onChange: (v: string[]) => void;
  placeholder: string;
  action?: (text: string) => void;
}) {
  const t = useTheme();
  const [next, setNext] = useState('');
  const add = () => {
    if (!next.trim()) return;
    onChange([...items, next.trim()]);
    setNext('');
  };
  return (
    <View style={{ gap: 6 }}>
      <Txt v="label">{label}</Txt>
      {items.map((it, i) => (
        <View key={i} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Txt v="h3" style={{ width: 22 }}>{`${i + 1}.`}</Txt>
          <View style={{ flex: 1 }}>
            <Field label="" value={it} onChangeText={(v) => onChange(items.map((x, j) => (j === i ? v : x)))} multiline />
          </View>
          {action ? (
            <Pressable accessibilityRole="button" accessibilityLabel={translate('Make a task')} onPress={() => action(it)} hitSlop={6}>
              <Icon name="checkmark-done-outline" size={22} color={t.c.primary} />
            </Pressable>
          ) : null}
          <Pressable accessibilityRole="button" accessibilityLabel={translate('Remove')} onPress={() => onChange(items.filter((_x, j) => j !== i))} hitSlop={6}>
            <Icon name="close-circle-outline" size={22} color={t.c.muted} />
          </Pressable>
        </View>
      ))}
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 8 }}>
        <View style={{ flex: 1 }}>
          <Field label="" value={next} onChangeText={setNext} placeholder={placeholder} onSubmitEditing={add} />
        </View>
        <Button title="Add" small variant="secondary" disabled={!next.trim()} onPress={add} />
      </View>
    </View>
  );
}

/** route.params: { id } to open, or { appointmentId, title, body } for a new meeting note. */
export function NoteEditor({ navigation, route }: any) {
  const id: string | undefined = route.params?.id;
  const { me } = useAuth();
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({ enabled: !!id, queryKey: ['note', id], queryFn: () => api<{ data: Note }>(`/notes/${id}`).then((r) => r.data) });
  const [body, setBody] = useState<string>(route.params?.body ?? '');
  const [title, setTitle] = useState<string>(route.params?.title ?? '');
  const [type, setType] = useState<NoteType>(route.params?.appointmentId || route.params?.type === 'meeting' ? 'meeting' : 'quick');
  const [tags, setTags] = useState('');
  const [pinned, setPinned] = useState(false);
  const [source, setSource] = useState('');
  const [attendees, setAttendees] = useState('');
  const [agenda, setAgenda] = useState<string[]>([]);
  const [decisions, setDecisions] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [chosen, setChosen] = useState<Record<string, boolean>>({});
  const { err, setErr, bind } = useFormState();

  useEffect(() => {
    if (q.data) {
      setBody(q.data.body);
      setTitle(q.data.title ?? '');
      setType(q.data.type);
      setTags(q.data.tags.join(', '));
      setPinned(q.data.pinned);
      setSource(q.data.source ?? '');
      setAttendees(q.data.attendees ?? '');
      setAgenda(q.data.agenda ?? []);
      setDecisions(q.data.decisions ?? []);
      setChosen(Object.fromEntries((q.data.shares ?? []).map((s) => [s.userId, s.canEdit])));
    }
  }, [q.data]);

  const access = q.data?.access ?? 'owner';
  const owner = access === 'owner';
  const clean = (xs: string[]) => xs.map((x) => x.trim()).filter(Boolean);

  const save = async () => {
    if (!body.trim()) return setErr({ banner: '', fields: { body: 'Write something' } });
    setBusy(true);
    try {
      const shared = {
        body: body.trim(),
        title: title.trim() || null,
        attendees: attendees.trim() || null,
        agenda: clean(agenda),
        decisions: clean(decisions),
      };
      const payload = owner
        ? {
            ...shared,
            type,
            source: source.trim() || null,
            tags: tags
              .split(/[,#]/)
              .map((s) => s.trim())
              .filter(Boolean),
            pinned,
          }
        : shared;
      const label = `${id ? 'Change note' : 'New note'}: ${payload.title ?? payload.body.slice(0, 40)}`;
      const r = id
        ? await sendOrQueue(`/notes/${id}`, { method: 'PATCH', body: payload }, label)
        : await sendOrQueue('/notes', { body: { ...payload, appointmentId: route.params?.appointmentId ?? null } }, label);
      if (isQueued(r)) {
        toast('Saved on this phone. It will be sent when you are online.');
        return navigation.goBack();
      }
      ['notes', 'note', 'appointment'].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
      toast('Note saved');
      navigation.goBack();
    } catch (e) {
      setErr(formErrors(e));
    } finally {
      setBusy(false);
    }
  };

  const remove = useMutation({
    mutationFn: () => api(owner ? `/notes/${id}` : `/notes/${id}/leave`, { method: owner ? 'DELETE' : 'POST' }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['notes'] });
      toast(owner ? 'Deleted' : 'Removed from your list');
      navigation.goBack();
    },
  });
  const share = useMutation({
    mutationFn: () => api(`/notes/${id}/shares`, { method: 'PUT', body: { people: Object.entries(chosen).map(([userId, canEdit]) => ({ userId, canEdit })) } }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['note', id] });
      qc.invalidateQueries({ queryKey: ['notes'] });
      setSharing(false);
      toast(Object.keys(chosen).length ? 'Shared. They have been told.' : 'Not shared with anyone');
    },
    onError: (e: any) => setErr(formErrors(e)),
  });

  if (id && q.isLoading) return <Loading />;
  const canTask = me?.modules.includes('tasks') && me.permissions.includes('tasks.use') && access !== 'view';
  const toTask = (text: string) => navigation.navigate('TaskForm', { from: { kind: 'note', id }, title: text.replace(/^[•\-\s]+/, '').slice(0, 300) });
  const meeting = type === 'meeting';
  const shares = q.data?.shares ?? [];

  // Shared with me to read only.
  if (access === 'view' && q.data) {
    const n = q.data;
    return (
      <Screen>
        <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
          <Badge text={tx('From {0}', n.ownerName ?? '')} tone="accent" />
          <Badge text={translate('Read only')} />
          {n.source ? <Badge text={tx('Source: {0}', n.source)} /> : null}
        </View>
        {n.title ? <Txt v="title">{n.title}</Txt> : null}
        {n.attendees ? <Txt v="muted">{tx('Present: {0}', n.attendees)}</Txt> : null}
        {n.agenda?.length ? (
          <Card style={{ gap: 4 }}>
            <Txt v="label">Agenda</Txt>
            {n.agenda.map((a, i) => (
              <Txt key={i}>{`${i + 1}. ${a}`}</Txt>
            ))}
          </Card>
        ) : null}
        <Txt>{n.body}</Txt>
        {n.decisions?.length ? (
          <Card style={{ gap: 4 }}>
            <Txt v="label">Decisions</Txt>
            {n.decisions.map((a, i) => (
              <Txt key={i}>{`${i + 1}. ${a}`}</Txt>
            ))}
          </Card>
        ) : null}
        {n.editedByName ? <Txt v="small">{tx('Last changed by {0}', n.editedByName)}</Txt> : null}
        <Button title="Remove from my list" variant="ghost" loading={remove.isPending} onPress={() => remove.mutate()} />
      </Screen>
    );
  }

  return (
    <Screen footer={<Button title="Save note" onPress={save} loading={busy} />}>
      <Banner text={err?.banner} />
      {!owner && q.data ? (
        <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
          <Badge text={tx('From {0}', q.data.ownerName ?? '')} tone="accent" />
          <Badge text={translate('You can edit')} tone="primary" />
        </View>
      ) : null}
      {owner ? (
        <Chips value={type} onChange={setType} options={Object.entries(NOTE_TYPE_LABELS).map(([value, label]) => ({ value: value as NoteType, label }))} />
      ) : null}
      {meeting ? <Field label="Meeting" value={title} onChangeText={setTitle} optional placeholder="For example: Quarterly review with the CEO" /> : null}
      {meeting && owner ? <Field label="Chaired by / whose words" value={source} onChangeText={setSource} optional placeholder="For example: CEO" /> : null}
      {meeting ? <Field label="Present" value={attendees} onChangeText={setAttendees} optional placeholder="Names or positions" /> : null}
      {meeting ? <ListEditor label={translate('Agenda')} items={agenda} onChange={setAgenda} placeholder={translate('Add an agenda point')} /> : null}
      <Field
        label={meeting ? 'Minutes' : 'Note'}
        value={body}
        onChangeText={bind('body', setBody)}
        multiline
        error={err?.fields.body}
        autoFocus={!id && !meeting}
        placeholder="Type, or use the microphone on your keyboard"
      />
      {meeting ? (
        <ListEditor
          label={translate('Decisions')}
          items={decisions}
          onChange={setDecisions}
          placeholder={translate('Add a decision')}
          action={id && canTask ? toTask : undefined}
        />
      ) : null}
      {meeting && id && canTask && decisions.length ? <Txt v="small">Tap ✓ next to a decision to make it a task.</Txt> : null}
      {type === 'personal' ? <Txt v="small">All notes are private. Personal ones are marked so you can find them quickly.</Txt> : null}
      {owner ? (
        <MoreDetails label={meeting ? 'Tags and pin' : 'Title, source, tags and pin'}>
          {!meeting ? <Field label="Title" value={title} onChangeText={setTitle} optional /> : null}
          {!meeting ? (
            <Field
              label="Whose words"
              value={source}
              onChangeText={setSource}
              optional
              placeholder="For example: CEO, Vice President"
              hint="When you write down what a senior leader said"
            />
          ) : null}
          <Field label="Tags" value={tags} onChangeText={setTags} optional autoCapitalize="none" hint="Separate with commas, for example: branch11, deposits" />
          <Section>
            <SwitchRow title="Pin to the top" value={pinned} onChange={setPinned} last />
          </Section>
        </MoreDetails>
      ) : null}
      {id ? (
        <Section title="More">
          {owner ? (
            <Row
              icon="people-outline"
              title={shares.length ? tx('Shared with {0}', String(shares.length)) : 'Share with colleagues'}
              subtitle={shares.length ? shares.map((s) => s.name).join(', ') : 'Only you can read this note now'}
              chevron
              onPress={() => setSharing(true)}
            />
          ) : null}
          {canTask && !meeting ? (
            <Row icon="checkmark-done-outline" title="Make a task from this note" chevron onPress={() => toTask(title || body.split('\n')[0]!)} />
          ) : null}
          <Row
            icon={owner ? 'trash-outline' : 'exit-outline'}
            title={owner ? 'Delete note' : 'Remove from my list'}
            danger
            last
            onPress={() => setConfirm(true)}
          />
        </Section>
      ) : null}
      <Sheet visible={confirm} onClose={() => setConfirm(false)} title={owner ? 'Delete this note?' : 'Remove from your list?'}>
        <View style={{ padding: 16, gap: 10 }}>
          {owner && shares.length ? <Txt v="small">The people you shared it with will no longer see it.</Txt> : null}
          <Button title={owner ? 'Delete' : 'Remove'} variant="danger" loading={remove.isPending} onPress={() => remove.mutate()} />
          <Button title="Cancel" variant="ghost" onPress={() => setConfirm(false)} />
        </View>
      </Sheet>
      <Sheet visible={sharing} onClose={() => setSharing(false)} title="Share this note">
        <View style={{ padding: 16, gap: 12 }}>
          <Txt v="small">Only the people you choose can open it. Admins cannot. They are told by a notification.</Txt>
          <PeoplePicker value={chosen} onChange={setChosen} withEdit />
          <Button
            title={Object.keys(chosen).length ? tx('Share with {0}', String(Object.keys(chosen).length)) : 'Stop sharing'}
            loading={share.isPending}
            onPress={() => share.mutate()}
          />
        </View>
      </Sheet>
    </Screen>
  );
}
