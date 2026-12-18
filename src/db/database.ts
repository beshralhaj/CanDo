import { randomUUID } from 'expo-crypto';
import type { SQLiteBindValue, SQLiteDatabase } from 'expo-sqlite';
import Storage from 'expo-sqlite/kv-store';

import { CONNECTION_PRAGMAS, LATEST_SCHEMA_VERSION, MIGRATIONS } from './schema';

export type { SQLiteDatabase };

/** Current time in epoch milliseconds. Central so tests can stub it. */
export const now = (): number => Date.now();

/** New primary key. */
export const newId = (): string => randomUUID();

/**
 * Passed to <SQLiteProvider onInit>. Applies connection pragmas, then runs every
 * migration newer than `PRAGMA user_version`, each inside its own transaction.
 */
export async function migrateDbIfNeeded(db: SQLiteDatabase): Promise<void> {
  await db.execAsync(CONNECTION_PRAGMAS);

  const row = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
  const current = row?.user_version ?? 0;
  if (current >= LATEST_SCHEMA_VERSION) return;

  for (const migration of MIGRATIONS) {
    if (migration.version <= current) continue;
    try {
      await db.withTransactionAsync(async () => {
        await db.execAsync(migration.sql);
        if (migration.seed) {
          await db.runAsync(migration.seed, { $now: now() });
        }
        // PRAGMA cannot take bound parameters; version is a trusted integer constant.
        await db.execAsync(`PRAGMA user_version = ${migration.version}`);
      });
    } catch (error) {
      if (!migration.optional) throw error;
      console.warn(`[db] optional migration ${migration.version} (${migration.name}) skipped`, error);
      Storage.setItemSync(`migration.skipped.${migration.version}`, String(now()));
      await db.execAsync(`PRAGMA user_version = ${migration.version}`);
    }
  }
}

/**
 * Lets SQLite refresh its planner statistics where they are stale (SQLite's recommended
 * `optimize=0x10002` for long-lived connections; cheap, bounded by analysis_limit).
 * Query plans are written to stay indexed with or without stats — see scripts/perf-check.ts.
 */
export async function optimizeDb(db: SQLiteDatabase): Promise<void> {
  try {
    await db.execAsync('PRAGMA analysis_limit = 400; PRAGMA optimize = 0x10002;');
  } catch {
    // older SQLite: skip
  }
}

/** True when the FTS5 search migration applied (Phase 4 search falls back to LIKE otherwise). */
export function isFullTextSearchAvailable(): boolean {
  return Storage.getItemSync('migration.skipped.2') === null;
}

/** Builds `(?, ?, ?)` for an IN clause with `count` params. */
export function placeholders(count: number): string {
  return `(${new Array(Math.max(count, 1)).fill('?').join(', ')})`;
}

export type BindParams = SQLiteBindValue[];

/** Runs `task` in a transaction; rolls back on throw. */
export async function inTransaction(db: SQLiteDatabase, task: () => Promise<void>): Promise<void> {
  await db.withTransactionAsync(task);
}
