import { format } from 'date-fns';
import * as DocumentPicker from 'expo-document-picker';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';

import type { SQLiteDatabase } from '@/db/database';

import { createBackup, parseBackup, summariseBackup, type Backup, type BackupSummary } from './backup';

/** Writes a backup JSON to the cache directory and opens the share sheet (Drive, Files, email…). */
export async function exportBackup(db: SQLiteDatabase): Promise<BackupSummary> {
  const backup = await createBackup(db);
  const file = new File(Paths.cache, `cando-backup-${format(new Date(), 'yyyy-MM-dd-HHmm')}.json`);
  if (file.exists) file.delete();
  file.create();
  file.write(JSON.stringify(backup));
  if (!(await Sharing.isAvailableAsync())) throw new Error('Sharing is not available on this device.');
  await Sharing.shareAsync(file.uri, { mimeType: 'application/json', dialogTitle: 'Save CanDo backup', UTI: 'public.json' });
  return summariseBackup(backup);
}

/** Lets the user pick a backup file and validates it. Returns null when cancelled. */
export async function pickBackup(): Promise<{ backup: Backup; summary: BackupSummary } | null> {
  const result = await DocumentPicker.getDocumentAsync({ type: ['application/json', 'text/plain', '*/*'], copyToCacheDirectory: true });
  if (result.canceled || result.assets.length === 0) return null;
  const text = await new File(result.assets[0].uri).text();
  const backup = parseBackup(text);
  return { backup, summary: summariseBackup(backup) };
}

/**
 * Exports the raw SQLite database (`.db`) for power users — opens in DB Browser for SQLite,
 * Datasette, Python, etc. `VACUUM INTO` writes a consistent, compacted copy even while the app
 * keeps using the live database in WAL mode. This is an export only; restoring uses the JSON backup.
 */
export async function exportDatabaseFile(db: SQLiteDatabase): Promise<number> {
  const file = new File(Paths.cache, `cando-${format(new Date(), 'yyyy-MM-dd-HHmm')}.db`);
  if (file.exists) file.delete();
  const path = decodeURIComponent(file.uri.replace(/^file:\/\//, ''));
  await db.execAsync(`VACUUM INTO '${path.replace(/'/g, "''")}'`);
  const copy = new File(file.uri);
  if (!copy.exists) throw new Error('The database copy could not be written.');
  if (!(await Sharing.isAvailableAsync())) throw new Error('Sharing is not available on this device.');
  await Sharing.shareAsync(copy.uri, { mimeType: 'application/vnd.sqlite3', dialogTitle: 'Save CanDo database', UTI: 'public.database' });
  return copy.size ?? 0;
}
