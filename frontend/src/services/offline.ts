import { useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import NetInfo from '@react-native-community/netinfo';
import { onlineManager, type QueryClient } from '@tanstack/react-query';
import { createAsyncStoragePersister } from '@tanstack/query-async-storage-persister';
import { api, API_URL, ApiError } from '../models/api';

// Working without internet.
// 1. What the person last saw (Today, tasks, notes, visits…) is kept on the phone, so screens open offline.
//    Mail, staff records, VIPs and admin screens are never kept. Everything is wiped at sign-out.
// 2. Changes made offline (new task, task done, note, appointment, visit answers) wait in an outbox
//    and are sent in order when the connection returns. Each carries a key, so the server makes it once.

// ---------- Saved screens ----------

const KEEP = new Set([
  'today',
  'tasks',
  'task',
  'appointments',
  'appointment',
  'notes',
  'note',
  'directives',
  'directive',
  'reports-due',
  'report-schedules',
  'contacts',
  'visits',
  'visit',
  'checklist',
  'customers',
  'findings',
  'finding',
  'watchlist',
  'dashboard',
  'branch',
  'units',
  'assignees',
  'my',
  'notifications',
  'letters',
  'letter',
]);
export const CACHE_KEY = 'blp.cache';
export const persister = createAsyncStoragePersister({ storage: AsyncStorage, key: CACHE_KEY, throttleTime: 2000 });
export const persistOptions = {
  persister,
  maxAge: 7 * 24 * 3600_000,
  buster: 'v1',
  dehydrateOptions: { shouldDehydrateQuery: (q: any) => q.state.status === 'success' && KEEP.has(String(q.queryKey[0])) },
};

// ---------- Online or not ----------

// "Is the internet there?" is checked against our own server, not Google (bank networks may block Google).
NetInfo.configure({
  reachabilityUrl: `${API_URL}/api/health`,
  reachabilityTest: async (res) => res.status === 200,
  reachabilityShortTimeout: 5_000,
  reachabilityLongTimeout: 60_000,
  reachabilityRequestTimeout: 10_000,
});

let online = true;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
/** Our own requests tell us too: a failed one means offline, a good one means online again. */
function markOnline(now: boolean) {
  if (now === online) return;
  online = now;
  onlineManager.setOnline(now);
  emit();
  if (now) void flushOutbox();
}
const isNetworkError = (e: unknown) => e instanceof ApiError && e.status === 0;

onlineManager.setEventListener((setOnline) =>
  NetInfo.addEventListener((s) => {
    const now = s.isConnected !== false && s.isInternetReachable !== false;
    setOnline(now);
    markOnline(now);
  }),
);

// ---------- Outbox ----------

export type Pending = { key: string; method: string; path: string; body?: unknown; label: string; at: string; error?: string };
let outbox: Pending[] = [];
let owner: string | null = null; // the signed-in person's id: their outbox only
let client: QueryClient | null = null;
let flushing = false;
const storeKey = () => `blp.outbox.${owner}`;
const save = () => (owner ? AsyncStorage.setItem(storeKey(), JSON.stringify(outbox)).catch(() => null) : null);
const set = (next: Pending[]) => {
  outbox = next;
  void save();
  emit();
};

/** Called after sign-in: load this person's waiting changes and try to send them. */
export async function startOffline(userId: string, qc: QueryClient) {
  client = qc;
  if (owner === userId) return;
  owner = userId;
  try {
    outbox = JSON.parse((await AsyncStorage.getItem(storeKey())) ?? '[]');
  } catch {
    outbox = [];
  }
  emit();
  void flushOutbox();
}

/** At sign-out: forget saved screens and this person's waiting changes on this phone. */
export async function clearOffline(qc: QueryClient, opts: { keepOutbox?: boolean } = {}) {
  qc.clear();
  await persister.removeClient();
  if (owner && !opts.keepOutbox) await AsyncStorage.removeItem(storeKey()).catch(() => null);
  owner = null;
  outbox = [];
  emit();
}

const newKey = () => `m${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
/** Network trouble or a busy server: keep the change and try later. Anything else is a real answer. */
const retryLater = (e: unknown) => e instanceof ApiError && (e.status === 0 || e.status === 409 || e.status === 429 || e.status >= 500);

/**
 * Save a change now, or keep it for later when there is no connection.
 * Returns the server's answer, or `{ queued: true }` when it will be sent later.
 */
export async function sendOrQueue<T = any>(path: string, opts: { method?: string; body?: unknown }, label: string): Promise<T | { queued: true }> {
  const item: Pending = { key: newKey(), method: opts.method ?? 'POST', path, body: opts.body, label, at: new Date().toISOString() };
  if (!onlineManager.isOnline() || outbox.length) {
    // Offline, or older changes still waiting: keep the order.
    set([...outbox, item]);
    void flushOutbox();
    return { queued: true };
  }
  try {
    return await api<T>(path, { method: item.method, body: item.body, headers: { 'Idempotency-Key': item.key } });
  } catch (e) {
    if (isNetworkError(e)) markOnline(false);
    if (!retryLater(e)) throw e;
    set([...outbox, item]);
    return { queued: true };
  }
}
export const isQueued = (r: unknown): r is { queued: true } => !!r && typeof r === 'object' && (r as any).queued === true;

/** Send waiting changes in order. Stops at the first one that cannot go yet. */
export async function flushOutbox(): Promise<void> {
  if (flushing || !owner || !outbox.length) return;
  flushing = true;
  let sent = 0;
  try {
    for (const item of [...outbox]) {
      if (item.error) continue; // refused by the server: waits for the person to decide
      try {
        await api(item.path, { method: item.method, body: item.body, headers: { 'Idempotency-Key': item.key } });
        set(outbox.filter((x) => x.key !== item.key));
        sent++;
        markOnline(true);
      } catch (e) {
        if (isNetworkError(e)) markOnline(false);
        if (retryLater(e)) break;
        set(outbox.map((x) => (x.key === item.key ? { ...x, error: (e as Error).message } : x)));
      }
    }
  } finally {
    flushing = false;
    if (sent) void client?.invalidateQueries();
  }
}

/** Try a refused change again (after the reason is fixed), or drop it. */
export function retryPending(key: string) {
  set(outbox.map((x) => (x.key === key ? { ...x, error: undefined } : x)));
  void flushOutbox();
}
export function discardPending(key: string) {
  set(outbox.filter((x) => x.key !== key));
}

/** Waiting changes and whether the phone is online; re-renders when either changes. */
export function useOffline() {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => snapshot(),
    () => snapshot(),
  );
}
let last: { online: boolean; pending: Pending[] } = { online, pending: outbox };
function snapshot() {
  if (last.online !== online || last.pending !== outbox) last = { online, pending: outbox };
  return last;
}

// Also try when the app comes back to the front, and every 30 seconds while something waits.
AppState.addEventListener('change', (s) => {
  if (s === 'active') void flushOutbox();
});
// Every 30 seconds: send what waits, and when we think we are offline, check whether the server answers again.
setInterval(() => {
  if (!online) {
    fetch(`${API_URL}/api/health`)
      .then((r) => markOnline(r.ok))
      .catch(() => null);
  } else if (outbox.some((x) => !x.error)) void flushOutbox();
}, 30_000);
