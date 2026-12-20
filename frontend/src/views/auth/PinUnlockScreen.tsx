import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import { useAuth } from '../../controllers/AuthContext';
import { Banner, Button, Screen, Txt } from '../../components/index';
import { PinPad } from '../../components/PinPad';

export function PinUnlockScreen() {
  const { unlockWithPin, unlockWithBiometric, biometricReady, biometricOn, signOut } = useAuth();
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const canBio = biometricReady && biometricOn;

  useEffect(() => {
    if (canBio) unlockWithBiometric().catch(() => null);
  }, [canBio]);

  const submit = async (value: string) => {
    setBusy(true);
    setError(null);
    try {
      await unlockWithPin(value);
    } catch (e: any) {
      setError(e.message);
      setPin('');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen footer={<Button title="Sign in with password instead" variant="ghost" onPress={signOut} />}>
      <View style={{ alignItems: 'center', gap: 8, paddingTop: 40, paddingBottom: 12 }}>
        <Txt v="h2">Enter your PIN</Txt>
        <Txt v="muted">Unlock Bank Leadership</Txt>
      </View>
      <Banner text={error} />
      <PinPad
        value={pin}
        onChange={setPin}
        onComplete={submit}
        disabled={busy}
        extraKey={canBio ? { icon: 'finger-print', label: 'Use fingerprint or face', onPress: () => unlockWithBiometric() } : undefined}
      />
    </Screen>
  );
}
