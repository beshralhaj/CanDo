import { addDays, startOfDay } from 'date-fns';

import { logActivity } from '@/db/activity';
import { newId, now, type SQLiteDatabase } from '@/db/database';
import { SYSTEM_IDS } from '@/db/schema';
import { findListByName } from '@/features/lists/listRepository';
import { awardXp, revokeXp, XP_RULES } from '@/features/stats/xp';

import { parseTaskInput } from './nlp/parseTaskInput';
import { getListTaskOrder, MANUAL_ORDER } from './ordering';
import { nextOccurrence, rruleForNextInstance, rruleForPreviousInstance } from './recurrence';
import { smartListQuery, USER_LIST_ORDER, type SmartListKey } from './smartLists';
import { setTaskTags } from './taskDetailsRepository';
import {
  mapTaskListRow,
  mapTaskRow,
  type NewTaskInput,
  type Task,
  type TaskListItem,
  type TaskListRow,
  type TaskPatch,
  type TaskRow,
} from './types';

// ───────────────────────── Queries ─────────────────────────

const LIST_ITEM_SELECT = `
SELECT t.*,
  (SELECT group_concat(name, char(31)) FROM (
     SELECT tg.name AS name FROM task_tags tt JOIN tags tg ON tg.id = tt.tag_id
      WHERE tt.task_id = t.id ORDER BY tg.name COLLATE NOCASE)) AS tag_names,
  (SELECT group_concat(color, char(31)) FROM (
     SELECT COALESCE(tg.color, '') AS color, tg.name AS name FROM task_tags tt JOIN tags tg ON tg.id = tt.tag_id
      WHERE tt.task_id = t.id ORDER BY tg.name COLLATE NOCASE)) AS tag_colors,
  (SELECT COUNT(*) FROM tasks c WHERE c.parent_id = t.id AND c.deleted_at IS NULL) AS child_count,
  (SELECT COUNT(*) FROM tasks c WHERE c.parent_id = t.id AND c.deleted_at IS NULL AND c.status = 1) AS child_done_count,
  (SELECT COUNT(*) FROM checklist_items ci WHERE ci.task_id = t.id) AS checklist_count,
  (SELECT COUNT(*) FROM checklist_items ci WHERE ci.task_id = t.id AND ci.is_done = 1) AS checklist_done_count,
  l.name AS list_name, l.color AS list_color
FROM tasks t JOIN lists l ON l.id = t.list_id`;

export async function getTasksForList(
  db: SQLiteDatabase,
  listId: string,
  options: { includeCompleted: boolean },
): Promise<TaskListItem[]> {
  const status = options.includeCompleted ? '' : 'AND t.status = 0';
  const order = (await getListTaskOrder(db, listId)) === 'manual' ? MANUAL_ORDER : USER_LIST_ORDER;
  const rows = await db.getAllAsync<TaskListRow>(
    `${LIST_ITEM_SELECT}
      WHERE t.list_id = ? AND t.parent_id IS NULL AND t.deleted_at IS NULL ${status}
      ORDER BY ${order}`,
    listId,
  );
  return rows.map(mapTaskListRow);
}

export async function getSmartListTasks(
  db: SQLiteDatabase,
  key: SmartListKey,
  reference: Date = new Date(),
): Promise<TaskListItem[]> {
  const q = smartListQuery(key, reference);
  const rows = await db.getAllAsync<TaskListRow>(
    `${LIST_ITEM_SELECT} WHERE ${q.where} ORDER BY ${q.orderBy}`,
    q.params,
  );
  return rows.map(mapTaskListRow);
}

/**
 * Generic task query used by views (board, matrix, calendar, timeline, Kova context).
 * `where` must reference the task alias `t`; values always go through `params`.
 */
export async function queryTaskItems(
  db: SQLiteDatabase,
  where: string,
  params: (string | number | null)[] = [],
  orderBy: string = USER_LIST_ORDER,
  limit?: number,
): Promise<TaskListItem[]> {
  const rows = await db.getAllAsync<TaskListRow>(
    `${LIST_ITEM_SELECT} WHERE ${where} ORDER BY ${orderBy}${limit ? ` LIMIT ${Math.floor(limit)}` : ''}`,
    params,
  );
  return rows.map(mapTaskListRow);
}

export async function getSmartListCounts(
  db: SQLiteDatabase,
  keys: readonly SmartListKey[],
  reference: Date = new Date(),
): Promise<Record<SmartListKey, number>> {
  const counts = {} as Record<SmartListKey, number>;
  for (const key of keys) {
    const q = smartListQuery(key, reference);
    const row = await db.getFirstAsync<{ n: number }>(
      `SELECT COUNT(*) AS n FROM tasks t WHERE ${q.where}`,
      q.params,
    );
    counts[key] = row?.n ?? 0;
  }
  return counts;
}

export async function getTask(db: SQLiteDatabase, id: string): Promise<Task | null> {
  const row = await db.getFirstAsync<TaskRow>('SELECT * FROM tasks WHERE id = ?', id);
  return row ? mapTaskRow(row) : null;
}

export async function getSubtasks(db: SQLiteDatabase, parentId: string): Promise<TaskListItem[]> {
  const rows = await db.getAllAsync<TaskListRow>(
    `${LIST_ITEM_SELECT} WHERE t.parent_id = ? AND t.deleted_at IS NULL
      ORDER BY t.status, t.sort_order, t.created_at`,
    parentId,
  );
  return rows.map(mapTaskListRow);
}

/** Root-first chain of ancestors for breadcrumbs. */
export async function getAncestors(db: SQLiteDatabase, id: string): Promise<{ id: string; title: string }[]> {
  const rows = await db.getAllAsync<{ id: string; title: string; depth: number }>(
    `WITH RECURSIVE chain(id, title, parent_id, depth) AS (
       SELECT p.id, p.title, p.parent_id, 1 FROM tasks p WHERE p.id = (SELECT parent_id FROM tasks WHERE id = ?)
       UNION ALL
       SELECT p.id, p.title, p.parent_id, c.depth + 1 FROM tasks p JOIN chain c ON p.id = c.parent_id
     )
     SELECT id, title, depth FROM chain ORDER BY depth DESC`,
    id,
  );
  return rows.map(({ id: ancestorId, title }) => ({ id: ancestorId, title }));
}

// ───────────────────────── Mutations ─────────────────────────

async function nextTaskSortOrder(db: SQLiteDatabase, listId: string, parentId: string | null): Promise<number> {
  const row = await db.getFirstAsync<{ m: number | null }>(
    'SELECT MAX(sort_order) AS m FROM tasks WHERE list_id = ? AND parent_id IS ?',
    listId,
    parentId,
  );
  return (row?.m ?? 0) + 1;
}

/** Inserts a task (plus tags and checklist). Must run inside a transaction. */
async function insertTask(db: SQLiteDatabase, input: NewTaskInput): Promise<string> {
  const id = newId();
  const t = now();
  let listId = input.listId ?? SYSTEM_IDS.inboxList;
  const parentId = input.parentId ?? null;
  if (parentId) {
    // Subtasks always live in their parent's list.
    const parent = await db.getFirstAsync<{ list_id: string }>('SELECT list_id FROM tasks WHERE id = ?', parentId);
    if (!parent) throw new Error('Parent task not found.');
    listId = parent.list_id;
  }
  const sortOrder = await nextTaskSortOrder(db, listId, parentId);
  await db.runAsync(
    `INSERT INTO tasks (id, list_id, parent_id, title, notes, priority, start_at, due_at, is_all_day,
                        duration_min, rrule, estimated_pomodoros, sort_order, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    id,
    listId,
    parentId,
    input.title.trim(),
    input.notes ?? '',
    input.priority ?? 0,
    input.startAt ?? null,
    input.dueAt ?? null,
    input.isAllDay === false ? 0 : 1,
    input.durationMin ?? null,
    input.rrule ?? null,
    input.estimatedPomodoros ?? 0,
    sortOrder,
    t,
    t,
  );
  if (input.tags && input.tags.length > 0) await setTaskTags(db, id, input.tags);
  if (input.checklist) {
    let order = 1;
    for (const title of input.checklist) {
      if (!title.trim()) continue;
      await db.runAsync(
        'INSERT INTO checklist_items (id, task_id, title, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
        newId(), id, title.trim(), order, t, t,
      );
      order += 1;
    }
  }
  await logActivity(db, 'task', id, 'create', { title: input.title, listId, parentId });
  return id;
}

export async function createTask(db: SQLiteDatabase, input: NewTaskInput): Promise<string> {
  let id = '';
  await db.withTransactionAsync(async () => {
    id = await insertTask(db, input);
  });
  return id;
}

/** Inside-transaction variant for callers that batch several inserts (templates). */
export const createTaskInTransaction = insertTask;

export interface QuickAddContext {
  listId?: string;
  /** Notes for the new task (e.g. the rest of a shared message). */
  notes?: string;
  parentId?: string | null;
  /** Applied when the text itself does not specify them (e.g. adding from "Tomorrow"). */
  defaults?: Pick<NewTaskInput, 'dueAt' | 'priority' | 'isAllDay'>;
}

/** Parses natural language and creates the task. Returns the new id, or null for blank input. */
export async function createTaskFromText(
  db: SQLiteDatabase,
  text: string,
  context: QuickAddContext = {},
): Promise<string | null> {
  if (!text.trim()) return null;
  const parsed = parseTaskInput(text);
  let listId = context.listId;
  if (parsed.listName) {
    const list = await findListByName(db, parsed.listName);
    if (list) listId = list.id;
  }
  const hasDate = parsed.dueAt !== null;
  return createTask(db, {
    title: parsed.title,
    listId,
    notes: context.notes,
    parentId: context.parentId ?? null,
    priority: parsed.priority ?? context.defaults?.priority ?? 0,
    dueAt: hasDate ? parsed.dueAt : (context.defaults?.dueAt ?? null),
    startAt: parsed.startAt,
    isAllDay: hasDate ? parsed.isAllDay : (context.defaults?.isAllDay ?? true),
    durationMin: parsed.durationMin,
    rrule: parsed.rrule,
    estimatedPomodoros: parsed.estimatedPomodoros ?? 0,
    tags: parsed.tags,
  });
}

/** Default field values when adding a task from inside a smart list. */
export function smartListDefaults(key: SmartListKey, reference: Date = new Date()): QuickAddContext['defaults'] {
  const today = startOfDay(reference).getTime();
  switch (key) {
    case 'today':
    case 'next7':
      return { dueAt: today, isAllDay: true };
    case 'tomorrow':
      return { dueAt: addDays(startOfDay(reference), 1).getTime(), isAllDay: true };
    case 'high':
      return { priority: 3 };
    default:
      return undefined;
  }
}

const PATCH_COLUMNS: Record<keyof TaskPatch, string> = {
  title: 'title',
  notes: 'notes',
  priority: 'priority',
  startAt: 'start_at',
  dueAt: 'due_at',
  isAllDay: 'is_all_day',
  durationMin: 'duration_min',
  rrule: 'rrule',
  estimatedPomodoros: 'estimated_pomodoros',
  listId: 'list_id',
  parentId: 'parent_id',
  sectionId: 'section_id',
  sortOrder: 'sort_order',
};

type PatchValue = string | number | null;

function toColumnValue(value: TaskPatch[keyof TaskPatch]): PatchValue {
  if (typeof value === 'boolean') return value ? 1 : 0;
  return value ?? null;
}

/** Updates fields, recording a before/after diff in the activity log. */
export async function updateTask(db: SQLiteDatabase, id: string, patch: TaskPatch): Promise<void> {
  const before = await getTask(db, id);
  if (!before) return;
  const keys = (Object.keys(patch) as (keyof TaskPatch)[]).filter(
    (k) => patch[k] !== undefined && patch[k] !== before[k],
  );
  if (keys.length === 0) return;

  if (keys.includes('parentId') && patch.parentId) {
    // Refuse cycles: the new parent may not be this task or one of its descendants.
    const cycle = await db.getFirstAsync<{ id: string }>(
      `WITH RECURSIVE sub(id) AS (SELECT ? UNION ALL SELECT t.id FROM tasks t JOIN sub s ON t.parent_id = s.id)
       SELECT id FROM sub WHERE id = ?`,
      id,
      patch.parentId,
    );
    if (cycle) throw new Error('A task cannot be nested inside itself.');
  }

  const sets = keys.map((k) => `${PATCH_COLUMNS[k]} = ?`).join(', ');
  const values = keys.map((k) => toColumnValue(patch[k]));
  const diff: Record<string, [unknown, unknown]> = {};
  for (const k of keys) diff[k] = [before[k], patch[k]];
  const moved = keys.includes('listId');

  await db.withTransactionAsync(async () => {
    await db.runAsync(`UPDATE tasks SET ${sets}, updated_at = ? WHERE id = ?`, ...values, now(), id);
    if (moved && patch.listId) {
      // Keep the whole subtree in the same list.
      await db.runAsync(
        `WITH RECURSIVE sub(id) AS (SELECT id FROM tasks WHERE parent_id = ?
                                    UNION ALL SELECT t.id FROM tasks t JOIN sub s ON t.parent_id = s.id)
         UPDATE tasks SET list_id = ?, updated_at = ? WHERE id IN (SELECT id FROM sub)`,
        id,
        patch.listId,
        now(),
      );
    }
    await logActivity(db, 'task', id, moved ? 'move' : 'update', diff);
  });
}

export interface CompletionResult {
  /** Id of the next occurrence created for a recurring task (needed to undo). */
  spawnedTaskId: string | null;
}

/** Marks a task done. Recurring tasks spawn their next occurrence (tags + unchecked checklist copied). */
export async function completeTask(db: SQLiteDatabase, id: string): Promise<CompletionResult> {
  const task = await getTask(db, id);
  if (!task || task.status === 1) return { spawnedTaskId: null };
  const t = now();
  let spawnedTaskId: string | null = null;

  await db.withTransactionAsync(async () => {
    if (task.rrule) {
      const anchor = new Date(task.dueAt ?? startOfDay(new Date(t)).getTime());
      const carried = rruleForNextInstance(task.rrule);
      const next = carried ? nextOccurrence(task.rrule, anchor) : null;
      if (next && carried) {
        const shift = next.getTime() - anchor.getTime();
        const tags = await db.getAllAsync<{ name: string }>(
          'SELECT tg.name FROM task_tags tt JOIN tags tg ON tg.id = tt.tag_id WHERE tt.task_id = ?',
          id,
        );
        const checklist = await db.getAllAsync<{ title: string }>(
          'SELECT title FROM checklist_items WHERE task_id = ? ORDER BY sort_order',
          id,
        );
        spawnedTaskId = await insertTask(db, {
          title: task.title,
          listId: task.listId,
          parentId: task.parentId,
          notes: task.notes,
          priority: task.priority,
          dueAt: next.getTime(),
          startAt: task.startAt === null ? null : task.startAt + shift,
          isAllDay: task.isAllDay,
          durationMin: task.durationMin,
          rrule: carried,
          estimatedPomodoros: task.estimatedPomodoros,
          tags: tags.map((r) => r.name),
          checklist: checklist.map((r) => r.title),
        });
        await db.runAsync('UPDATE tasks SET recurrence_parent_id = ? WHERE id = ?', id, spawnedTaskId);
      }
    }
    // The completed instance stops repeating; the spawned copy carries the rule forward.
    await db.runAsync(
      'UPDATE tasks SET status = 1, completed_at = ?, updated_at = ?, rrule = CASE WHEN ? IS NULL THEN rrule ELSE NULL END WHERE id = ?',
      t, t, spawnedTaskId, id,
    );
    await logActivity(db, 'task', id, 'complete', spawnedTaskId ? { spawnedTaskId } : undefined);
    await awardXp(db, 'task', id, XP_RULES.taskBase + task.priority * XP_RULES.taskPerPriority);
  });
  return { spawnedTaskId };
}

/** Reopens a task. Pass the CompletionResult to fully undo a recurring completion. */
export async function uncompleteTask(db: SQLiteDatabase, id: string, completion?: CompletionResult): Promise<void> {
  await db.withTransactionAsync(async () => {
    const spawnedId = completion?.spawnedTaskId ?? null;
    if (spawnedId) {
      const spawned = await db.getFirstAsync<{ rrule: string | null }>('SELECT rrule FROM tasks WHERE id = ?', spawnedId);
      await db.runAsync('UPDATE tasks SET rrule = ? WHERE id = ?', spawned?.rrule ? rruleForPreviousInstance(spawned.rrule) : null, id);
      await db.runAsync('DELETE FROM tasks WHERE id = ?', spawnedId);
    }
    await db.runAsync(
      'UPDATE tasks SET status = 0, completed_at = NULL, updated_at = ? WHERE id = ?',
      now(),
      id,
    );
    await logActivity(db, 'task', id, 'uncomplete');
    await revokeXp(db, 'task', id);
  });
}

const SUBTREE_CTE = `WITH RECURSIVE sub(id) AS (SELECT ? UNION ALL SELECT t.id FROM tasks t JOIN sub s ON t.parent_id = s.id)`;

/** Moves a task and its whole subtree to Trash. Returns the timestamp needed by `restoreTask`. */
export async function trashTask(db: SQLiteDatabase, id: string): Promise<number> {
  const t = now();
  await db.withTransactionAsync(async () => {
    await db.runAsync(
      `${SUBTREE_CTE} UPDATE tasks SET deleted_at = ?, updated_at = ? WHERE id IN (SELECT id FROM sub) AND deleted_at IS NULL`,
      id, t, t,
    );
    await logActivity(db, 'task', id, 'delete');
  });
  return t;
}

/** Restores a trashed subtree. If its list was deleted meanwhile, it lands in the Inbox. */
export async function restoreTask(db: SQLiteDatabase, id: string, deletedAt?: number): Promise<void> {
  const task = await getTask(db, id);
  if (!task || task.deletedAt === null) return;
  const stamp = deletedAt ?? task.deletedAt;
  const t = now();
  await db.withTransactionAsync(async () => {
    await db.runAsync(
      `${SUBTREE_CTE} UPDATE tasks SET deleted_at = NULL, updated_at = ? WHERE id IN (SELECT id FROM sub) AND deleted_at = ?`,
      id, t, stamp,
    );
    const list = await db.getFirstAsync<{ deleted_at: number | null }>('SELECT deleted_at FROM lists WHERE id = ?', task.listId);
    const parent = task.parentId
      ? await db.getFirstAsync<{ deleted_at: number | null }>('SELECT deleted_at FROM tasks WHERE id = ?', task.parentId)
      : null;
    if (!list || list.deleted_at !== null || (parent && parent.deleted_at !== null)) {
      await db.runAsync(
        `${SUBTREE_CTE} UPDATE tasks SET list_id = ? WHERE id IN (SELECT id FROM sub)`,
        id, SYSTEM_IDS.inboxList,
      );
      await db.runAsync('UPDATE tasks SET parent_id = NULL WHERE id = ?', id);
    }
    await logActivity(db, 'task', id, 'restore');
  });
}

/** Permanently deletes one trashed task (children cascade). */
export async function purgeTask(db: SQLiteDatabase, id: string): Promise<void> {
  await db.withTransactionAsync(async () => {
    await db.runAsync('DELETE FROM tasks WHERE id = ? AND deleted_at IS NOT NULL', id);
    await logActivity(db, 'task', id, 'purge');
  });
}

export async function emptyTrash(db: SQLiteDatabase): Promise<number> {
  const result = await db.runAsync('DELETE FROM tasks WHERE deleted_at IS NOT NULL');
  return result.changes;
}
