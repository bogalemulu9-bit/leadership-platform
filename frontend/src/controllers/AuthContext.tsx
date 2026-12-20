import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Platform } from 'react-native';
import * as LocalAuthentication from 'expo-local-authentication';
import { api, ApiError, getAccessToken, setAccessToken, setRefreshHandler } from '../models/api';
import type { Me, Tokens } from '../models/types';
import { secureStore } from './storage';
import { unregisterPush } from '../services/push';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Crypto from 'expo-crypto';
import { useQueryClient } from '@tanstack/react-query';
import { clearOffline, startOffline } from '../services/offline';
import { setCalendar, setLang, setVocabulary, type Lang } from '../i18n/index';

const KEY_LANG = 'blp.lang';

const KEY_REFRESH = 'blp.refresh';
const KEY_HAS_PIN = 'blp.hasPin';
const KEY_BIOMETRIC = 'blp.biometric';
const KEY_PIN_HASH = 'blp.pinHash'; // to unlock offline; never leaves the phone, kept in the secure store
const KEY_PIN_FAILS = 'blp.pinFails';
const KEY_ME = 'blp.me'; // the profile, so the app opens offline
const isNetwork = (e: unknown) => e instanceof ApiError && e.status === 0;
async function pinHash(pin: string, salt: string) {
  let h = `${salt}:${pin}`;
  for (let i = 0; i < 2000; i++) h = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, h);
  return `${salt}$${h}`;
}

type Status = 'loading' | 'signedOut' | 'locked' | 'signedIn';

interface AuthState {
  status: Status;
  me: Me | null;
  biometricReady: boolean;
  biometricOn: boolean;
  signIn: (email: string, password: string) => Promise<void>;
  unlockWithPin: (pin: string) => Promise<void>;
  unlockWithBiometric: () => Promise<boolean>;
  signOut: () => Promise<void>;
  reloadMe: () => Promise<Me | null>;
  setBiometric: (on: boolean) => Promise<void>;
  rememberPin: (pin?: string) => Promise<void>;
}

const Ctx = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [status, setStatus] = useState<Status>('loading');
  const [me, setMe] = useState<Me | null>(null);
  const qc = useQueryClient();
  const [biometricReady, setBiometricReady] = useState(false);
  const [biometricOn, setBiometricOn] = useState(false);
  const refreshToken = useRef<string | null>(null);

  const saveTokens = useCallback(async (t: Tokens) => {
    refreshToken.current = t.refreshToken;
    setAccessToken(t.accessToken);
    await secureStore.set(KEY_REFRESH, t.refreshToken);
    await secureStore.set(KEY_HAS_PIN, t.hasPin ? '1' : '0');
  }, []);

  /** The session ended (signed out elsewhere, account disabled): wipe it and the saved screens. Waiting changes stay for the next sign-in. */
  const clearSession = useCallback(async () => {
    refreshToken.current = null;
    setAccessToken(null);
    setMe(null);
    await secureStore.remove(KEY_REFRESH);
    await secureStore.remove(KEY_HAS_PIN);
    await secureStore.remove(KEY_PIN_HASH);
    await AsyncStorage.removeItem(KEY_ME).catch(() => null);
    await clearOffline(qc, { keepOutbox: true });
    setStatus('signedOut');
  }, [qc]);

  const applyMe = useCallback(
    (data: Me) => {
      const lang = (data.settings.language ?? 'en') as Lang;
      setLang(lang);
      setCalendar(data.settings.calendar ?? 'gregorian');
      const b: any = data.bank;
      setVocabulary(b ? { admin: b.adminLabel ?? 'Bank Admin', org: b.orgWord ?? 'bank', orgType: b.orgType ?? 'bank' } : null);
      setMe(data);
      void startOffline(data.user.id, qc);
      return lang;
    },
    [qc],
  );

  const reloadMe = useCallback(async () => {
    const res = await api<{ data: Me }>('/me');
    const lang = applyMe(res.data);
    void secureStore.set(KEY_LANG, lang);
    void AsyncStorage.setItem(KEY_ME, JSON.stringify(res.data)).catch(() => null);
    return res.data;
  }, [applyMe]);

  /** Offline: open with the profile saved at the last sign-in. */
  const loadSavedMe = useCallback(async () => {
    try {
      const raw = await AsyncStorage.getItem(KEY_ME);
      if (!raw) return false;
      applyMe(JSON.parse(raw));
      return true;
    } catch {
      return false;
    }
  }, [applyMe]);

  /** Swap the stored refresh token for a new pair. 'offline' keeps the session for later. */
  const tryRefresh = useCallback(async (): Promise<'ok' | 'offline' | 'ended'> => {
    const token = refreshToken.current;
    if (!token) return 'ended';
    try {
      const res = await api<{ data: Tokens }>('/auth/refresh', { body: { refreshToken: token } });
      await saveTokens(res.data);
      return 'ok';
    } catch (e) {
      if (isNetwork(e) || (e instanceof ApiError && e.status >= 500)) return 'offline';
      await clearSession();
      return 'ended';
    }
  }, [saveTokens, clearSession]);
  const refresh = useCallback(async () => ((await tryRefresh()) === 'ok' ? getAccessToken() : null), [tryRefresh]);

  /** Signed in or unlocked: online with a fresh profile, or offline with the saved one. */
  const enter = useCallback(
    async (r: 'ok' | 'offline' | 'ended') => {
      if (r === 'ended') return false;
      const ok = r === 'ok' ? await reloadMe().then(() => true, loadSavedMe) : await loadSavedMe();
      if (ok) setStatus('signedIn');
      return ok;
    },
    [reloadMe, loadSavedMe],
  );

  useEffect(() => {
    setRefreshHandler(refresh);
    return () => setRefreshHandler(null);
  }, [refresh]);

  // On start: no stored session -> sign in; PIN set -> lock screen; otherwise refresh silently.
  useEffect(() => {
    (async () => {
      if (Platform.OS !== 'web') {
        const hw = await LocalAuthentication.hasHardwareAsync().catch(() => false);
        const enrolled = await LocalAuthentication.isEnrolledAsync().catch(() => false);
        setBiometricReady(hw && enrolled);
        setBiometricOn((await secureStore.get(KEY_BIOMETRIC)) === '1');
      }
      const savedLang = await secureStore.get(KEY_LANG);
      if (savedLang === 'am') setLang('am');
      const stored = await secureStore.get(KEY_REFRESH);
      if (!stored) return setStatus('signedOut');
      refreshToken.current = stored;
      if ((await secureStore.get(KEY_HAS_PIN)) === '1') return setStatus('locked');
      const r = await tryRefresh();
      if (r === 'ended') return;
      if (!(await enter(r))) setStatus('signedOut');
    })();
  }, []);

  const signIn = useCallback(
    async (email: string, password: string) => {
      const res = await api<{ data: Tokens }>('/auth/login', { body: { email, password } });
      await saveTokens(res.data);
      await reloadMe();
      setStatus('signedIn');
    },
    [saveTokens, reloadMe],
  );

  const unlockWithPin = useCallback(
    async (pin: string) => {
      let res: { data: Tokens };
      try {
        res = await api<{ data: Tokens }>('/auth/pin-login', { body: { refreshToken: refreshToken.current, pin } });
      } catch (err) {
        if (isNetwork(err)) return unlockOffline(pin);
        // Session over or PIN switched off: go back to the password screen.
        if (/password|session/i.test((err as Error).message)) await clearSession();
        throw err;
      }
      await saveTokens(res.data);
      await secureStore.set(KEY_PIN_HASH, await pinHash(pin, Crypto.randomUUID()));
      await secureStore.set(KEY_PIN_FAILS, '0');
      await reloadMe();
      setStatus('signedIn');
    },
    [saveTokens, reloadMe, clearSession],
  );

  /** No connection: check the PIN on the phone and open the saved screens. Five wrong tries need the internet. */
  async function unlockOffline(pin: string) {
    const saved = await secureStore.get(KEY_PIN_HASH);
    if (!saved) throw new ApiError(0, 'NETWORK', 'No connection. Connect to the internet once to unlock with your PIN.');
    if ((await pinHash(pin, saved.split('$')[0])) !== saved) {
      const fails = Number((await secureStore.get(KEY_PIN_FAILS)) ?? '0') + 1;
      await secureStore.set(KEY_PIN_FAILS, String(fails));
      if (fails >= 5) {
        await secureStore.remove(KEY_PIN_HASH);
        throw new ApiError(401, 'UNAUTHORIZED', 'Too many wrong PINs. Connect to the internet to unlock.');
      }
      throw new ApiError(401, 'UNAUTHORIZED', 'Wrong PIN');
    }
    await secureStore.set(KEY_PIN_FAILS, '0');
    if (!(await loadSavedMe())) throw new ApiError(0, 'NETWORK', 'No connection. Connect to the internet to unlock.');
    setStatus('signedIn');
  }

  const unlockWithBiometric = useCallback(async () => {
    const result = await LocalAuthentication.authenticateAsync({ promptMessage: 'Unlock Bank Leadership', fallbackLabel: 'Use PIN' });
    if (!result.success) return false;
    const r = await tryRefresh();
    if (r === 'ended') return false;
    if (!(await enter(r))) return false;
    return true;
  }, [refresh, reloadMe]);

  const signOut = useCallback(async () => {
    await unregisterPush();
    const token = refreshToken.current;
    if (token) await api('/auth/logout', { body: { refreshToken: token } }).catch(() => null);
    await clearOffline(qc); // signing out also drops changes not sent yet (the app warns first)
    await clearSession();
  }, [clearSession, qc]);

  const setBiometric = useCallback(async (on: boolean) => {
    await secureStore.set(KEY_BIOMETRIC, on ? '1' : '0');
    setBiometricOn(on);
  }, []);

  const rememberPin = useCallback(async (pin?: string) => {
    await secureStore.set(KEY_HAS_PIN, '1');
    if (pin) {
      await secureStore.set(KEY_PIN_HASH, await pinHash(pin, Crypto.randomUUID()));
      await secureStore.set(KEY_PIN_FAILS, '0');
    }
  }, []);

  const value = useMemo(
    () => ({ status, me, biometricReady, biometricOn, signIn, unlockWithPin, unlockWithBiometric, signOut, reloadMe, setBiometric, rememberPin }),
    [status, me, biometricReady, biometricOn, signIn, unlockWithPin, unlockWithBiometric, signOut, reloadMe, setBiometric, rememberPin],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useAuth outside AuthProvider');
  return ctx;
}
