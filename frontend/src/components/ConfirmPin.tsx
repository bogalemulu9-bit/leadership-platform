import React, { useState } from 'react';
import { View } from 'react-native';
import { api } from '../models/api';
import { useAuth } from '../controllers/AuthContext';
import { useTheme } from '../theme/theme';
import { PinPad } from './PinPad';
import { Button, Sheet, Txt } from './index';

/**
 * Ask for the PIN before a sensitive action (signing, withdrawing). The server checks the PIN and
 * returns a 5-minute step-up token, which is passed to onConfirmed.
 */
export function ConfirmPinSheet({
  visible,
  title,
  note,
  onClose,
  onConfirmed,
  onSetPin,
}: {
  visible: boolean;
  title: string;
  note?: string;
  onClose: () => void;
  onConfirmed: (stepUpToken: string) => Promise<void> | void;
  onSetPin: () => void;
}) {
  const t = useTheme();
  const { me } = useAuth();
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const close = () => {
    setPin('');
    setError(null);
    onClose();
  };

  const check = async (value: string) => {
    setBusy(true);
    setError(null);
    try {
      const res = await api<{ data: { stepUpToken: string } }>('/auth/verify-pin', { body: { pin: value } });
      await onConfirmed(res.data.stepUpToken);
      setPin('');
    } catch (e: any) {
      setError(e.message);
      setPin('');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet visible={visible} onClose={close} title={title}>
      <View style={{ padding: 16, paddingBottom: 28, gap: 16, alignItems: 'center' }}>
        {me?.user.hasPin ? (
          <>
            <Txt v="muted" style={{ textAlign: 'center' }}>
              {note ?? 'Enter your PIN to confirm.'}
            </Txt>
            {error ? (
              <Txt color={t.c.danger} style={{ textAlign: 'center' }}>
                {error}
              </Txt>
            ) : null}
            <PinPad value={pin} onChange={setPin} onComplete={check} disabled={busy} />
          </>
        ) : (
          <View style={{ gap: 12, alignSelf: 'stretch' }}>
            <Txt>Signing needs a 6-digit PIN, so nobody else can sign with your phone. Set one now; it takes a minute.</Txt>
            <Button
              title="Set a PIN"
              icon="keypad-outline"
              onPress={() => {
                close();
                onSetPin();
              }}
            />
          </View>
        )}
      </View>
    </Sheet>
  );
}
