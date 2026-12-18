import { newId, now, type SQLiteDatabase } from '@/db/database';

export interface Attachment {
  id: string;
  taskId: string;
  uri: string;
  name: string;
  mimeType: string | null;
  sizeBytes: number | null;
  createdAt: number;
}

interface AttachmentRow {
  id: string;
  task_id: string;
  uri: string;
  name: string;
  mime_type: string | null;
  size_bytes: number | null;
  created_at: number;
}

const toAttachment = (r: AttachmentRow): Attachment => ({
  id: r.id,
  taskId: r.task_id,
  uri: r.uri,
  name: r.name,
  mimeType: r.mime_type,
  sizeBytes: r.size_bytes,
  createdAt: r.created_at,
});

export async function getAttachments(db: SQLiteDatabase, taskId: string): Promise<Attachment[]> {
  const rows = await db.getAllAsync<AttachmentRow>('SELECT * FROM attachments WHERE task_id = ? ORDER BY created_at', taskId);
  return rows.map(toAttachment);
}

export async function insertAttachment(
  db: SQLiteDatabase,
  input: { id?: string; taskId: string; uri: string; name: string; mimeType: string | null; sizeBytes: number | null },
): Promise<string> {
  const id = input.id ?? newId();
  await db.runAsync(
    'INSERT INTO attachments (id, task_id, uri, name, mime_type, size_bytes, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    id,
    input.taskId,
    input.uri,
    input.name,
    input.mimeType,
    input.sizeBytes,
    now(),
  );
  return id;
}

export async function deleteAttachmentRow(db: SQLiteDatabase, id: string): Promise<Attachment | null> {
  const row = await db.getFirstAsync<AttachmentRow>('SELECT * FROM attachments WHERE id = ?', id);
  if (!row) return null;
  await db.runAsync('DELETE FROM attachments WHERE id = ?', id);
  return toAttachment(row);
}

/** Every attachment URI still referenced (used to sweep files left behind by purged tasks). */
export async function getReferencedUris(db: SQLiteDatabase): Promise<Set<string>> {
  const rows = await db.getAllAsync<{ uri: string }>('SELECT uri FROM attachments');
  return new Set(rows.map((r) => r.uri));
}

export function formatBytes(bytes: number | null): string {
  if (bytes === null) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function iconForMime(mime: string | null, name: string): string {
  const ext = name.split('.').pop()?.toLowerCase() ?? '';
  if (mime?.startsWith('image/') || ['png', 'jpg', 'jpeg', 'gif', 'webp', 'heic'].includes(ext)) return 'image-outline';
  if (mime === 'application/pdf' || ext === 'pdf') return 'document-text-outline';
  if (mime?.startsWith('audio/')) return 'musical-notes-outline';
  if (mime?.startsWith('video/')) return 'film-outline';
  if (['zip', 'rar', '7z', 'gz'].includes(ext)) return 'archive-outline';
  return 'document-outline';
}
