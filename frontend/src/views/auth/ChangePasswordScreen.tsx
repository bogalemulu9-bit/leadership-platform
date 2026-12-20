import React, { useState } from 'react';
import { View } from 'react-native';
import { PASSWORD_MIN_LENGTH } from '@blp/shared';
import { api } from '../../models/api';
import { useAuth } from '../../controllers/AuthContext';
import { Banner, Button, Field, Screen, Txt, formErrors, useFormState, useToast } from '../../components/index';

/** Shown right after the first sign-in with a temporary password, and from Settings. */
export function ChangePasswordScreen({ forced, onDone }: { forced?: boolean; onDone?: () => void }) {
  const { reloadMe, signOut } = useAuth();
  const toast = useToast();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const { err, setErr, bind } = useFormState();

  const submit = async () => {
    const fields: Record<string, string> = {};
    if (!current) fields.currentPassword = forced ? 'Enter the temporary password' : 'Enter your current password';
    if (next.length < PASSWORD_MIN_LENGTH) fields.newPassword = `Use at least ${PASSWORD_MIN_LENGTH} characters`;
    else if (!/[A-Za-z]/.test(next) || !/[0-9]/.test(next)) fields.newPassword = 'Use letters and at least one number';
    if (confirm !== next) fields.confirm = 'The two passwords are not the same';
    if (Object.keys(fields).length) return setErr({ banner: '', fields });
    setBusy(true);
    setErr(null);
    try {
      await api('/auth/change-password', { body: { currentPassword: current, newPassword: next } });
      await reloadMe();
      toast('Password changed');
      onDone?.();
    } catch (e) {
      setErr(formErrors(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen
      footer={
        <>
          <Button title="Save new password" onPress={submit} loading={busy} />
          {forced ? <Button title="Sign out" variant="ghost" onPress={signOut} /> : null}
        </>
      }
    >
      {forced ? (
        <View style={{ gap: 6, paddingTop: 24 }}>
          <Txt v="h2">Choose your own password</Txt>
          <Txt v="muted">You signed in with a temporary password. Replace it with one only you know.</Txt>
        </View>
      ) : null}
      <Banner text={err?.banner} />
      <Field
        label={forced ? 'Temporary password' : 'Current password'}
        value={current}
        onChangeText={bind('currentPassword', setCurrent)}
        secure
        autoCapitalize="none"
        error={err?.fields.currentPassword}
      />
      <Field
        label="New password"
        value={next}
        onChangeText={bind('newPassword', setNext)}
        secure
        autoCapitalize="none"
        hint={`At least ${PASSWORD_MIN_LENGTH} characters, with letters and a number`}
        error={err?.fields.newPassword}
      />
      <Field
        label="Type the new password again"
        value={confirm}
        onChangeText={bind('confirm', setConfirm)}
        secure
        autoCapitalize="none"
        error={err?.fields.confirm}
        onSubmitEditing={submit}
      />
    </Screen>
  );
}
