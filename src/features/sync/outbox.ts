import type { SQLiteDatabase } from '@/db/database';
import { SYNCED_TABLES, type SyncedTable } from '@/db/schema';

/**
 * The sync outbox. SQLite triggers (migration 5) record one pending entry per changed record;
 * a future sync engine reads a batch, sends it, and marks it synced. CanDo has no server today,
 * so this only keeps the change set ready (and its size visible in Settings → Backup).
 */
export interface OutboxChange {
  seq: number;
  table: SyncedTable;
  entityId: string;
  op: 'upsert' | 'delete';
  changedAt: number;
  /** Current row for upserts (null for deletes, or if the row vanished since). */
  row: Record<string, unknown> | null;
}

const isSynced = (t: string): t is SyncedTable => (SYNCED_TABLES as readonly string[]).includes(t);

export async function pendingChangeCount(db: SQLiteDatabase): Promise<number> {
  return (await db.getFirstAsync<{ n: number }>('SELECT COUNT(*) AS n FROM sync_outbox WHERE synced_at IS NULL'))?.n ?? 0;
}

/** Oldest pending changes first, each with the current row snapshot. */
export async function readOutboxBatch(db: SQLiteDatabase, limit = 200): Promise<OutboxChange[]> {
  const rows = await db.getAllAsync<{ id: number; entity_type: string; entity_id: string; op: 'upsert' | 'delete'; created_at: number }>(
    'SELECT id, entity_type, entity_id, op, created_at FROM sync_outbox WHERE synced_at IS NULL ORDER BY id LIMIT ?',
    limit,
  );
  const out: OutboxChange[] = [];
  for (const r of rows) {
    if (!isSynced(r.entity_type)) continue;
    let row: Record<string, unknown> | null = null;
    if (r.op === 'upsert') {
      if (r.entity_type === 'task_tags') {
        const [taskId, tagId] = r.entity_id.split(':');
        row = await db.getFirstAsync('SELECT * FROM task_tags WHERE task_id = ? AND tag_id = ?', taskId, tagId);
      } else {
        // Table name comes from the SYNCED_TABLES allow-list above, never from user input.
        row = await db.getFirstAsync(`SELECT * FROM ${r.entity_type} WHERE id = ?`, r.entity_id);
      }
    }
    out.push({ seq: r.id, table: r.entity_type, entityId: r.entity_id, op: r.op, changedAt: r.created_at, row });
  }
  return out;
}

/** Marks a sent batch as synced (entries changed again meanwhile were replaced, so they stay pending). */
export async function markSynced(db: SQLiteDatabase, seqs: number[], at = Date.now()): Promise<void> {
  for (let i = 0; i < seqs.length; i += 500) {
    const chunk = seqs.slice(i, i + 500);
    await db.runAsync(`UPDATE sync_outbox SET synced_at = ? WHERE id IN (${chunk.map(() => '?').join(', ')})`, at, ...chunk);
  }
}

/** Drops synced history older than `keepMs` (default 30 days). */
export async function pruneOutbox(db: SQLiteDatabase, keepMs = 30 * 86400000): Promise<void> {
  await db.runAsync('DELETE FROM sync_outbox WHERE synced_at IS NOT NULL AND synced_at < ?', Date.now() - keepMs);
}
