import type { SQLiteDatabase } from '@/db/database';
import { SYNCED_TABLES, type SyncedTable } from '@/db/schema';

/**
 * Device snapshots for sync. Each device keeps one copy (encrypted, in the user's CanDo account) holding
 * every synced row plus recent deletions ("tombstones", from the sync outbox). Merging is per row:
 * a row missing here is added; a row present on both sides keeps the newer `updated_at`; a tombstone
 * removes a row that wasn't edited after the deletion. Merging is order-independent, so any number
 * of devices converge. Attachments and voice notes are files on the phone and stay local.
 */
export const SNAPSHOT_FORMAT = 'cando-sync';
export const SNAPSHOT_VERSION = 1;

const LOCAL_ONLY: SyncedTable[] = ['attachments', 'audio_recordings'];
export const SNAPSHOT_TABLES = SYNCED_TABLES.filter((t) => !LOCAL_ONLY.includes(t));

type Row = Record<string, unknown>;

export interface Tombstone {
  table: SyncedTable;
  /** Row id, or "taskId:tagId" for task_tags. */
  id: string;
  at: number;
}

export interface Snapshot {
  format: typeof SNAPSHOT_FORMAT;
  version: number;
  deviceId: string;
  createdAt: number;
  tables: Partial<Record<SyncedTable, Row[]>>;
  tombstones: Tombstone[];
}

export interface MergeResult {
  added: number;
  updated: number;
  deleted: number;
}

const isTable = (t: unknown): t is SyncedTable => typeof t === 'string' && (SNAPSHOT_TABLES as readonly string[]).includes(t);

export async function buildSnapshot(db: SQLiteDatabase, deviceId: string, at = Date.now()): Promise<Snapshot> {
  const tables: Snapshot['tables'] = {};
  for (const t of SNAPSHOT_TABLES) {
    // Table names come from the fixed SNAPSHOT_TABLES list.
    tables[t] = await db.getAllAsync<Row>(`SELECT * FROM ${t}`);
  }
  const dels = await db.getAllAsync<{ entity_type: string; entity_id: string; created_at: number }>(
    "SELECT entity_type, entity_id, MAX(created_at) AS created_at FROM sync_outbox WHERE op = 'delete' GROUP BY entity_type, entity_id",
  );
  const tombstones = dels.filter((d) => isTable(d.entity_type)).map((d) => ({ table: d.entity_type as SyncedTable, id: d.entity_id, at: d.created_at }));
  return { format: SNAPSHOT_FORMAT, version: SNAPSHOT_VERSION, deviceId, createdAt: at, tables, tombstones };
}

export function parseSnapshot(text: string): Snapshot {
  const s = JSON.parse(text) as Partial<Snapshot>;
  if (s.format !== SNAPSHOT_FORMAT || typeof s.deviceId !== 'string' || typeof s.tables !== 'object' || s.tables === null) {
    throw new Error('Not a CanDo sync file.');
  }
  if ((s.version ?? 0) > SNAPSHOT_VERSION) throw new Error('This sync file comes from a newer CanDo. Update the app on this device.');
  return {
    format: SNAPSHOT_FORMAT,
    version: s.version ?? 1,
    deviceId: s.deviceId,
    createdAt: s.createdAt ?? 0,
    tables: s.tables,
    tombstones: s.tombstones ?? [],
  };
}

const bindable = (v: unknown): string | number | null => {
  if (v === null || v === undefined) return null;
  if (typeof v === 'number' || typeof v === 'string') return v;
  if (typeof v === 'boolean') return v ? 1 : 0;
  return JSON.stringify(v);
};
const stamp = (v: unknown): number => (typeof v === 'number' ? v : 0);

/** Merges other devices' snapshots into this database. Upserts from every file first, then tombstones. */
export async function mergeSnapshots(db: SQLiteDatabase, snapshots: Snapshot[]): Promise<MergeResult> {
  const result: MergeResult = { added: 0, updated: 0, deleted: 0 };
  const columns = new Map<SyncedTable, { names: Set<string>; hasUpdated: boolean }>();
  for (const t of SNAPSHOT_TABLES) {
    const info = await db.getAllAsync<{ name: string }>(`PRAGMA table_info(${t})`);
    const names = new Set(info.map((c) => c.name));
    columns.set(t, { names, hasUpdated: names.has('updated_at') });
  }
  const before = (await db.getFirstAsync<{ m: number | null }>('SELECT MAX(id) AS m FROM sync_outbox'))?.m ?? 0;
  // Triggers replace a row's pending outbox entry when the merge touches it; keep the originals to put back.
  const pending = await db.getAllAsync<{ id: number; entity_type: string; entity_id: string; op: string; created_at: number }>(
    'SELECT id, entity_type, entity_id, op, created_at FROM sync_outbox WHERE synced_at IS NULL',
  );
  // This device's own deletions also apply, so an older copy from another device can't bring a deleted row back.
  const local = (await buildSnapshot(db, '')).tombstones;

  await db.withTransactionAsync(async () => {
    // Rows can arrive before the rows they point to (a subtask before its parent): check keys at commit.
    await db.execAsync('PRAGMA defer_foreign_keys = ON');
    for (const table of SNAPSHOT_TABLES) {
      const meta = columns.get(table);
      if (!meta) continue;
      for (const snap of snapshots) {
        for (const remote of snap.tables[table] ?? []) {
          const keys = Object.keys(remote).filter((k) => meta.names.has(k));
          if (table === 'task_tags') {
            const r = await db.runAsync('INSERT OR IGNORE INTO task_tags (task_id, tag_id) VALUES (?, ?)', bindable(remote.task_id), bindable(remote.tag_id));
            result.added += r.changes;
            continue;
          }
          if (!keys.includes('id')) continue;
          const local = await db.getFirstAsync<{ updated_at?: number | null }>(
            `SELECT ${meta.hasUpdated ? 'updated_at' : 'id'} AS updated_at FROM ${table} WHERE id = ?`,
            bindable(remote.id),
          );
          if (!local) {
            await db.runAsync(`INSERT INTO ${table} (${keys.join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`, ...keys.map((k) => bindable(remote[k])));
            result.added += 1;
          } else if (meta.hasUpdated && stamp(remote.updated_at) > stamp(local.updated_at)) {
            const set = keys.filter((k) => k !== 'id');
            await db.runAsync(
              `UPDATE ${table} SET ${set.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`,
              ...set.map((k) => bindable(remote[k])),
              bindable(remote.id),
            );
            result.updated += 1;
          }
        }
      }
    }
    for (const tombs of [...snapshots.map((x) => x.tombstones), local]) {
      for (const tomb of tombs) {
        if (!isTable(tomb.table)) continue;
        if (tomb.table === 'task_tags') {
          const [taskId, tagId] = tomb.id.split(':');
          result.deleted += (await db.runAsync('DELETE FROM task_tags WHERE task_id = ? AND tag_id = ?', taskId, tagId)).changes;
          continue;
        }
        const hasUpdated = columns.get(tomb.table)?.hasUpdated ?? false;
        const r = hasUpdated
          ? await db.runAsync(`DELETE FROM ${tomb.table} WHERE id = ? AND COALESCE(updated_at, 0) <= ?`, tomb.id, tomb.at)
          : await db.runAsync(`DELETE FROM ${tomb.table} WHERE id = ?`, tomb.id);
        result.deleted += r.changes;
      }
    }
    // Changes made by the merge itself aren't local edits: don't send them back out.
    await db.runAsync('DELETE FROM sync_outbox WHERE id > ? AND synced_at IS NULL', before);
    for (const p of pending) {
      await db.runAsync(
        'INSERT OR IGNORE INTO sync_outbox (id, entity_type, entity_id, op, created_at) VALUES (?, ?, ?, ?, ?)',
        p.id,
        p.entity_type,
        p.entity_id,
        p.op,
        p.created_at,
      );
    }
  });
  return result;
}
