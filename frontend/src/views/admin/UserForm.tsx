import React, { useState } from 'react';
import { View } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';
import { api } from '../../models/api';
import type { AdminUser } from '../../models/types';
import { Banner, Button, Field, MoreDetails, Screen, Select, formErrors, useFormState, useToast } from '../../components/index';
import { TempPasswordSheet } from '../../components/TempPassword';
import { unitOptions, useAdminMeta, useUnits } from './hooks';

const NO_UNIT_ROLES = ['bank_admin', 'assistant', 'data_uploader'];

/** Add or edit a user. Mandatory: name, email (new only), position, and where they work. Phone is optional.
 *  Positions: the standard ones the organisation uses, plus its own (each with the access of a standard one). */
export function UserForm({ navigation, route }: any) {
  const editing: AdminUser | undefined = route.params?.user;
  const qc = useQueryClient();
  const toast = useToast();
  const meta = useAdminMeta();
  const units = useUnits();
  const [fullName, setFullName] = useState(editing?.fullName ?? '');
  const [email, setEmail] = useState(editing?.email ?? '');
  // "r:area_manager" for a standard position, "p:<id>" for one of the organisation's own
  const [position, setPosition] = useState<string | null>(editing ? (editing.positionId ? `p:${editing.positionId}` : `r:${editing.roleKey}`) : null);
  const own = meta.data?.positions ?? [];
  const roleKey = position?.startsWith('p:') ? (own.find((p) => p.id === position.slice(2))?.baseRole ?? null) : (position?.slice(2) ?? null);
  const chosen = position?.startsWith('p:') ? { positionId: position.slice(2) } : position ? { roleKey: position.slice(2), positionId: null } : {};
  const [orgUnitId, setOrgUnitId] = useState<string | null>(editing?.orgUnitId ?? null);
  const [phone, setPhone] = useState(editing?.phone ?? '');
  const [busy, setBusy] = useState(false);
  const { err, setErr, bind } = useFormState();
  const [temp, setTemp] = useState<{ name: string; email: string; password: string } | null>(null);

  const unitNeeded = roleKey ? !NO_UNIT_ROLES.includes(roleKey) : true;

  const submit = async () => {
    const fields: Record<string, string> = {};
    if (fullName.trim().length < 2) fields.fullName = 'Enter the full name';
    if (!editing && !/^\S+@\S+\.\S+$/.test(email.trim())) fields.email = 'Enter a valid email';
    if (!position) fields.roleKey = 'Choose a position';
    if (unitNeeded && !orgUnitId) fields.orgUnitId = 'Choose where this person works';
    if (Object.keys(fields).length) return setErr({ banner: '', fields });
    setBusy(true);
    setErr(null);
    try {
      if (editing) {
        await api(`/admin/users/${editing.id}`, {
          method: 'PATCH',
          body: { fullName: fullName.trim(), ...chosen, orgUnitId: orgUnitId ?? null, phone: phone.trim() || null },
        });
        toast('Saved');
        qc.invalidateQueries({ queryKey: ['users'] });
        qc.invalidateQueries({ queryKey: ['user', editing.id] });
        navigation.goBack();
      } else {
        const res = await api<{ data: any }>('/admin/users', {
          body: { fullName: fullName.trim(), email: email.trim(), ...chosen, orgUnitId: orgUnitId ?? null, ...(phone.trim() ? { phone: phone.trim() } : {}) },
        });
        qc.invalidateQueries({ queryKey: ['users'] });
        setTemp({ name: res.data.fullName, email: res.data.email, password: res.data.temporaryPassword });
      }
    } catch (e) {
      setErr(formErrors(e));
    } finally {
      setBusy(false);
    }
  };

  const hidden = meta.data?.hiddenRoles ?? [];
  const roleOptions = [
    ...Object.entries(meta.data?.roleLabels ?? {})
      .filter(([k]) => !hidden.includes(k) || k === editing?.roleKey)
      .map(([k, label]) => ({ value: `r:${k}`, label })),
    ...own.map((p) => ({ value: `p:${p.id}`, label: p.name, sub: `Access like ${meta.data?.roleLabels[p.baseRole] ?? p.baseRole}` })),
  ];
  return (
    <Screen footer={<Button title={editing ? 'Save changes' : 'Add user'} onPress={submit} loading={busy} />}>
      <Banner text={err?.banner} />
      <Field label="Full name" value={fullName} onChangeText={bind('fullName', setFullName)} autoCapitalize="words" error={err?.fields.fullName} />
      {!editing ? (
        <Field
          label="Work email"
          value={email}
          onChangeText={bind('email', setEmail)}
          keyboardType="email-address"
          autoCapitalize="none"
          error={err?.fields.email}
          hint="They sign in with this email"
        />
      ) : null}
      <Select label="Position" value={position} options={roleOptions} onChange={bind('roleKey', setPosition)} error={err?.fields.roleKey} />
      <Select
        label="Works at"
        value={orgUnitId}
        options={unitOptions(units.data, meta.data?.levelLabels)}
        onChange={bind('orgUnitId', setOrgUnitId)}
        optional={!unitNeeded}
        error={err?.fields.orgUnitId}
        placeholder={units.data?.length ? 'Choose a unit' : 'Add units in Structure first'}
      />
      <MoreDetails>
        <Field label="Phone" value={phone} onChangeText={bind('phone', setPhone)} keyboardType="phone-pad" optional />
      </MoreDetails>
      <View style={{ height: 8 }} />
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
