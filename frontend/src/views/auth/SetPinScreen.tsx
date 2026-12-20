import React, { useState } from 'react';
import { View } from 'react-native';
import { api } from '../../models/api';
import { useAuth } from '../../controllers/AuthContext';
import { Banner, Button, Field, Screen, Txt, useToast } from '../../components/index';
import { PinPad } from '../../components/PinPad';

/** Three steps: password, new PIN, same PIN again. */
export function SetPinScreen({ onDone, onSkip }: { onDone: () => void; onSkip?: () => void }) {
  const { reloadMe, rememberPin } = useAuth();
  const toast = useToast();
  const [step, setStep] = useState<'password' | 'pin' | 'confirm'>('password');
  const [password, setPassword] = useState('');
  const [pin, setPin] = useState('');
  const [first, setFirst] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const save = async (confirmPin: string) => {
    if (confirmPin !== first) {
      setError('The PINs are not the same. Start again.');
      setPin('');
      setFirst('');
      return setStep('pin');
    }
    setBusy(true);
    try {
      await api('/auth/pin', { body: { password, pin: confirmPin } });
      await rememberPin(confirmPin);
      await reloadMe();
      toast('PIN saved');
      onDone();
    } catch (e: any) {
      setError(e.message);
      setPin('');
      setFirst('');
      setStep(e.fields?.password ? 'password' : 'pin');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen
      footer={
        step === 'password' ? (
          <>
            <Button title="Next" onPress={() => (password ? (setError(null), setStep('pin')) : setError('Enter your password'))} />
            {onSkip ? <Button title="Later" variant="ghost" onPress={onSkip} /> : null}
          </>
        ) : onSkip ? (
          <Button title="Later" variant="ghost" onPress={onSkip} />
        ) : undefined
      }
    >
      <View style={{ gap: 6, paddingTop: 24, alignItems: step === 'password' ? 'flex-start' : 'center' }}>
        <Txt v="h2">{step === 'password' ? 'Set a 6-digit PIN' : step === 'pin' ? 'Choose a PIN' : 'Enter the PIN again'}</Txt>
        <Txt v="muted">
          {step === 'password' ? 'Use the PIN to open the app quickly and to confirm signing and sharing.' : 'Avoid 123456 or six of the same digit.'}
        </Txt>
      </View>
      <Banner text={error} />
      {step === 'password' ? (
        <Field label="Your password" value={password} onChangeText={setPassword} secure autoCapitalize="none" />
      ) : (
        <PinPad
          value={pin}
          onChange={setPin}
          disabled={busy}
          onComplete={(v) => {
            if (step === 'pin') {
              setFirst(v);
              setPin('');
              setError(null);
              setStep('confirm');
            } else save(v);
          }}
        />
      )}
    </Screen>
  );
}
