import { isFullTextSearchAvailable, type SQLiteDatabase } from '@/db/database';
import { LATEST_SCHEMA_VERSION } from '@/db/schema';

/**
 * Full JSON backup of the CanDo database. Every user table is exported row-by-row;
 * FTS shadow tables are skipped (rebuilt on restore). Preferences and API keys are NOT
 * included — keys never leave the device's secure store.
 */
export const BACKUP_FORMAT = 'cando-backup';
export const BACKUP_FORMAT_VERSION = 1;

export interface Backup {
  format: typeof BACKUP_FORMAT;
  formatVersion: number;
  schemaVersion: number;
  exportedAt: string;
  app: { name: 'CanDo' };
  tables: Record<string, Record<string, unknown>[]>;
}

/** Restore order respects foreign keys (parents first). Unknown tables are ignored. */
export const BACKUP_TABLES = [
  'folders',
  'lists',
  'sections',
  'tasks',
  'tags',
  'task_tags',
  'checklist_items',
  'comments',
  'activity_log',
  'templates',
  'attachments',
  'smart_lists',
  'matrix_views',
  'reminders',
  'habits',
  'habit_logs',
  'countdowns',
  'focus_sessions',
  'xp_events',
  'achievements',
  'calendar_subscriptions',
  'calendar_events',
  'ai_conversations',
  'ai_messages',
  'audio_recordings',
  'collaborators',
  'sync_outbox',
] as const;

async function tableColumns(db: SQLiteDatabase, table: string): Promise<string[]> {
  const rows = await db.getAllAsync<{ name: string }>(`PRAGMA table_info(${table})`);
  return rows.map((r) => r.name);
}

export async function createBackup(db: SQLiteDatabase): Promise<Backup> {
  const tables: Backup['tables'] = {};
  for (const table of BACKUP_TABLES) {
    // Tasks are self-referencing: parents before children keeps restores FK-clean.
    const order = table === 'tasks' ? ' ORDER BY parent_id IS NOT NULL, created_at' : '';
    tables[table] = await db.getAllAsync<Record<string, unknown>>(`SELECT * FROM ${table}${order}`);
  }
  return {
    format: BACKUP_FORMAT,
    formatVersion: BACKUP_FORMAT_VERSION,
    schemaVersion: LATEST_SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    app: { name: 'CanDo' },
    tables,
  };
}

export interface BackupSummary {
  exportedAt: string;
  tasks: number;
  lists: number;
  habits: number;
  totalRows: number;
}

/** Validates untrusted JSON. Throws a user-readable error when it is not a usable backup. */
export function parseBackup(text: string): Backup {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new Error('This file is not valid JSON.');
  }
  if (typeof value !== 'object' || value === null) throw new Error('This file is not a CanDo backup.');
  const v = value as Partial<Backup>;
  if (v.format !== BACKUP_FORMAT) throw new Error('This file is not a CanDo backup.');
  if (typeof v.formatVersion !== 'number' || v.formatVersion > BACKUP_FORMAT_VERSION) {
    throw new Error('This backup was made by a newer version of CanDo. Update the app first.');
  }
  if (typeof v.schemaVersion !== 'number' || v.schemaVersion > LATEST_SCHEMA_VERSION) {
    throw new Error('This backup uses a newer database version. Update the app first.');
  }
  if (typeof v.tables !== 'object' || v.tables === null) throw new Error('The backup has no data.');
  for (const [name, rows] of Object.entries(v.tables)) {
    if (!Array.isArray(rows) || rows.some((r) => typeof r !== 'object' || r === null || Array.isArray(r))) {
      throw new Error(`The backup is damaged (table “${name}”).`);
    }
  }
  return v as Backup;
}

export function summariseBackup(b: Backup): BackupSummary {
  const count = (t: string) => b.tables[t]?.length ?? 0;
  return {
    exportedAt: b.exportedAt,
    tasks: count('tasks'),
    lists: count('lists'),
    habits: count('habits'),
    totalRows: Object.values(b.tables).reduce((n, rows) => n + rows.length, 0),
  };
}

function toBindable(v: unknown): string | number | null {
  if (v === null || v === undefined) return null;
  if (typeof v === 'number' || typeof v === 'string') return v;
  if (typeof v === 'boolean') return v ? 1 : 0;
  return JSON.stringify(v);
}

/**
 * Replaces ALL data with the backup, atomically: on any error nothing changes.
 * Only columns that exist in the current schema are written, so older backups restore cleanly.
 */
export async function restoreBackup(db: SQLiteDatabase, backup: Backup): Promise<number> {
  let inserted = 0;
  await db.withTransactionAsync(async () => {
    await db.execAsync('PRAGMA defer_foreign_keys = ON');
    for (const table of [...BACKUP_TABLES].reverse()) await db.runAsync(`DELETE FROM ${table}`);
    for (const table of BACKUP_TABLES) {
      // The restore itself fires the sync triggers; the backup's own outbox is the real pending set.
      if (table === 'sync_outbox') await db.runAsync('DELETE FROM sync_outbox');
      const rows = backup.tables[table];
      if (!rows || rows.length === 0) continue;
      const columns = new Set(await tableColumns(db, table));
      for (const row of rows) {
        const keys = Object.keys(row).filter((k) => columns.has(k));
        if (keys.length === 0) continue;
        await db.runAsync(
          `INSERT OR REPLACE INTO ${table} (${keys.join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`,
          keys.map((k) => toBindable(row[k])),
        );
        inserted += 1;
      }
    }
    // The Inbox must always exist.
    await db.runAsync(
      "INSERT OR IGNORE INTO lists (id, name, icon, is_system, sort_order, created_at, updated_at) VALUES ('inbox', 'Inbox', 'inbox', 1, -1, ?, ?)",
      Date.now(),
      Date.now(),
    );
    if (isFullTextSearchAvailable()) {
      await db.execAsync("INSERT INTO tasks_fts(tasks_fts) VALUES ('rebuild'); INSERT INTO comments_fts(comments_fts) VALUES ('rebuild');");
    }
  });
  return inserted;
}
