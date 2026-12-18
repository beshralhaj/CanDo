import { Directory, File, Paths } from 'expo-file-system';

import { logActivity } from '@/db/activity';
import { newId, now, type SQLiteDatabase } from '@/db/database';

/**
 * Voice memos attached to a task, stored in `audio_recordings` with the audio file copied into
 * the app's private documents folder (so the recorder's cache file can be cleaned up by the OS).
 */
export interface AudioNote {
  id: string;
  taskId: string | null;
  uri: string;
  durationMs: number;
  transcript: string | null;
  createdAt: number;
}

interface Row {
  id: string;
  task_id: string | null;
  uri: string;
  duration_ms: number;
  transcript: string | null;
  created_at: number;
}

const toNote = (r: Row): AudioNote => ({ id: r.id, taskId: r.task_id, uri: r.uri, durationMs: r.duration_ms, transcript: r.transcript, createdAt: r.created_at });

export const MAX_AUDIO_NOTE_MS = 10 * 60 * 1000;

function audioDir(): Directory {
  const dir = new Directory(Paths.document, 'audio');
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
  return dir;
}

export async function getAudioNotes(db: SQLiteDatabase, taskId: string): Promise<AudioNote[]> {
  const rows = await db.getAllAsync<Row>('SELECT * FROM audio_recordings WHERE task_id = ? ORDER BY created_at', taskId);
  return rows.map(toNote);
}

/** Moves a finished recording into app storage and records it on the task. */
export async function saveAudioNote(db: SQLiteDatabase, taskId: string, recordingUri: string, durationMs: number): Promise<string> {
  const id = newId();
  const source = new File(recordingUri);
  const ext = (source.name.split('.').pop() ?? 'm4a').toLowerCase();
  const target = new File(audioDir(), `${id}.${ext}`);
  source.copySync(target);
  try {
    source.delete();
  } catch {
    // cache file — the OS clears it eventually
  }
  await insertAudioRow(db, { id, taskId, uri: target.uri, durationMs });
  return id;
}

/** DB half of `saveAudioNote` (separate so the Node checks can exercise it without files). */
export async function insertAudioRow(db: SQLiteDatabase, note: { id: string; taskId: string; uri: string; durationMs: number }): Promise<void> {
  await db.runAsync(
    'INSERT INTO audio_recordings (id, task_id, uri, duration_ms, created_at) VALUES (?, ?, ?, ?, ?)',
    note.id,
    note.taskId,
    note.uri,
    Math.max(0, Math.round(note.durationMs)),
    now(),
  );
  await logActivity(db, 'task', note.taskId, 'update', { audioNote: note.id });
}

export async function setAudioTranscript(db: SQLiteDatabase, id: string, transcript: string | null): Promise<void> {
  await db.runAsync('UPDATE audio_recordings SET transcript = ? WHERE id = ?', transcript?.trim() || null, id);
}

export async function deleteAudioNote(db: SQLiteDatabase, id: string): Promise<void> {
  const row = await db.getFirstAsync<Row>('SELECT * FROM audio_recordings WHERE id = ?', id);
  await db.runAsync('DELETE FROM audio_recordings WHERE id = ?', id);
  if (row) deleteFile(row.uri);
}

function deleteFile(uri: string): void {
  try {
    const f = new File(uri);
    if (f.exists) f.delete();
  } catch {
    // swept on next launch
  }
}

/**
 * Removes recordings whose task was permanently deleted (the FK sets task_id to NULL) and audio
 * files that no row references. Runs at startup.
 */
export async function sweepOrphanAudio(db: SQLiteDatabase): Promise<number> {
  let removed = 0;
  try {
    const orphans = await db.getAllAsync<Row>('SELECT * FROM audio_recordings WHERE task_id IS NULL');
    for (const o of orphans) {
      deleteFile(o.uri);
      removed += 1;
    }
    await db.runAsync('DELETE FROM audio_recordings WHERE task_id IS NULL');
    const dir = new Directory(Paths.document, 'audio');
    if (!dir.exists) return removed;
    const referenced = new Set(
      (await db.getAllAsync<{ uri: string }>('SELECT uri FROM audio_recordings')).map((r) => decodeURIComponent(r.uri.split('/').pop() ?? '')),
    );
    for (const entry of dir.list()) {
      if (entry instanceof File && entry.name && !referenced.has(decodeURIComponent(entry.name))) {
        entry.delete();
        removed += 1;
      }
    }
  } catch {
    // best effort
  }
  return removed;
}

export function formatDuration(ms: number): string {
  const s = Math.round(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
