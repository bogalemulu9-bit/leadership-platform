import React, { useState } from 'react';
import { View } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';
import { api } from '../../models/api';
import { BANK_ROLE_KEYS, ORG_TEMPLATES, ORG_TYPE_LABELS, ORG_TYPES, type OrgType } from '@blp/shared';
import { Banner, Button, Field, MoreDetails, Screen, Select, Txt, formErrors, useFormState } from '../../components/index';
import { TempPasswordSheet } from '../../components/TempPassword';

/** New organisation (bank, government office, company…): type, name, short name, and its first admin. Colors are optional. */
export function BankForm({ navigation }: any) {
  const qc = useQueryClient();
  const [orgType, setOrgType] = useState<OrgType>('bank');
  const [name, setName] = useState('');
  const [shortName, setShortName] = useState('');
  const [adminName, setAdminName] = useState('');
  const [adminEmail, setAdminEmail] = useState('');
  const [primary, setPrimary] = useState('');
  const [accent, setAccent] = useState('');
  const [busy, setBusy] = useState(false);
  const { err, setErr, bind } = useFormState();
  const [temp, setTemp] = useState<{ name: string; email: string; password: string } | null>(null);

  const submit = async () => {
    const fields: Record<string, string> = {};
    if (name.trim().length < 2) fields.name = 'Enter the name';
    if (!/^[A-Za-z0-9-]{2,20}$/.test(shortName.trim())) fields.shortName = '2–20 letters, numbers or dashes';
    if (adminName.trim().length < 2) fields['admin.fullName'] = 'Enter the admin name';
    if (!/^\S+@\S+\.\S+$/.test(adminEmail.trim())) fields['admin.email'] = 'Enter a valid email';
    for (const [k, v] of [
      ['primaryColor', primary],
      ['accentColor', accent],
    ] as const) {
      if (v.trim() && !/^#[0-9A-Fa-f]{6}$/.test(v.trim())) fields[k] = 'Use a color like #0B2F5B';
    }
    if (Object.keys(fields).length) return setErr({ banner: '', fields });
    setBusy(true);
    setErr(null);
    try {
      const res = await api<{ data: any }>('/platform/banks', {
        body: {
          name: name.trim(),
          orgType,
          shortName: shortName.trim(),
          ...(primary.trim() ? { primaryColor: primary.trim() } : {}),
          ...(accent.trim() ? { accentColor: accent.trim() } : {}),
          admin: { fullName: adminName.trim(), email: adminEmail.trim() },
        },
      });
      qc.invalidateQueries({ queryKey: ['banks'] });
      setTemp({ name: res.data.admin.fullName, email: res.data.admin.email, password: res.data.admin.temporaryPassword });
    } catch (e) {
      setErr(formErrors(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen footer={<Button title="Create" onPress={submit} loading={busy} />}>
      <Banner text={err?.banner} />
      <Select
        label="Type of organisation"
        value={orgType}
        onChange={(v) => setOrgType(v as OrgType)}
        options={ORG_TYPES.map((k) => ({ value: k, label: ORG_TYPE_LABELS[k] }))}
      />
      <Txt v="small">
        Starts with: {ORG_TEMPLATES[orgType].levels.join(' › ')} ·{' '}
        {BANK_ROLE_KEYS.slice(1, 4)
          .map((k) => ORG_TEMPLATES[orgType].roles[k])
          .join(', ')}
        … You can change every name later.
      </Txt>
      <Field
        label="Name"
        value={name}
        onChangeText={bind('name', setName)}
        autoCapitalize="words"
        error={err?.fields.name}
        placeholder={orgType === 'government' ? 'For example: Sidama Region Health Bureau' : undefined}
      />
      <Field
        label="Short name"
        value={shortName}
        onChangeText={bind('shortName', setShortName)}
        autoCapitalize="characters"
        hint="For example AWASH. Shown in codes and reports."
        error={err?.fields.shortName}
      />
      <View style={{ gap: 4, paddingTop: 8 }}>
        <Txt v="h3">First Bank Admin</Txt>
        <Txt v="muted">This person builds the bank's structure and adds its users.</Txt>
      </View>
      <Field
        label="Full name"
        value={adminName}
        onChangeText={bind('admin.fullName', setAdminName)}
        autoCapitalize="words"
        error={err?.fields['admin.fullName']}
      />
      <Field
        label="Work email"
        value={adminEmail}
        onChangeText={bind('admin.email', setAdminEmail)}
        keyboardType="email-address"
        autoCapitalize="none"
        error={err?.fields['admin.email']}
      />
      <MoreDetails label="Brand colors">
        <Field
          label="Main color"
          value={primary}
          onChangeText={bind('primaryColor', setPrimary)}
          autoCapitalize="none"
          placeholder="#0B2F5B"
          optional
          error={err?.fields.primaryColor}
        />
        <Field
          label="Accent color"
          value={accent}
          onChangeText={bind('accentColor', setAccent)}
          autoCapitalize="none"
          placeholder="#F7941D"
          optional
          error={err?.fields.accentColor}
        />
      </MoreDetails>
      <TempPasswordSheet
        data={temp}
        onClose={() => {
          setTemp(null);
          navigation.goBack();
        }}
      />
    </Screen>
  );
}
