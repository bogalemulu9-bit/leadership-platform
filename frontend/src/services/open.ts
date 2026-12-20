import { Linking, Platform } from 'react-native';

/**
 * Open a URL that is fetched first (e.g. a 5-minute PDF link). On the web the new tab is opened at once,
 * inside the tap, so the browser does not block it as a pop-up; then it is pointed at the URL.
 */
export async function openFetchedUrl(getUrl: () => Promise<string>) {
  if (Platform.OS === 'web') {
    const w = window.open('', '_blank');
    try {
      const url = await getUrl();
      if (w) w.location.href = url;
      else window.location.href = url;
    } catch (e) {
      w?.close();
      throw e;
    }
    return;
  }
  await Linking.openURL(await getUrl());
}
