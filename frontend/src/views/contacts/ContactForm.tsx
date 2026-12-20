import React, { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { api } from '../../models/api';
import type { Contact, MyContact } from '../../models/types';
import { DateField } from '../../components/DateTime';
import { Banner, Button, Field, MoreDetails, Screen, formErrors, useFormState, useToast } from '../../components/index';

/** Mandatory: name and phone. Everything else is optional. route.params.mine: one of my own contacts (with organisation, tags, follow-up). */
export function ContactForm({ navigation, route }: any) {
  const editing: (Contact & Partial<MyContact>) | undefined = route.params?.contact;
  const mine: boolean = !!route.params?.mine;
  const [organisation, setOrganisation] = useState(editing?.organisation ?? '');
  const [tags, setTags] = useState((editing?.tags ?? []).join(', '));
  const [followUpOn, setFollowUpOn] = useState<string | null>(editing?.followUpOn ?? null);
  const [followUpNote, setFollowUpNote] = useState(editing?.followUpNote ?? '');
  const qc = useQueryClient();
  const toast = useToast();
  const [name, setName] = useState(editing?.name ?? '');
  const [phone, setPhone] = useState(editing?.phone ?? '');
  const [title, setTitle] = useState(editing?.title ?? '');
  const [department, setDepartment] = useState(editing?.department ?? '');
  const [email, setEmail] = useState(editing?.email ?? '');
  const [note, setNote] = useState(editing?.note ?? '');
  const [busy, setBusy] = useState(false);
  const { err, setErr, bind } = useFormState();

  const submit = async () => {
    const fields: Record<string, string> = {};
    if (name.trim().length < 2) fields.name = 'Enter the name';
    if (!/^[+0-9 ()-]{5,}$/.test(phone.trim())) fields.phone = 'Enter a phone number';
    if (Object.keys(fields).length) return setErr({ banner: '', fields });
    setBusy(true);
    try {
      const body = {
        name: name.trim(),
        phone: phone.trim(),
        title: title.trim() || null,
        department: department.trim() || null,
        email: email.trim() || null,
        note: note.trim() || null,
        ...(mine
          ? {
              organisation: organisation.trim() || null,
              tags: tags
                .split(/[,#]/)
                .map((s) => s.trim())
                .filter(Boolean),
              followUpOn,
              followUpNote: followUpNote.trim() || null,
            }
          : {}),
      };
      const base = mine ? '/contacts/mine' : '/contacts';
      if (editing) await api(`${base}/${editing.id}`, { method: 'PATCH', body });
      else await api(base, { body });
      qc.invalidateQueries({ queryKey: ['contacts'] });
      qc.invalidateQueries({ queryKey: ['today'] });
      toast('Saved');
      navigation.goBack();
    } catch (e) {
      setErr(formErrors(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen footer={<Button title="Save contact" onPress={submit} loading={busy} />}>
      <Banner text={err?.banner} />
      <Field label="Name" value={name} onChangeText={bind('name', setName)} autoCapitalize="words" error={err?.fields.name} />
      <Field label="Phone" value={phone} onChangeText={bind('phone', setPhone)} keyboardType="phone-pad" error={err?.fields.phone} placeholder="+251 …" />
      {mine ? (
        <Field
          label="Organisation"
          value={organisation}
          onChangeText={setOrganisation}
          optional
          autoCapitalize="words"
          placeholder="Company, office or union"
        />
      ) : null}
      {mine ? <DateField label="Follow up by" value={followUpOn} onChange={setFollowUpOn} optional /> : null}
      {mine && followUpOn ? (
        <Field label="What to follow up" value={followUpNote} onChangeText={setFollowUpNote} optional placeholder="For example: call about the export loan" />
      ) : null}
      <MoreDetails>
        <Field label="Title" value={title} onChangeText={setTitle} optional autoCapitalize="words" placeholder="For example: VP Retail Banking" />
        <Field label="Department" value={department} onChangeText={setDepartment} optional autoCapitalize="words" />
        <Field
          label="Email"
          value={email}
          onChangeText={bind('email', setEmail)}
          optional
          keyboardType="email-address"
          autoCapitalize="none"
          error={err?.fields.email}
        />
        <Field label={mine ? 'Private note' : 'What they expect'} value={note} onChangeText={setNote} optional multiline />
        {mine ? <Field label="Tags" value={tags} onChangeText={setTags} optional autoCapitalize="none" hint="For example: coffee, exporter, vip" /> : null}
      </MoreDetails>
    </Screen>
  );
}
