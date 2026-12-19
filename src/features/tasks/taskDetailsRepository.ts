import { logActivity } from '@/db/activity';
import { newId, now, placeholders, type SQLiteDatabase } from '@/db/database';

import type { ActivityEntry, ChecklistItem, Comment, Tag, TagDetail } from './types';

// ───────────────────────── Tags ─────────────────────────

/** Deterministic pleasant colour for a new tag name. */
const TAG_COLORS = ['#6366F1', '#06B6D4', '#10B981', '#F59E0B', '#EF4444', '#EC4899', '#8B5CF6', '#14B8A6'];
export function colorForTag(name: string): string {
  let hash = 0;
  for (const ch of name.toLowerCase()) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return TAG_COLORS[hash % TAG_COLORS.length];
}

export async function getAllTags(db: SQLiteDatabase): Promise<Tag[]> {
  return db.getAllAsync<Tag>('SELECT id, name, color FROM tags ORDER BY name COLLATE NOCASE');
}

const TAG_DETAIL_SQL = `SELECT tg.id, tg.name, tg.color, tg.description,
       (SELECT COUNT(*) FROM task_tags tt JOIN tasks t ON t.id = tt.task_id
         WHERE tt.tag_id = tg.id AND t.status = 0 AND t.deleted_at IS NULL) AS openCount
  FROM tags tg`;

/** Every tag with its description and open-task count (the Tags section). */
export async function getTagDetails(db: SQLiteDatabase): Promise<TagDetail[]> {
  return db.getAllAsync<TagDetail>(`${TAG_DETAIL_SQL} ORDER BY tg.name COLLATE NOCASE`);
}

export async function getTagDetail(db: SQLiteDatabase, id: string): Promise<TagDetail | null> {
  return db.getFirstAsync<TagDetail>(`${TAG_DETAIL_SQL} WHERE tg.id = ?`, id);
}

export class TagNameTakenError extends Error {
  constructor(name: string) {
    super(`A tag called “${name}” already exists.`);
  }
}

/** Creates a tag (or updates one when `id` is given): name, colour and its notes. Returns the tag id. */
export async function saveTag(db: SQLiteDatabase, id: string | null, input: { name: string; color: string | null; description: string }): Promise<string> {
  const name = input.name.trim().replace(/^#/, '');
  if (!name) throw new Error('Give the tag a name.');
  const clash = await db.getFirstAsync<{ id: string }>('SELECT id FROM tags WHERE name = ? COLLATE NOCASE', name);
  if (clash && clash.id !== id) throw new TagNameTakenError(name);
  const description = input.description.trim();
  if (id) {
    await db.runAsync('UPDATE tags SET name = ?, color = ?, description = ?, updated_at = ? WHERE id = ?', name, input.color, description, now(), id);
    return id;
  }
  const newTagId = newId();
  await db.runAsync(
    'INSERT INTO tags (id, name, color, description, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
    newTagId,
    name,
    input.color ?? colorForTag(name),
    description,
    now(),
    now(),
  );
  return newTagId;
}

/** Deletes a tag. Its tasks are kept; they just lose the tag. */
export async function deleteTag(db: SQLiteDatabase, id: string): Promise<void> {
  await db.runAsync('DELETE FROM tags WHERE id = ?', id);
}

export async function getTaskTags(db: SQLiteDatabase, taskId: string): Promise<Tag[]> {
  return db.getAllAsync<Tag>(
    `SELECT tg.id, tg.name, tg.color FROM task_tags tt JOIN tags tg ON tg.id = tt.tag_id
      WHERE tt.task_id = ? ORDER BY tg.name COLLATE NOCASE`,
    taskId,
  );
}

/** Returns tag ids for names, creating missing tags (case-insensitive match). */
async function ensureTags(db: SQLiteDatabase, names: string[]): Promise<string[]> {
  const ids: string[] = [];
  for (const raw of names) {
    const name = raw.trim().replace(/^#/, '');
    if (!name) continue;
    const existing = await db.getFirstAsync<{ id: string }>('SELECT id FROM tags WHERE name = ? COLLATE NOCASE', name);
    if (existing) {
      ids.push(existing.id);
    } else {
      const id = newId();
      await db.runAsync('INSERT INTO tags (id, name, color, created_at) VALUES (?, ?, ?, ?)', id, name, colorForTag(name), now());
      ids.push(id);
    }
  }
  return [...new Set(ids)];
}

/** Replaces a task's tags. Call inside a transaction when batching. */
export async function setTaskTags(db: SQLiteDatabase, taskId: string, names: string[]): Promise<void> {
  const ids = await ensureTags(db, names);
  if (ids.length === 0) {
    await db.runAsync('DELETE FROM task_tags WHERE task_id = ?', taskId);
    return;
  }
  await db.runAsync(`DELETE FROM task_tags WHERE task_id = ? AND tag_id NOT IN ${placeholders(ids.length)}`, taskId, ...ids);
  for (const tagId of ids) {
    await db.runAsync('INSERT OR IGNORE INTO task_tags (task_id, tag_id) VALUES (?, ?)', taskId, tagId);
  }
}

export async function addTagToTask(db: SQLiteDatabase, taskId: string, name: string): Promise<void> {
  await db.withTransactionAsync(async () => {
    const [tagId] = await ensureTags(db, [name]);
    if (!tagId) return;
    await db.runAsync('INSERT OR IGNORE INTO task_tags (task_id, tag_id) VALUES (?, ?)', taskId, tagId);
    await db.runAsync('UPDATE tasks SET updated_at = ? WHERE id = ?', now(), taskId);
    await logActivity(db, 'task', taskId, 'update', { tagAdded: name });
  });
}

export async function removeTagFromTask(db: SQLiteDatabase, taskId: string, tagId: string): Promise<void> {
  await db.withTransactionAsync(async () => {
    await db.runAsync('DELETE FROM task_tags WHERE task_id = ? AND tag_id = ?', taskId, tagId);
    await db.runAsync('UPDATE tasks SET updated_at = ? WHERE id = ?', now(), taskId);
    await logActivity(db, 'task', taskId, 'update', { tagRemoved: tagId });
  });
}

// ───────────────────────── Checklist ─────────────────────────

interface ChecklistRow {
  id: string;
  task_id: string;
  title: string;
  is_done: number;
  sort_order: number;
  completed_at: number | null;
}

export async function getChecklist(db: SQLiteDatabase, taskId: string): Promise<ChecklistItem[]> {
  const rows = await db.getAllAsync<ChecklistRow>(
    'SELECT id, task_id, title, is_done, sort_order, completed_at FROM checklist_items WHERE task_id = ? ORDER BY sort_order, created_at',
    taskId,
  );
  return rows.map((r) => ({
    id: r.id,
    taskId: r.task_id,
    title: r.title,
    isDone: r.is_done === 1,
    sortOrder: r.sort_order,
    completedAt: r.completed_at,
  }));
}

export async function addChecklistItem(db: SQLiteDatabase, taskId: string, title: string): Promise<string | null> {
  if (!title.trim()) return null;
  const id = newId();
  const t = now();
  await db.withTransactionAsync(async () => {
    const row = await db.getFirstAsync<{ m: number | null }>('SELECT MAX(sort_order) AS m FROM checklist_items WHERE task_id = ?', taskId);
    await db.runAsync(
      'INSERT INTO checklist_items (id, task_id, title, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
      id, taskId, title.trim(), (row?.m ?? 0) + 1, t, t,
    );
    await logActivity(db, 'checklist', id, 'create', { taskId, title });
  });
  return id;
}

export async function setChecklistItemDone(db: SQLiteDatabase, id: string, done: boolean): Promise<void> {
  const t = now();
  await db.withTransactionAsync(async () => {
    await db.runAsync(
      'UPDATE checklist_items SET is_done = ?, completed_at = ?, updated_at = ? WHERE id = ?',
      done ? 1 : 0, done ? t : null, t, id,
    );
    await logActivity(db, 'checklist', id, done ? 'complete' : 'uncomplete');
  });
}

export async function renameChecklistItem(db: SQLiteDatabase, id: string, title: string): Promise<void> {
  if (!title.trim()) return;
  await db.runAsync('UPDATE checklist_items SET title = ?, updated_at = ? WHERE id = ?', title.trim(), now(), id);
}

export async function deleteChecklistItem(db: SQLiteDatabase, id: string): Promise<void> {
  await db.withTransactionAsync(async () => {
    await db.runAsync('DELETE FROM checklist_items WHERE id = ?', id);
    await logActivity(db, 'checklist', id, 'purge');
  });
}

// ───────────────────────── Comments ─────────────────────────

export async function getComments(db: SQLiteDatabase, taskId: string): Promise<Comment[]> {
  const rows = await db.getAllAsync<{ id: string; task_id: string; body: string; created_at: number }>(
    'SELECT id, task_id, body, created_at FROM comments WHERE task_id = ? ORDER BY created_at',
    taskId,
  );
  return rows.map((r) => ({ id: r.id, taskId: r.task_id, body: r.body, createdAt: r.created_at }));
}

export async function addComment(db: SQLiteDatabase, taskId: string, body: string): Promise<void> {
  if (!body.trim()) return;
  const t = now();
  await db.runAsync(
    'INSERT INTO comments (id, task_id, body, created_at, updated_at) VALUES (?, ?, ?, ?, ?)',
    newId(), taskId, body.trim(), t, t,
  );
}

export async function deleteComment(db: SQLiteDatabase, id: string): Promise<void> {
  await db.runAsync('DELETE FROM comments WHERE id = ?', id);
}

// ───────────────────────── Activity ─────────────────────────

export async function getTaskActivity(db: SQLiteDatabase, taskId: string): Promise<ActivityEntry[]> {
  const rows = await db.getAllAsync<{
    id: string;
    entity_type: string;
    entity_id: string;
    action: string;
    payload: string | null;
    created_at: number;
  }>(
    `SELECT id, entity_type, entity_id, action, payload, created_at FROM activity_log
      WHERE (entity_type = 'task' AND entity_id = ?)
         OR (entity_type = 'checklist' AND entity_id IN (SELECT id FROM checklist_items WHERE task_id = ?))
      ORDER BY created_at DESC LIMIT 200`,
    taskId,
    taskId,
  );
  return rows.map((r) => {
    let payload: Record<string, unknown> | null = null;
    if (r.payload) {
      try {
        payload = JSON.parse(r.payload) as Record<string, unknown>;
      } catch {
        payload = null;
      }
    }
    return { id: r.id, entityType: r.entity_type, entityId: r.entity_id, action: r.action, payload, createdAt: r.created_at };
  });
}
