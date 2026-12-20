import { Platform } from 'react-native';
import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { api } from '../models/api';

// Push notifications for the Android (and iOS) app. On the web there is no push: the bell and Today still work.
export const pushSupported = Platform.OS !== 'web';
let currentToken: string | null = null;

if (pushSupported) {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }),
  });
}

/** Ask permission once, get this phone's push address and tell the server. Safe to call after every sign-in. */
export async function registerForPush(): Promise<'on' | 'denied' | 'unavailable'> {
  if (!pushSupported || !Device.isDevice) return 'unavailable';
  try {
    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync('default', {
        name: 'Work alerts',
        importance: Notifications.AndroidImportance.HIGH,
        lightColor: '#0B2F5B',
      });
    }
    let { status } = await Notifications.getPermissionsAsync();
    if (status !== 'granted') status = (await Notifications.requestPermissionsAsync()).status;
    if (status !== 'granted') return 'denied';
    const projectId = Constants.expoConfig?.extra?.eas?.projectId || (Constants as any).easConfig?.projectId;
    if (!projectId) return 'unavailable'; // run `eas init` once; see docs/ANDROID.md
    const token = (await Notifications.getExpoPushTokenAsync({ projectId })).data;
    currentToken = token;
    await api('/me/devices', { body: { platform: Platform.OS === 'ios' ? 'ios' : 'android', pushToken: token } });
    return 'on';
  } catch {
    return 'unavailable';
  }
}

/** Before signing out: this phone should stop getting this person's alerts. */
export async function unregisterPush() {
  if (!currentToken) return;
  await api('/me/devices/remove', { body: { pushToken: currentToken } }).catch(() => null);
  currentToken = null;
}

/** Call `open(link)` when the person taps a notification (also the one that started the app). Returns a cleanup. */
export function onNotificationTap(open: (link: string) => void): () => void {
  if (!pushSupported) return () => {};
  const linkOf = (r: Notifications.NotificationResponse | null) => (r?.notification.request.content.data as any)?.link as string | undefined;
  Notifications.getLastNotificationResponseAsync()
    .then((r) => {
      const l = linkOf(r);
      if (l) open(l);
    })
    .catch(() => null);
  const sub = Notifications.addNotificationResponseReceivedListener((r) => {
    const l = linkOf(r);
    if (l) open(l);
  });
  return () => sub.remove();
}
