import { openDatabaseAsync, type SQLiteDatabase } from 'expo-sqlite';

import { migrateDbIfNeeded } from '@/db/database';
import { DATABASE_NAME } from '@/db/schema';

let pending: Promise<SQLiteDatabase> | null = null;

/**
 * A database connection for code that runs outside React (background notification / geofence
 * tasks, the home-screen widget). WAL mode lets it coexist with the app's own connection.
 */
export function openBackgroundDb(): Promise<SQLiteDatabase> {
  pending ??= openDatabaseAsync(DATABASE_NAME).then(async (db) => {
    await migrateDbIfNeeded(db);
    return db;
  });
  return pending;
}
