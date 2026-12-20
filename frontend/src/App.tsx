import React from 'react';
import { Platform, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { QueryClient } from '@tanstack/react-query';
import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client';
import { persistOptions } from './services/offline';
import { AuthProvider, useAuth } from './controllers/AuthContext';
import { RootNavigator } from './navigation/RootNavigator';
import { ThemeProvider, useTheme } from './theme/theme';
import { ToastProvider } from './components/index';

// Saved screens stay a week on the phone (see lib/offline). Changes run even offline: they go to the outbox.
export const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: 1, staleTime: 30_000, gcTime: 7 * 24 * 3600_000 }, mutations: { networkMode: 'always' } },
});

/** Bank colors and the user's theme and text size apply as soon as /me is loaded. */
function Themed() {
  const { me } = useAuth();
  return (
    <ThemeProvider
      mode={me?.settings.theme ?? 'light'}
      fontSize={me?.settings.fontSize ?? 'medium'}
      primary={me?.bank?.primaryColor}
      accent={me?.bank?.accentColor}
    >
      <Frame />
    </ThemeProvider>
  );
}

/** On a computer browser the app keeps a phone-width column, so every screen stays mobile-first. */
function Frame() {
  const t = useTheme();
  const app = (
    <ToastProvider>
      <RootNavigator />
    </ToastProvider>
  );
  return (
    <>
      <StatusBar style="light" />
      {Platform.OS === 'web' ? (
        <View style={{ flex: 1, backgroundColor: t.dark ? '#060A12' : '#DDE3EC', alignItems: 'center' }}>
          <View style={{ flex: 1, width: '100%', maxWidth: 480, backgroundColor: t.c.bg, overflow: 'hidden', boxShadow: '0 0 24px rgba(0,0,0,0.12)' } as any}>
            {app}
          </View>
        </View>
      ) : (
        app
      )}
    </>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <PersistQueryClientProvider client={queryClient} persistOptions={persistOptions}>
        <AuthProvider>
          <Themed />
        </AuthProvider>
      </PersistQueryClientProvider>
    </SafeAreaProvider>
  );
}
