import { newId, type SQLiteDatabase } from '@/db/database';
import { getPreference, setPreference } from '@/db/preferences';
import { googleAccount, googleFetch } from '@/features/google/googleAuth';

import { pruneOutbox } from './outbox';
import { buildSnapshot, mergeSnapshots, parseSnapshot, type MergeResult } from './snapshot';

/**
 * Sync across devices through the user's own Google Drive, in the hidden app folder (appDataFolder):
 * only CanDo can read it, it doesn't show up in the user's Drive, and no CanDo server is involved.
 * Each device writes one file, cando-device-<id>.json; every sync merges the other devices' files.
 */
const FILES = 'https://www.googleapis.com/drive/v3/files';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files';
const PREFIX = 'cando-device-';

interface DriveFile {
  id: string;
  name: string;
  modifiedTime: string;
}

export interface SyncResult extends MergeResult {
  devices: number;
  pushed: boolean;
}

export function deviceId(): string {
  let id = getPreference('syncDeviceId');
  if (!id) {
    id = newId();
    setPreference('syncDeviceId', id);
  }
  return id;
}

async function listFiles(): Promise<DriveFile[]> {
  const q = new URLSearchParams({
    spaces: 'appDataFolder',
    q: `name contains '${PREFIX}' and trashed = false`,
    fields: 'files(id,name,modifiedTime)',
    pageSize: '100',
  });
  const res = await googleFetch(`${FILES}?${q.toString()}`);
  return ((await res.json()) as { files?: DriveFile[] }).files ?? [];
}

async function download(id: string): Promise<string> {
  return (await googleFetch(`${FILES}/${id}?alt=media`)).text();
}

async function upload(existing: DriveFile | undefined, name: string, body: string): Promise<void> {
  if (existing) {
    await googleFetch(`${UPLOAD}/${existing.id}?uploadType=media`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body });
    return;
  }
  const boundary = `cando${Date.now()}`;
  const multipart =
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify({ name, parents: ['appDataFolder'] })}\r\n` +
    `--${boundary}\r\nContent-Type: application/json\r\n\r\n${body}\r\n--${boundary}--`;
  await googleFetch(`${UPLOAD}?uploadType=multipart`, {
    method: 'POST',
    headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
    body: multipart,
  });
}

let running: Promise<SyncResult> | null = null;

/** Pull and merge other devices' changes, then upload this device's snapshot if anything changed. One at a time. */
export function syncNow(db: SQLiteDatabase): Promise<SyncResult> {
  running ??= run(db).finally(() => {
    running = null;
  });
  return running;
}

async function run(db: SQLiteDatabase): Promise<SyncResult> {
  if (!googleAccount()) throw new Error('Sign in with Google first.');
  const me = deviceId();
  const ownName = `${PREFIX}${me}.json`;
  const files = await listFiles();
  const seen = getPreference('syncSeen');
  const changed = files.filter((f) => f.name !== ownName && seen[f.id] !== f.modifiedTime);

  const snapshots = [];
  for (const f of changed) {
    try {
      snapshots.push(parseSnapshot(await download(f.id)));
    } catch {
      // A damaged or newer-format file shouldn't block syncing with the others.
    }
  }
  const merged = snapshots.length > 0 ? await mergeSnapshots(db, snapshots) : { added: 0, updated: 0, deleted: 0 };

  const own = files.find((f) => f.name === ownName);
  const pendingTop = (await db.getFirstAsync<{ m: number | null }>('SELECT MAX(id) AS m FROM sync_outbox WHERE synced_at IS NULL'))?.m ?? null;
  const mergedAny = merged.added + merged.updated + merged.deleted > 0;
  const pushed = !own || pendingTop !== null || mergedAny;
  if (pushed) {
    const snap = await buildSnapshot(db, me);
    await upload(own, ownName, JSON.stringify(snap));
    if (pendingTop !== null) await db.runAsync('UPDATE sync_outbox SET synced_at = ? WHERE synced_at IS NULL AND id <= ?', Date.now(), pendingTop);
    await pruneOutbox(db);
  }
  setPreference('syncSeen', Object.fromEntries(files.filter((f) => f.name !== ownName).map((f) => [f.id, f.modifiedTime])));
  setPreference('lastSyncAt', Date.now());
  return { ...merged, devices: files.filter((f) => f.name !== ownName).length + 1, pushed };
}

/** Deletes every CanDo file from the Drive app folder (this device's and others'). */
export async function deleteCloudData(): Promise<number> {
  const files = await listFiles();
  for (const f of files) await googleFetch(`${FILES}/${f.id}`, { method: 'DELETE' });
  setPreference('syncSeen', {});
  return files.length;
}
