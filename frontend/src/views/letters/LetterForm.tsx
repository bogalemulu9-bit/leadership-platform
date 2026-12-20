import React, { useState } from 'react';
import { ScrollView, Pressable, View } from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { LETTER_TEMPLATES } from '@blp/shared';
import { api } from '../../models/api';
import type { Letter, Signer } from '../../models/types';
import { useTheme } from '../../theme/theme';
import { AiLetterButton } from '../ai/AiPieces';
import { Banner, Button, Field, MoreDetails, Screen, Segmented, Select, Txt, formErrors, useFormState, useToast } from '../../components/index';

/** Mandatory: who it is to, the subject and the letter. Everything else is under "More details". */
export function LetterForm({ navigation, route }: any) {
  const t = useTheme();
  const editing: Letter | undefined = route.params?.letter;
  const qc = useQueryClient();
  const toast = useToast();
  const signers = useQuery({ queryKey: ['letterSigners'], queryFn: () => api<{ items: Signer[] }>('/letters/signers').then((r) => r.items) });
  const [language, setLanguage] = useState<'en' | 'am'>(editing?.language ?? 'en');
  const [signerId, setSignerId] = useState<string | null>(editing?.signerId ?? null);
  const [recipientName, setRecipientName] = useState(editing?.recipientName ?? '');
  const [subject, setSubject] = useState(editing?.subject ?? '');
  const [body, setBody] = useState(editing?.body ?? '');
  const [recipientTitle, setRecipientTitle] = useState(editing?.recipientTitle ?? '');
  const [recipientOrg, setRecipientOrg] = useState(editing?.recipientOrg ?? '');
  const [recipientAddress, setRecipientAddress] = useState(editing?.recipientAddress ?? '');
  const [cc, setCc] = useState(editing?.cc ?? '');
  const [theirRef, setTheirRef] = useState(editing?.theirRef ?? '');
  const [enclosures, setEnclosures] = useState(editing?.enclosures ?? '');
  const [template, setTemplate] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const { err, setErr, bind } = useFormState();

  const list = signers.data ?? [];
  const chosenSigner = signerId ?? list[0]?.id ?? null;
  const canChooseSigner = !editing || (editing.status !== 'submitted' && editing.drafterId !== editing.signerId) || list.length > 1;

  const applyTemplate = (key: string) => {
    const tpl = LETTER_TEMPLATES.find((x) => x.key === key);
    if (!tpl) return;
    setTemplate(key);
    setSubject(tpl.subject);
    setBody(tpl.body);
  };

  const submit = async () => {
    const fields: Record<string, string> = {};
    if (recipientName.trim().length < 2) fields.recipientName = 'Write who the letter is to';
    if (subject.trim().length < 2) fields.subject = 'Write the subject';
    if (body.trim().length < 5) fields.body = 'Write the letter';
    if (Object.keys(fields).length) return setErr({ banner: '', fields });
    setBusy(true);
    try {
      const payload = {
        language,
        ...(chosenSigner && (!editing || chosenSigner !== editing.signerId) ? { signerId: chosenSigner } : {}),
        recipientName: recipientName.trim(),
        subject: subject.trim(),
        body: body.trim(),
        recipientTitle: recipientTitle.trim() || null,
        recipientOrg: recipientOrg.trim() || null,
        recipientAddress: recipientAddress.trim() || null,
        cc: cc.trim() || null,
        theirRef: theirRef.trim() || null,
        enclosures: enclosures.trim() || null,
      };
      let id = editing?.id;
      if (editing) await api(`/letters/${editing.id}`, { method: 'PATCH', body: payload });
      else id = (await api<{ data: { id: string } }>('/letters', { body: payload })).data.id;
      ['letters', 'letter', 'today'].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
      toast(editing ? 'Saved' : 'Draft saved');
      if (editing) navigation.goBack();
      else navigation.replace('LetterDetail', { id });
    } catch (e) {
      setErr(formErrors(e));
    } finally {
      setBusy(false);
    }
  };

  const am = language === 'am';
  return (
    <Screen footer={<Button title={editing ? 'Save' : 'Save draft'} onPress={submit} loading={busy} />}>
      <Banner text={err?.banner} />
      {signers.data && !list.length ? <Banner text="You are not linked to anyone who signs letters. Ask your Bank Admin to link you." /> : null}
      <Segmented
        label="Language"
        value={language}
        onChange={setLanguage}
        options={[
          { value: 'en', label: 'English' },
          { value: 'am', label: 'አማርኛ' },
        ]}
      />
      {!editing && !am ? (
        <View style={{ gap: 8 }}>
          <Txt v="label">
            Start from<Txt v="small"> (optional)</Txt>
          </Txt>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
            {LETTER_TEMPLATES.map((tpl) => {
              const on = template === tpl.key;
              return (
                <Pressable
                  key={tpl.key}
                  onPress={() => applyTemplate(tpl.key)}
                  accessibilityRole="button"
                  accessibilityState={{ selected: on }}
                  style={{
                    minHeight: 40,
                    paddingHorizontal: 14,
                    borderRadius: 20,
                    justifyContent: 'center',
                    backgroundColor: on ? t.c.primary : t.c.surface,
                    borderWidth: 1,
                    borderColor: on ? t.c.primary : t.c.border,
                  }}
                >
                  <Txt v="label" color={on ? t.c.onPrimary : t.c.text}>
                    {tpl.label}
                  </Txt>
                </Pressable>
              );
            })}
          </ScrollView>
          {template ? <Txt v="small">Replace the words in [brackets].</Txt> : null}
        </View>
      ) : null}
      {list.length > 1 || (list.length === 1 && !list[0].self) ? (
        canChooseSigner ? (
          <Select
            label="Signed by"
            value={chosenSigner ?? ''}
            onChange={bind('signerId', setSignerId)}
            options={list.map((s) => ({ value: s.id, label: s.self ? `${s.fullName} (me)` : s.fullName }))}
            error={err?.fields.signerId}
          />
        ) : null
      ) : null}
      <Field
        label="To"
        value={recipientName}
        onChangeText={bind('recipientName', setRecipientName)}
        autoCapitalize="words"
        error={err?.fields.recipientName}
        placeholder={am ? 'ለምሳሌ፡ አቶ ዳዊት በቀለ' : 'For example: Ato Dawit Bekele'}
      />
      <Field label="Subject" value={subject} onChangeText={bind('subject', setSubject)} error={err?.fields.subject} />
      <Field
        label="Letter"
        value={body}
        onChangeText={bind('body', setBody)}
        multiline
        error={err?.fields.body}
        hint="Leave an empty line between paragraphs."
      />
      <AiLetterButton
        language={language}
        recipient={recipientName}
        current={body}
        onDone={(s, b) => {
          if (s) setSubject(s);
          setBody(b);
        }}
      />
      <MoreDetails>
        <Field
          label="Their title"
          value={recipientTitle}
          onChangeText={setRecipientTitle}
          optional
          placeholder={am ? 'ለምሳሌ፡ ዳይሬክተር' : 'For example: Director, Retail Banking'}
        />
        <Field label="Organisation or office" value={recipientOrg} onChangeText={setRecipientOrg} optional />
        <Field label="Address" value={recipientAddress} onChangeText={setRecipientAddress} optional multiline />
        <Field label="Copies to (cc)" value={cc} onChangeText={setCc} optional multiline hint="One name or office per line." />
        <Field label="Their reference number" value={theirRef} onChangeText={setTheirRef} optional autoCapitalize="characters" />
        <Field label="Enclosures" value={enclosures} onChangeText={setEnclosures} optional multiline hint="One per line." />
      </MoreDetails>
    </Screen>
  );
}
