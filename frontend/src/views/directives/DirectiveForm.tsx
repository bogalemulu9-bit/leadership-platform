import React, { useState } from 'react';
import { Image, View } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, uploadFile } from '../../models/api';
import type { Assignee, Directive } from '../../models/types';
import { addDaysISO, todayISO } from '../../utils/dates';
import { Banner, Button, Field, MoreDetails, Screen, Select, Txt, formErrors, useFormState, useToast } from '../../components/index';
import { DateField } from '../../components/DateTime';

/** Mandatory: what was asked, who it came from, due date. Photo, memo number, assignee and note are optional. */
export function DirectiveForm({ navigation, route }: any) {
  const editing: Directive | undefined = route.params?.directive;
  const qc = useQueryClient();
  const toast = useToast();
  const people = useQuery({ queryKey: ['assignees'], queryFn: () => api<{ items: Assignee[] }>('/tasks/assignees').then((r) => r.items) });
  const [title, setTitle] = useState(editing?.title ?? '');
  const [fromName, setFromName] = useState(editing?.fromName ?? '');
  const [dueDate, setDueDate] = useState<string | null>(editing?.dueDate ?? addDaysISO(todayISO(), 7));
  const [memo, setMemo] = useState(editing?.memoNumber ?? '');
  const [assigneeId, setAssigneeId] = useState<string | null>(editing?.assigneeId ?? null);
  const [note, setNote] = useState(editing?.note ?? '');
  const [photo, setPhoto] = useState<ImagePicker.ImagePickerAsset | null>(null);
  const [busy, setBusy] = useState(false);
  const { err, setErr, bind } = useFormState();

  const pick = async (camera: boolean) => {
    const res = camera
      ? await ImagePicker.launchCameraAsync({ quality: 0.7 }).catch(() => ImagePicker.launchImageLibraryAsync({ quality: 0.7 }))
      : await ImagePicker.launchImageLibraryAsync({ quality: 0.7 });
    if (!res.canceled && res.assets[0]) setPhoto(res.assets[0]);
  };

  const submit = async () => {
    const fields: Record<string, string> = {};
    if (title.trim().length < 2) fields.title = 'Write what Head Office asked for';
    if (fromName.trim().length < 2) fields.fromName = 'Say who it came from';
    if (!dueDate) fields.dueDate = 'Choose the due date';
    if (Object.keys(fields).length) return setErr({ banner: '', fields });
    setBusy(true);
    try {
      const fileId = photo ? await uploadFile(photo) : undefined;
      const body = {
        title: title.trim(),
        fromName: fromName.trim(),
        dueDate,
        memoNumber: memo.trim() || null,
        assigneeId: assigneeId || null,
        note: note.trim() || null,
        ...(fileId ? { fileId } : {}),
      };
      if (editing) await api(`/directives/${editing.id}`, { method: 'PATCH', body });
      else await api('/directives', { body });
      ['directives', 'directive', 'today'].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
      toast(editing ? 'Saved' : 'Directive recorded');
      navigation.goBack();
    } catch (e) {
      setErr(formErrors(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen footer={<Button title={editing ? 'Save' : 'Record directive'} onPress={submit} loading={busy} />}>
      <Banner text={err?.banner} />
      <Field
        label="What was asked"
        value={title}
        onChangeText={bind('title', setTitle)}
        multiline
        error={err?.fields.title}
        placeholder="For example: Submit Q1 deposit plan"
      />
      <Field
        label="From"
        value={fromName}
        onChangeText={bind('fromName', setFromName)}
        autoCapitalize="words"
        error={err?.fields.fromName}
        placeholder="Department or person"
      />
      <DateField label="Due" value={dueDate} onChange={bind('dueDate', setDueDate)} error={err?.fields.dueDate} />
      {!editing ? (
        <View style={{ gap: 8 }}>
          <Txt v="label">
            Photo of the letter<Txt v="small"> (optional)</Txt>
          </Txt>
          {photo ? (
            <Image
              source={{ uri: photo.uri }}
              style={{ width: '100%', height: 180, borderRadius: 12 }}
              resizeMode="contain"
              accessibilityLabel="Letter photo"
            />
          ) : null}
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <View style={{ flex: 1 }}>
              <Button title="Take photo" icon="camera-outline" variant="secondary" small onPress={() => pick(true)} />
            </View>
            <View style={{ flex: 1 }}>
              <Button title="Choose" icon="images-outline" variant="secondary" small onPress={() => pick(false)} />
            </View>
          </View>
        </View>
      ) : null}
      <MoreDetails>
        <Field label="Memo number" value={memo} onChangeText={setMemo} optional autoCapitalize="characters" />
        <Select
          label="Assign to"
          optional
          value={assigneeId ?? '__none'}
          onChange={(v) => setAssigneeId(v === '__none' ? null : v)}
          options={[
            { value: '__none', label: 'Nobody yet' },
            ...(people.data ?? []).map((p) => ({ value: p.id, label: p.fullName, sub: `${p.roleLabel}${p.unitName ? ` · ${p.unitName}` : ''}` })),
          ]}
          error={err?.fields.assigneeId}
        />
        <Field label="Note" value={note} onChangeText={setNote} optional multiline />
      </MoreDetails>
    </Screen>
  );
}
