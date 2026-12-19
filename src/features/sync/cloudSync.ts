import type { SQLiteDatabase } from '@/db/database';
import { openText, sealText } from '@/features/account/crypto';
import { AccountError, type SupabaseClient } from '@/features/account/supabaseClient';
import type { DataKey } from '@/features/account/keys';

import { pruneOutbox } from './outbox';
import { buildSnapshot, mergeSnapshots, parseSnapshot, type MergeResult } from './snapshot';

/**
 * Sync across devices through a CanDo account. Each device keeps one row in `sync_files` holding its
 * snapshot, compressed and encrypted on the phone; every sync merges the other devices' rows.
 * The server only ever sees encrypted data. No Expo imports: the Node checks run it end to end.
 */
export interface SyncResult extends MergeResult {
  devices: number;
  pushed: boolean;
}

export interface CloudSyncContext {
  client: SupabaseClient;
  userId: string;
  deviceId: string;
  dataKey: DataKey;
  /** device_id → updated_at of the copies already merged. */
  seen: Record<string, string>;
}

interface FileRow {
  device_id: string;
  key_id: string;
  updated_at: string;
}

const aad = (userId: string, deviceId: string) => `cando-sync:${userId}:${deviceId}`;

export async function runCloudSync(db: SQLiteDatabase, ctx: CloudSyncContext): Promise<SyncResult & { seen: Record<string, string> }> {
  const { client, userId, deviceId, dataKey } = ctx;
  const files = await client.rest<FileRow[]>('sync_files?select=device_id,key_id,updated_at');
  const keyRow = await client.rest<{ key_id: string }[]>('sync_keys?select=key_id');
  if (keyRow[0] && keyRow[0].key_id !== dataKey.keyId) {
    throw new AccountError('Your password was reset on another device. Sign in again with the new password.', 'key_changed');
  }
  const current = files.filter((f) => f.key_id === dataKey.keyId);
  const others = current.filter((f) => f.device_id !== deviceId);
  const changed = others.filter((f) => ctx.seen[f.device_id] !== f.updated_at);

  const snapshots = [];
  for (const f of changed) {
    try {
      const rows = await client.rest<{ data: string }[]>(`sync_files?select=data&device_id=eq.${encodeURIComponent(f.device_id)}`);
      if (rows[0]) snapshots.push(parseSnapshot(openText(dataKey.key, rows[0].data, aad(userId, f.device_id))));
    } catch (e) {
      if (e instanceof AccountError) throw e;
      // A damaged or newer-format copy shouldn't block syncing with the others.
    }
  }
  const merged = snapshots.length > 0 ? await mergeSnapshots(db, snapshots) : { added: 0, updated: 0, deleted: 0 };

  const own = current.find((f) => f.device_id === deviceId);
  const pendingTop = (await db.getFirstAsync<{ m: number | null }>('SELECT MAX(id) AS m FROM sync_outbox WHERE synced_at IS NULL'))?.m ?? null;
  const pushed = !own || pendingTop !== null || merged.added + merged.updated + merged.deleted > 0;
  if (pushed) {
    const snap = await buildSnapshot(db, deviceId);
    await client.rest('sync_files?on_conflict=user_id,device_id', {
      method: 'POST',
      body: { user_id: userId, device_id: deviceId, key_id: dataKey.keyId, data: sealText(dataKey.key, JSON.stringify(snap), aad(userId, deviceId)) },
      prefer: 'resolution=merge-duplicates,return=minimal',
    });
    if (pendingTop !== null) await db.runAsync('UPDATE sync_outbox SET synced_at = ? WHERE synced_at IS NULL AND id <= ?', Date.now(), pendingTop);
    await pruneOutbox(db);
  }
  const seen = Object.fromEntries(others.map((f) => [f.device_id, f.updated_at]));
  return { ...merged, devices: others.length + 1, pushed, seen };
}
