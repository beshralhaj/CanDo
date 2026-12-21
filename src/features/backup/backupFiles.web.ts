import { format } from 'date-fns';
import * as DocumentPicker from 'expo-document-picker';

import type { SQLiteDatabase } from '@/db/database';
import { downloadFile, readPickedText } from '@/features/import/webFiles';

import { createBackup, parseBackup, summariseBackup, type Backup, type BackupSummary } from './backup';

/** Desktop: saves the backup JSON as a download (the Downloads folder). */
export async function exportBackup(db: SQLiteDatabase): Promise<BackupSummary> {
  const backup = await createBackup(db);
  downloadFile(`cando-backup-${format(new Date(), 'yyyy-MM-dd-HHmm')}.json`, JSON.stringify(backup), 'application/json');
  return summariseBackup(backup);
}

/** Lets the user pick a backup file and validates it. Returns null when cancelled. */
export async function pickBackup(): Promise<{ backup: Backup; summary: BackupSummary } | null> {
  const result = await DocumentPicker.getDocumentAsync({ type: ['application/json', 'text/plain', '*/*'] });
  if (result.canceled || result.assets.length === 0) return null;
  const backup = parseBackup(await readPickedText(result.assets[0]));
  return { backup, summary: summariseBackup(backup) };
}

/** The raw .db copy needs a real file path, which only the phone apps have. */
export async function exportDatabaseFile(_db: SQLiteDatabase): Promise<number> {
  throw new Error('The raw database file can be exported from the phone app. Here, use “Export backup”: it holds the same data.');
}
