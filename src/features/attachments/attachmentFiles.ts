import * as DocumentPicker from 'expo-document-picker';
import { Directory, File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';

import { newId, type SQLiteDatabase } from '@/db/database';

import { deleteAttachmentRow, getReferencedUris, insertAttachment } from './attachmentRepository';

/** Attachments are copied into the app's private document directory: they survive the source file being deleted. */
function attachmentsDir(): Directory {
  const dir = new Directory(Paths.document, 'attachments');
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
  return dir;
}

const safeName = (name: string) => name.replace(/[^\w.\- ()]+/g, '_').slice(-120) || 'file';

/** Lets the user pick files and attaches copies to the task. Returns how many were added. */
export async function pickAndAttach(db: SQLiteDatabase, taskId: string): Promise<number> {
  const result = await DocumentPicker.getDocumentAsync({ multiple: true, copyToCacheDirectory: true });
  if (result.canceled) return 0;
  const dir = attachmentsDir();
  let added = 0;
  for (const asset of result.assets) {
    const id = newId();
    const target = new File(dir, `${id}-${safeName(asset.name)}`);
    new File(asset.uri).copySync(target);
    await insertAttachment(db, {
      id,
      taskId,
      uri: target.uri,
      name: asset.name,
      mimeType: asset.mimeType ?? null,
      sizeBytes: asset.size ?? (target.exists ? target.size : null),
    });
    added += 1;
  }
  return added;
}

/** Opens the system share/preview sheet for a stored attachment. */
export async function openAttachment(uri: string, mimeType: string | null): Promise<void> {
  const file = new File(uri);
  if (!file.exists) throw new Error('This file is no longer on the device.');
  if (!(await Sharing.isAvailableAsync())) throw new Error('Opening files is not supported on this device.');
  await Sharing.shareAsync(file.uri, mimeType ? { mimeType } : undefined);
}

export async function removeAttachment(db: SQLiteDatabase, id: string): Promise<void> {
  const row = await deleteAttachmentRow(db, id);
  if (!row) return;
  try {
    const file = new File(row.uri);
    if (file.exists) file.delete();
  } catch {
    // The row is gone either way; a leftover file is swept on next launch.
  }
}

/** Deletes files whose task was permanently deleted (rows cascade, files don't). */
export async function sweepOrphanAttachmentFiles(db: SQLiteDatabase): Promise<number> {
  try {
    const dir = new Directory(Paths.document, 'attachments');
    if (!dir.exists) return 0;
    // Compare by file name: URIs can differ in encoding/prefix between APIs, names cannot.
    const referenced = new Set([...(await getReferencedUris(db))].map((uri) => decodeURIComponent(uri.split('/').pop() ?? '')));
    let removed = 0;
    for (const entry of dir.list()) {
      if (entry instanceof File && entry.name && !referenced.has(decodeURIComponent(entry.name))) {
        entry.delete();
        removed += 1;
      }
    }
    return removed;
  } catch {
    return 0;
  }
}
