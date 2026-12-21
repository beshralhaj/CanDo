import Constants from 'expo-constants';
import { getRandomBytes } from 'expo-crypto';
import * as SecureStore from '@/features/security/secureStore';
import { create } from 'zustand';

import { newId, type SQLiteDatabase } from '@/db/database';
import { getPreference, setPreference } from '@/db/preferences';
import { runCloudSync, type SyncResult } from '@/features/sync/cloudSync';

import { bytesToHex, deriveKeys, hexToBytes, normalizeEmail, setRandomSource } from './crypto';
import { replaceDataKey, rewrapDataKey, unlockDataKey, type DataKey } from './keys';
import { AccountError, createSupabaseClient, type Session, type SupabaseClient } from './supabaseClient';

/**
 * CanDo accounts: sign in with email + password and sync across devices through a Supabase project
 * (free tier). Everything is encrypted on the phone first (crypto.ts). The session and the data key
 * live only in SecureStore; kv-store keeps just the email for display.
 *
 * The Supabase URL and anon key are public by design (row-level security protects the data) and go in
 * app.json → expo.extra.supabaseUrl / supabaseAnonKey. Until they're set, Settings shows setup steps.
 */
setRandomSource(getRandomBytes);

export const LINK_SCHEME = 'cando://account';
const SESSION_KEY = 'cando.account.session';
const DATA_KEY = 'cando.account.datakey';
const secureOpts = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };

function config(): { url: string; anonKey: string } | null {
  const extra = Constants.expoConfig?.extra as { supabaseUrl?: unknown; supabaseAnonKey?: unknown } | undefined;
  const url = extra?.supabaseUrl;
  const anonKey = extra?.supabaseAnonKey;
  return typeof url === 'string' && url.startsWith('https://') && typeof anonKey === 'string' && anonKey.length > 20 ? { url, anonKey } : null;
}

/** Whether this build has a sync server configured. */
export const accountAvailable = (): boolean => config() !== null;

let client: SupabaseClient | null = null;
function api(): SupabaseClient {
  const cfg = config();
  if (!cfg) throw new AccountError('Accounts aren’t set up in this build.');
  client ??= createSupabaseClient({
    ...cfg,
    store: {
      async load() {
        const raw = await SecureStore.getItemAsync(SESSION_KEY).catch(() => null);
        return raw ? (JSON.parse(raw) as Session) : null;
      },
      async save(s) {
        if (s) await SecureStore.setItemAsync(SESSION_KEY, JSON.stringify(s), secureOpts);
        else await SecureStore.deleteItemAsync(SESSION_KEY).catch(() => undefined);
        // A revoked session (signed out on the server) means signed out here too.
        if (!s && getPreference('accountEmail')) useAccount.getState().set(null);
      },
    },
  });
  return client;
}

interface AccountState {
  email: string | null;
  set: (email: string | null) => void;
}

export const useAccount = create<AccountState>((set) => ({
  email: getPreference('accountEmail'),
  set: (email) => {
    setPreference('accountEmail', email);
    set({ email });
  },
}));

async function saveDataKey(dk: DataKey | null): Promise<void> {
  if (dk) await SecureStore.setItemAsync(DATA_KEY, JSON.stringify({ key: bytesToHex(dk.key), keyId: dk.keyId }), secureOpts);
  else await SecureStore.deleteItemAsync(DATA_KEY).catch(() => undefined);
}

async function loadDataKey(): Promise<DataKey | null> {
  const raw = await SecureStore.getItemAsync(DATA_KEY).catch(() => null);
  if (!raw) return null;
  const j = JSON.parse(raw) as { key: string; keyId: string };
  return { key: hexToBytes(j.key), keyId: j.keyId };
}

function resetSyncState(): void {
  setPreference('syncSeen', {});
  setPreference('lastSyncAt', 0);
}

export function deviceId(): string {
  let id = getPreference('syncDeviceId');
  if (!id) {
    id = newId();
    setPreference('syncDeviceId', id);
  }
  return id;
}

async function finishSignIn(session: Session, kek: Uint8Array): Promise<void> {
  const dk = await unlockDataKey(api(), kek, session.userId);
  await saveDataKey(dk);
  resetSyncState();
  useAccount.getState().set(session.email);
}

export function validatePassword(password: string): string | null {
  if (password.length < 8) return 'Use at least 8 characters.';
  return null;
}

/** Returns 'confirm' when the server sent a confirmation email first. */
export async function signUp(email: string, password: string): Promise<'done' | 'confirm'> {
  const e = normalizeEmail(email);
  const keys = await deriveKeys(e, password);
  const session = await api().signUp(e, keys.authSecret, LINK_SCHEME);
  if (!session) return 'confirm';
  await finishSignIn(session, keys.kek);
  return 'done';
}

export async function signIn(email: string, password: string): Promise<void> {
  const e = normalizeEmail(email);
  const keys = await deriveKeys(e, password);
  const session = await api().signIn(e, keys.authSecret);
  try {
    await finishSignIn(session, keys.kek);
  } catch (err) {
    await api().signOut();
    throw err;
  }
}

/** Signs out on this device. Tasks stay on the phone. */
export async function signOut(): Promise<void> {
  await saveDataKey(null);
  resetSyncState();
  useAccount.getState().set(null);
  await api().signOut();
}

export async function changePassword(currentPassword: string, newPassword: string): Promise<void> {
  const email = useAccount.getState().email;
  const dk = await loadDataKey();
  if (!email || !dk) throw new AccountError('Sign in first.');
  const oldKeys = await deriveKeys(email, currentPassword);
  const session = await api().signIn(email, oldKeys.authSecret); // proves the current password
  const keys = await deriveKeys(email, newPassword);
  await rewrapDataKey(api(), keys.kek, dk, session.userId);
  await api().updatePassword(keys.authSecret);
}

export async function requestPasswordReset(email: string): Promise<void> {
  await api().requestPasswordReset(normalizeEmail(email), LINK_SCHEME);
}

/**
 * Finishes "Forgot password" from the emailed link. The old synced copy can't be decrypted without the
 * old password, so it's deleted and this device uploads its tasks again; other devices sign in again.
 */
export async function completePasswordReset(tokens: { accessToken: string; refreshToken: string }, newPassword: string): Promise<void> {
  const session = await api().sessionFromTokens(tokens.accessToken, tokens.refreshToken);
  const keys = await deriveKeys(session.email, newPassword);
  await api().updatePassword(keys.authSecret);
  const dk = await replaceDataKey(api(), keys.kek, session.userId);
  await saveDataKey(dk);
  resetSyncState();
  useAccount.getState().set(session.email);
}

/** Deletes the account and all its synced data from the server. Tasks stay on this phone. */
export async function deleteAccount(): Promise<void> {
  await api().rest('rpc/delete_account', { method: 'POST', body: {} });
  await signOut().catch(() => undefined);
}

let running: Promise<SyncResult> | null = null;

/** Pull and merge other devices' changes, then upload this device's copy if anything changed. One at a time. */
export function syncNow(db: SQLiteDatabase): Promise<SyncResult> {
  running ??= (async () => {
    const session = await api().currentSession();
    const dk = await loadDataKey();
    if (!session || !dk) throw new AccountError('Sign in first.', 'signed_out');
    try {
      const r = await runCloudSync(db, { client: api(), userId: session.userId, deviceId: deviceId(), dataKey: dk, seen: getPreference('syncSeen') });
      setPreference('syncSeen', r.seen);
      setPreference('lastSyncAt', Date.now());
      return r;
    } catch (e) {
      if (e instanceof AccountError && (e.code === 'key_changed' || e.code === 'signed_out')) await signOut().catch(() => undefined);
      throw e;
    }
  })().finally(() => {
    running = null;
  });
  return running;
}
