import React from 'react';
import { useNavigation, useRoute } from '@react-navigation/native';
import { Pressable, View } from 'react-native';
import { discardPending, retryPending, useOffline } from '../services/offline';
import { dateTimeText } from '../utils/dates';
import { translate } from '../i18n/index';
import { useTheme } from '../theme/theme';
import { Banner, Button, Card, EmptyState, Icon, Screen, Txt } from '../components/index';

/** "New task: Visit Yirgalem" with the first part in the person's language; their own words stay as written. */
const labelText = (l: string) => {
  const i = l.indexOf(': ');
  return i > 0 ? `${translate(l.slice(0, i))}: ${l.slice(i + 2)}` : l;
};

/** Changes made without internet, waiting to be sent. Ones the server refused wait for the person to decide. */
export function OutboxScreen() {
  const { online, pending } = useOffline();
  return (
    <Screen>
      <Banner
        tone="info"
        text={online ? 'Online. Waiting changes are being sent.' : 'Offline. These changes are saved on this phone and will be sent when you are online.'}
      />
      {pending.length === 0 ? (
        <EmptyState icon="cloud-done-outline" title="Everything is sent" body="Changes you make without internet appear here until they are sent." />
      ) : null}
      {pending.map((p) => (
        <Card key={p.key} style={{ gap: 6 }}>
          <Txt v="label">{labelText(p.label)}</Txt>
          <Txt v="small">{dateTimeText(p.at)}</Txt>
          {p.error ? (
            <>
              <Banner tone="bad" text={p.error} />
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <View style={{ flex: 1 }}>
                  <Button title="Try again" small variant="secondary" onPress={() => retryPending(p.key)} />
                </View>
                <View style={{ flex: 1 }}>
                  <Button title="Discard" small variant="ghost" onPress={() => discardPending(p.key)} />
                </View>
              </View>
            </>
          ) : (
            <Txt v="small">Waiting to send</Txt>
          )}
        </Card>
      ))}
    </Screen>
  );
}

/** A thin bar under the header when offline or when changes wait. Tap to see them. */
export function OfflineBar() {
  const t = useTheme();
  const navigation = useNavigation<any>();
  const route = useRoute();
  const onOpen = () => navigation.navigate('Outbox');
  const { online, pending } = useOffline();
  const refused = pending.filter((p) => p.error).length;
  if ((online && !pending.length) || route.name === 'Outbox' || route.name === 'Login' || route.name === 'Unlock') return null;
  const text = !online
    ? pending.length
      ? `Offline · ${pending.length} waiting to send`
      : 'Offline · showing saved data'
    : refused
      ? `${refused} not sent: tap to see why`
      : `Sending ${pending.length}…`;
  return (
    <Pressable
      onPress={onOpen}
      accessibilityRole="button"
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        paddingHorizontal: 16,
        paddingVertical: 8,
        backgroundColor: refused ? t.c.danger : online ? t.c.link : '#5B6573',
      }}
    >
      <Icon name={online ? 'cloud-upload-outline' : 'cloud-offline-outline'} size={16} color="#fff" />
      <Txt v="small" color="#fff" style={{ flex: 1, fontWeight: '600' }}>
        {text}
      </Txt>
      <Icon name="chevron-forward" size={16} color="#fff" />
    </Pressable>
  );
}
