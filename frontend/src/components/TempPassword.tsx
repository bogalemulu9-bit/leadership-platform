import React from 'react';
import { Share, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { useTheme } from '../theme/theme';
import { Button, Sheet, Txt, useToast } from './index';

/** Shows a temporary password once, with Copy and Share. */
export function TempPasswordSheet({ data, onClose }: { data: { name: string; email: string; password: string } | null; onClose: () => void }) {
  const t = useTheme();
  const toast = useToast();
  const message = data
    ? `Bank Leadership sign-in\nEmail: ${data.email}\nTemporary password: ${data.password}\nYou will choose your own password after signing in.`
    : '';
  return (
    <Sheet visible={!!data} onClose={onClose} title="Temporary password">
      {data ? (
        <View style={{ padding: 16, gap: 14 }}>
          <Txt v="muted">Give this to {data.name} privately. It is shown only once; they must change it at first sign-in.</Txt>
          <View style={{ backgroundColor: t.c.surfaceAlt, borderRadius: t.r.md, padding: 16, gap: 6 }}>
            <Txt v="small">Email</Txt>
            <Txt selectable>{data.email}</Txt>
            <Txt v="small">Temporary password</Txt>
            <Txt v="h2" selectable style={{ letterSpacing: 1.5, fontFamily: 'monospace' }}>
              {data.password}
            </Txt>
          </View>
          <Button
            title="Copy"
            icon="copy-outline"
            onPress={async () => {
              await Clipboard.setStringAsync(message);
              toast('Copied');
            }}
          />
          <Button title="Share" icon="share-outline" variant="secondary" onPress={() => Share.share({ message }).catch(() => null)} />
          <Button title="Done" variant="ghost" onPress={onClose} />
        </View>
      ) : null}
    </Sheet>
  );
}
