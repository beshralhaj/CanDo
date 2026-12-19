import { bytesToHex, randomKey, unwrapKey, wrapKey } from './crypto';
import { AccountError, type SupabaseClient } from './supabaseClient';

/**
 * The account's data key lives on the server only wrapped (encrypted) with the key derived from the
 * password. `keyId` changes when the key is replaced (after a forgotten-password reset), which tells
 * other devices to sign in again. No Expo imports: tested in Node.
 */
export interface DataKey {
  key: Uint8Array;
  keyId: string;
}

interface KeyRow {
  key_id: string;
  wrapped_key: string;
}

const newKeyId = () => bytesToHex(randomKey()).slice(0, 16);

export async function serverKeyId(client: SupabaseClient): Promise<string | null> {
  const rows = await client.rest<KeyRow[]>('sync_keys?select=key_id');
  return rows[0]?.key_id ?? null;
}

/** After sign-in / sign-up: unlock the account's data key, creating it on first use. */
export async function unlockDataKey(client: SupabaseClient, kek: Uint8Array, userId: string): Promise<DataKey> {
  const rows = await client.rest<KeyRow[]>('sync_keys?select=key_id,wrapped_key');
  const row = rows[0];
  if (row) {
    try {
      return { key: unwrapKey(kek, row.wrapped_key, row.key_id), keyId: row.key_id };
    } catch {
      throw new AccountError('This password can’t unlock your synced data. If you reset your password, use “Forgot password” to start fresh.', 'key_locked');
    }
  }
  const dk = { key: randomKey(), keyId: newKeyId() };
  await client.rest('sync_keys', {
    method: 'POST',
    body: { user_id: userId, key_id: dk.keyId, wrapped_key: wrapKey(kek, dk.key, dk.keyId) },
    prefer: 'return=minimal',
  });
  return dk;
}

/** Password changed while signed in: same data key, wrapped with the new password. */
export async function rewrapDataKey(client: SupabaseClient, kek: Uint8Array, dk: DataKey, userId: string): Promise<void> {
  await client.rest(`sync_keys?user_id=eq.${userId}`, { method: 'PATCH', body: { wrapped_key: wrapKey(kek, dk.key, dk.keyId) }, prefer: 'return=minimal' });
}

/**
 * Forgotten password: the old data can't be decrypted any more, so delete it from the server and
 * start a new key. Every device keeps its own tasks and uploads them again after signing in.
 */
export async function replaceDataKey(client: SupabaseClient, kek: Uint8Array, userId: string): Promise<DataKey> {
  const dk = { key: randomKey(), keyId: newKeyId() };
  await client.rest(`sync_files?user_id=eq.${userId}`, { method: 'DELETE', prefer: 'return=minimal' });
  await client.rest('sync_keys?on_conflict=user_id', {
    method: 'POST',
    body: { user_id: userId, key_id: dk.keyId, wrapped_key: wrapKey(kek, dk.key, dk.keyId) },
    prefer: 'resolution=merge-duplicates,return=minimal',
  });
  return dk;
}
