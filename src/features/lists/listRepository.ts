import { logActivity } from '@/db/activity';
import { newId, now, type SQLiteDatabase } from '@/db/database';
import { SYSTEM_IDS } from '@/db/schema';

export interface Folder {
  id: string;
  name: string;
  color: string | null;
  sortOrder: number;
  isCollapsed: boolean;
}

export interface TaskList {
  id: string;
  folderId: string | null;
  name: string;
  color: string | null;
  icon: string | null;
  isSystem: boolean;
  sortOrder: number;
  openCount: number;
  viewMode: ListViewMode;
}

export type ListViewMode = 'list' | 'kanban' | 'timeline';

interface FolderRow {
  id: string;
  name: string;
  color: string | null;
  sort_order: number;
  is_collapsed: number;
}

interface ListRow {
  id: string;
  folder_id: string | null;
  name: string;
  color: string | null;
  icon: string | null;
  is_system: number;
  sort_order: number;
  open_count: number;
  view_mode: string;
}

const mapFolder = (r: FolderRow): Folder => ({
  id: r.id,
  name: r.name,
  color: r.color,
  sortOrder: r.sort_order,
  isCollapsed: r.is_collapsed === 1,
});

const mapList = (r: ListRow): TaskList => ({
  id: r.id,
  folderId: r.folder_id,
  name: r.name,
  color: r.color,
  icon: r.icon,
  isSystem: r.is_system === 1,
  sortOrder: r.sort_order,
  openCount: r.open_count,
  viewMode: r.view_mode === 'kanban' || r.view_mode === 'timeline' ? r.view_mode : 'list',
});

export async function getFolders(db: SQLiteDatabase): Promise<Folder[]> {
  const rows = await db.getAllAsync<FolderRow>(
    'SELECT id, name, color, sort_order, is_collapsed FROM folders WHERE deleted_at IS NULL ORDER BY sort_order, created_at',
  );
  return rows.map(mapFolder);
}

export async function getLists(db: SQLiteDatabase): Promise<TaskList[]> {
  const rows = await db.getAllAsync<ListRow>(
    `SELECT l.id, l.folder_id, l.name, l.color, l.icon, l.is_system, l.sort_order, l.view_mode,
            (SELECT COUNT(*) FROM tasks t
              WHERE t.list_id = l.id AND t.status = 0 AND t.deleted_at IS NULL AND t.parent_id IS NULL) AS open_count
       FROM lists l
      WHERE l.deleted_at IS NULL
      ORDER BY l.is_system DESC, l.sort_order, l.created_at`,
  );
  return rows.map(mapList);
}

export async function getList(db: SQLiteDatabase, id: string): Promise<TaskList | null> {
  const lists = await getLists(db);
  return lists.find((l) => l.id === id) ?? null;
}

export async function findListByName(db: SQLiteDatabase, name: string): Promise<TaskList | null> {
  const row = await db.getFirstAsync<{ id: string }>(
    `SELECT id FROM lists WHERE deleted_at IS NULL AND lower(replace(name, ' ', '')) = lower(?) LIMIT 1`,
    name.replace(/[\s_-]/g, ''),
  );
  return row ? getList(db, row.id) : null;
}

async function nextSortOrder(db: SQLiteDatabase, table: 'folders' | 'lists'): Promise<number> {
  const row = await db.getFirstAsync<{ m: number | null }>(`SELECT MAX(sort_order) AS m FROM ${table}`);
  return (row?.m ?? 0) + 1;
}

export async function createFolder(db: SQLiteDatabase, name: string, color: string | null = null): Promise<string> {
  const id = newId();
  const t = now();
  const sort = await nextSortOrder(db, 'folders');
  await db.withTransactionAsync(async () => {
    await db.runAsync(
      'INSERT INTO folders (id, name, color, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
      id, name.trim(), color, sort, t, t,
    );
    await logActivity(db, 'folder', id, 'create', { name });
  });
  return id;
}

export async function renameFolder(db: SQLiteDatabase, id: string, name: string): Promise<void> {
  await db.withTransactionAsync(async () => {
    await db.runAsync('UPDATE folders SET name = ?, updated_at = ? WHERE id = ?', name.trim(), now(), id);
    await logActivity(db, 'folder', id, 'update', { name });
  });
}

export async function setFolderCollapsed(db: SQLiteDatabase, id: string, collapsed: boolean): Promise<void> {
  await db.runAsync('UPDATE folders SET is_collapsed = ? WHERE id = ?', collapsed ? 1 : 0, id);
}

/** Deletes the folder; its lists move to the top level (ON DELETE SET NULL). */
export async function deleteFolder(db: SQLiteDatabase, id: string): Promise<void> {
  await db.withTransactionAsync(async () => {
    await db.runAsync('DELETE FROM folders WHERE id = ?', id);
    await logActivity(db, 'folder', id, 'purge');
  });
}

export interface ListInput {
  name: string;
  folderId: string | null;
  color: string | null;
}

export async function createList(db: SQLiteDatabase, input: ListInput): Promise<string> {
  const id = newId();
  const t = now();
  const sort = await nextSortOrder(db, 'lists');
  await db.withTransactionAsync(async () => {
    await db.runAsync(
      'INSERT INTO lists (id, folder_id, name, color, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      id, input.folderId, input.name.trim(), input.color, sort, t, t,
    );
    await logActivity(db, 'list', id, 'create', { name: input.name });
  });
  return id;
}

export async function updateList(db: SQLiteDatabase, id: string, input: ListInput): Promise<void> {
  await db.withTransactionAsync(async () => {
    await db.runAsync(
      'UPDATE lists SET name = ?, folder_id = ?, color = ?, updated_at = ? WHERE id = ? AND is_system = 0',
      input.name.trim(), input.folderId, input.color, now(), id,
    );
    await logActivity(db, 'list', id, 'update', { ...input });
  });
}

/**
 * Soft-deletes a user list. Its tasks move to Trash so nothing is lost silently.
 * Returns the timestamp used, which `restoreList` needs for undo.
 */
export async function deleteList(db: SQLiteDatabase, id: string): Promise<number> {
  if (id === SYSTEM_IDS.inboxList) throw new Error('The Inbox cannot be deleted.');
  const t = now();
  await db.withTransactionAsync(async () => {
    await db.runAsync('UPDATE lists SET deleted_at = ?, updated_at = ? WHERE id = ?', t, t, id);
    await db.runAsync(
      'UPDATE tasks SET deleted_at = ?, updated_at = ? WHERE list_id = ? AND deleted_at IS NULL',
      t, t, id,
    );
    await logActivity(db, 'list', id, 'delete');
  });
  return t;
}

export async function restoreList(db: SQLiteDatabase, id: string, deletedAt: number): Promise<void> {
  const t = now();
  await db.withTransactionAsync(async () => {
    await db.runAsync('UPDATE lists SET deleted_at = NULL, updated_at = ? WHERE id = ?', t, id);
    await db.runAsync(
      'UPDATE tasks SET deleted_at = NULL, updated_at = ? WHERE list_id = ? AND deleted_at = ?',
      t, id, deletedAt,
    );
    await logActivity(db, 'list', id, 'restore');
  });
}

/** Remembers how a list is displayed (list, board or timeline). */
export async function setListViewMode(db: SQLiteDatabase, id: string, mode: ListViewMode): Promise<void> {
  await db.runAsync('UPDATE lists SET view_mode = ?, updated_at = ? WHERE id = ?', mode, now(), id);
}
