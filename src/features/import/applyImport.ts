import { now, type SQLiteDatabase } from '@/db/database';
import { createFolder, createList, findListByName, getFolders } from '@/features/lists/listRepository';
import { createTaskInTransaction } from '@/features/tasks/taskRepository';
import { SWATCHES } from '@/theme/swatches';

import { countImported, type ImportedTask } from './importers';

export interface ImportOptions {
  /** Also bring over tasks that were already done (kept as completed). */
  includeCompleted: boolean;
  /** Where tasks without a list go (defaults to the Inbox). */
  defaultListId?: string;
}

export interface ImportResult {
  tasks: number;
  lists: number;
}

function keep(tasks: ImportedTask[], includeCompleted: boolean): ImportedTask[] {
  return tasks.filter((t) => includeCompleted || !t.done).map((t) => ({ ...t, children: keep(t.children, includeCompleted) }));
}

/**
 * Writes imported tasks: creates missing folders and lists by name (case-insensitive), then inserts every
 * task tree in one transaction so a failure leaves nothing half-imported.
 */
export async function applyImport(db: SQLiteDatabase, imported: ImportedTask[], options: ImportOptions): Promise<ImportResult> {
  const tasks = keep(imported, options.includeCompleted);
  const listIds = new Map<string, string>();
  let createdLists = 0;

  // Lists and folders first (their helpers open their own transactions).
  const folders = await getFolders(db);
  const folderIds = new Map(folders.map((f) => [f.name.toLowerCase(), f.id]));
  const walk = (ts: ImportedTask[], visit: (t: ImportedTask) => void) =>
    ts.forEach((t) => {
      visit(t);
      walk(t.children, visit);
    });
  const wanted: { list: string; folder: string | null }[] = [];
  walk(tasks, (t) => {
    if (t.list && !wanted.some((w) => w.list.toLowerCase() === t.list?.toLowerCase())) wanted.push({ list: t.list, folder: t.folder });
  });
  for (const { list, folder } of wanted) {
    const existing = await findListByName(db, list);
    if (existing) {
      listIds.set(list.toLowerCase(), existing.id);
      continue;
    }
    let folderId: string | null = null;
    if (folder) {
      folderId = folderIds.get(folder.toLowerCase()) ?? null;
      if (!folderId) {
        folderId = await createFolder(db, folder);
        folderIds.set(folder.toLowerCase(), folderId);
      }
    }
    const id = await createList(db, { name: list, color: SWATCHES[(listIds.size + createdLists) % SWATCHES.length], folderId });
    listIds.set(list.toLowerCase(), id);
    createdLists += 1;
  }

  await db.withTransactionAsync(async () => {
    const insert = async (t: ImportedTask, parentId: string | null, inheritedList: string | undefined) => {
      const listId = (t.list && listIds.get(t.list.toLowerCase())) || inheritedList;
      const id = await createTaskInTransaction(db, {
        title: t.title.slice(0, 500),
        listId,
        parentId,
        notes: t.notes,
        priority: t.priority,
        dueAt: t.dueAt,
        startAt: t.startAt,
        isAllDay: t.isAllDay,
        rrule: t.rrule,
        tags: t.tags.slice(0, 10),
        checklist: t.checklist.slice(0, 50),
      });
      if (t.done) await db.runAsync('UPDATE tasks SET status = 1, completed_at = ? WHERE id = ?', t.completedAt ?? now(), id);
      for (const child of t.children) await insert(child, id, listId);
    };
    for (const t of tasks) await insert(t, null, options.defaultListId);
  });
  return { tasks: countImported(tasks), lists: createdLists };
}
