import React, { useState } from 'react';
import { Linking, Platform, Pressable, Share, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { useQueryClient } from '@tanstack/react-query';
import { api } from '../../models/api';
import { useTheme } from '../../theme/theme';
import { Button, Chips, Icon, Sheet, Txt, useToast, type IconName } from '../../components/index';

type Days = '7' | '30' | '90' | '0';

/**
 * Make a link that opens the signed PDF (view and download, no sign-in), then send it on.
 * Each link can be switched off on the letter screen.
 */
export function ShareSheet({
  letterId,
  subject,
  memo,
  visible,
  onClose,
}: {
  letterId: string;
  subject: string;
  memo: string | null;
  visible: boolean;
  onClose: () => void;
}) {
  const t = useTheme();
  const toast = useToast();
  const qc = useQueryClient();
  const [days, setDays] = useState<Days>('30');
  const [url, setUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const close = () => {
    setUrl(null);
    onClose();
  };
  const create = async () => {
    setBusy(true);
    try {
      const res = await api<{ data: { url: string } }>(`/letters/${letterId}/shares`, { body: { days: Number(days) } });
      setUrl(res.data.url);
      qc.invalidateQueries({ queryKey: ['letter', letterId] });
    } catch (e: any) {
      toast(e.message);
    } finally {
      setBusy(false);
    }
  };

  const text = `${subject}${memo ? ` (Ref ${memo})` : ''}`;
  const message = url ? `${text}\n${url}` : '';
  const open = (u: string) => Linking.openURL(u).catch(() => toast('That app is not available on this device'));
  const targets: { label: string; icon: IconName; color: string; go: () => void }[] = url
    ? [
        { label: 'WhatsApp', icon: 'logo-whatsapp', color: '#25D366', go: () => open(`https://wa.me/?text=${encodeURIComponent(message)}`) },
        {
          label: 'Telegram',
          icon: 'paper-plane',
          color: '#229ED9',
          go: () => open(`https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(text)}`),
        },
        {
          label: 'Email',
          icon: 'mail',
          color: t.c.link,
          go: () => open(`mailto:?subject=${encodeURIComponent(text)}&body=${encodeURIComponent(`Please find the letter here:\n${url}\n`)}`),
        },
        {
          label: 'Copy link',
          icon: 'copy-outline',
          color: t.c.link,
          go: async () => {
            await Clipboard.setStringAsync(url);
            toast('Link copied');
          },
        },
      ]
    : [];
  const canShareSheet = Platform.OS !== 'web' || (typeof navigator !== 'undefined' && !!(navigator as any).share);

  return (
    <Sheet visible={visible} onClose={close} title={url ? 'Send the link' : 'Share signed letter'}>
      <View style={{ padding: 16, paddingBottom: 28, gap: 14 }}>
        {!url ? (
          <>
            <Txt v="muted">Anyone with the link can view and download the PDF, without signing in. You can switch the link off at any time.</Txt>
            <Txt v="label">Link works for</Txt>
            <Chips
              value={days}
              onChange={setDays}
              options={[
                { value: '7', label: '7 days' },
                { value: '30', label: '30 days' },
                { value: '90', label: '90 days' },
                { value: '0', label: 'No end' },
              ]}
            />
            <Button title="Create link" icon="link-outline" onPress={create} loading={busy} />
          </>
        ) : (
          <>
            <View style={{ backgroundColor: t.c.bg, borderRadius: 10, padding: 12 }}>
              <Txt v="small" selectable>
                {url}
              </Txt>
            </View>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              {targets.map((x) => (
                <Pressable
                  key={x.label}
                  onPress={x.go}
                  accessibilityRole="button"
                  accessibilityLabel={x.label}
                  style={{ alignItems: 'center', gap: 6, width: 76 }}
                >
                  <View style={{ width: 54, height: 54, borderRadius: 27, backgroundColor: t.c.bg, alignItems: 'center', justifyContent: 'center' }}>
                    <Icon name={x.icon} color={x.color} size={26} />
                  </View>
                  <Txt v="small">{x.label}</Txt>
                </Pressable>
              ))}
            </View>
            {canShareSheet ? (
              <Button title="Other apps" variant="secondary" icon="share-outline" onPress={() => Share.share({ message, title: text }).catch(() => null)} />
            ) : null}
          </>
        )}
      </View>
    </Sheet>
  );
}
