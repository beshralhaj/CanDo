import Storage from 'expo-sqlite/kv-store';

import { logActivity } from '@/db/activity';
import { newId, now, type SQLiteDatabase } from '@/db/database';
import { getListTaskOrder } from '@/features/tasks/ordering';
import { completeTask, queryTaskItems, uncompleteTask, updateTask } from '@/features/tasks/taskRepository';
import { PRIORITY_LABELS, type Priority, type TaskListItem } from '@/features/tasks/types';

export type BoardMode = 'section' | 'priority' | 'status';

export interface Section {
  id: string;
  listId: string;
  name: string;
  sortOrder: number;
}

export interface BoardColumn {
  /** section id, '' for "No section", 'p0'…'p3', or 's0'/'s1'/'s2'. */
  key: string;
  title: string;
  color: string | null;
  tasks: TaskListItem[];
  /** Section columns can be renamed / deleted. */
  editable: boolean;
}

export function getBoardMode(listId: string): BoardMode {
  const v = Storage.getItemSync(`board.mode.${listId}`);
  return v === 'priority' || v === 'status' ? v : 'section';
}

export function setBoardMode(listId: string, mode: BoardMode): void {
  Storage.setItemSync(`board.mode.${listId}`, mode);
}

export async function getSections(db: SQLiteDatabase, listId: string): Promise<Section[]> {
  const rows = await db.getAllAsync<{ id: string; list_id: string; name: string; sort_order: number }>(
    'SELECT id, list_id, name, sort_order FROM sections WHERE list_id = ? ORDER BY sort_order, created_at',
    listId,
  );
  return rows.map((r) => ({ id: r.id, listId: r.list_id, name: r.name, sortOrder: r.sort_order }));
}

export async function createSection(db: SQLiteDatabase, listId: string, name: string): Promise<string> {
  const id = newId();
  const t = now();
  const max = await db.getFirstAsync<{ m: number | null }>('SELECT MAX(sort_order) AS m FROM sections WHERE list_id = ?', listId);
  await db.runAsync(
    'INSERT INTO sections (id, list_id, name, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
    id,
    listId,
    name.trim(),
    (max?.m ?? 0) + 1,
    t,
    t,
  );
  return id;
}

export async function renameSection(db: SQLiteDatabase, id: string, name: string): Promise<void> {
  await db.runAsync('UPDATE sections SET name = ?, updated_at = ? WHERE id = ?', name.trim(), now(), id);
}

/** Deletes a column; its tasks fall back to "No section" (FK ON DELETE SET NULL). */
export async function deleteSection(db: SQLiteDatabase, id: string): Promise<void> {
  await db.runAsync('DELETE FROM sections WHERE id = ?', id);
}

/** Swaps a section with its neighbour (direction -1 = left, +1 = right). */
export async function moveSection(db: SQLiteDatabase, listId: string, id: string, direction: -1 | 1): Promise<void> {
  const sections = await getSections(db, listId);
  const i = sections.findIndex((s) => s.id === id);
  const j = i + direction;
  if (i < 0 || j < 0 || j >= sections.length) return;
  await db.withTransactionAsync(async () => {
    await db.runAsync('UPDATE sections SET sort_order = ? WHERE id = ?', sections[j].sortOrder, sections[i].id);
    await db.runAsync('UPDATE sections SET sort_order = ? WHERE id = ?', sections[i].sortOrder, sections[j].id);
  });
}

const PRIORITY_COLORS: Record<Priority, string> = { 3: '#E5484D', 2: '#D97706', 1: '#2F6FEB', 0: '#94A3B8' };

export async function getBoard(db: SQLiteDatabase, listId: string, mode: BoardMode): Promise<BoardColumn[]> {
  const includeDone = mode === 'status';
  const manual = (await getListTaskOrder(db, listId)) === 'manual';
  const tasks = await queryTaskItems(
    db,
    `t.list_id = ? AND t.parent_id IS NULL AND t.deleted_at IS NULL ${includeDone ? '' : 'AND t.status = 0'}`,
    [listId],
    manual ? 't.status, t.sort_order, t.created_at' : 't.status, t.priority DESC, CASE WHEN t.due_at IS NULL THEN 1 ELSE 0 END, t.due_at, t.sort_order, t.created_at',
  );

  if (mode === 'priority') {
    return ([3, 2, 1, 0] as Priority[]).map((p) => ({
      key: `p${p}`,
      title: p === 0 ? 'No priority' : PRIORITY_LABELS[p],
      color: PRIORITY_COLORS[p],
      tasks: tasks.filter((t) => t.priority === p),
      editable: false,
    }));
  }
  if (mode === 'status') {
    const recentDone = tasks.filter((t) => t.status === 1).slice(0, 100);
    return [
      { key: 's0', title: 'To do', color: '#2F6FEB', tasks: tasks.filter((t) => t.status === 0), editable: false },
      { key: 's1', title: 'Done', color: '#0E9F6E', tasks: recentDone, editable: false },
      { key: 's2', title: "Won't do", color: '#94A3B8', tasks: tasks.filter((t) => t.status === 2), editable: false },
    ];
  }
  const sections = await getSections(db, listId);
  const known = new Set(sections.map((s) => s.id));
  const columns: BoardColumn[] = [
    {
      key: '',
      title: 'No section',
      color: null,
      tasks: tasks.filter((t) => t.sectionId === null || !known.has(t.sectionId)),
      editable: false,
    },
  ];
  for (const s of sections) {
    columns.push({ key: s.id, title: s.name, color: null, tasks: tasks.filter((t) => t.sectionId === s.id), editable: true });
  }
  return columns;
}

/** Moves a card into a column, translating the column key into the right field change. */
export async function moveTaskToColumn(db: SQLiteDatabase, task: TaskListItem, mode: BoardMode, columnKey: string): Promise<void> {
  if (mode === 'section') {
    await updateTask(db, task.id, { sectionId: columnKey === '' ? null : columnKey });
    return;
  }
  if (mode === 'priority') {
    const p = Number(columnKey.slice(1));
    if (p === 0 || p === 1 || p === 2 || p === 3) await updateTask(db, task.id, { priority: p });
    return;
  }
  const status = Number(columnKey.slice(1));
  if (status === task.status) return;
  if (status === 1) {
    if (task.status === 2) await setTaskStatus(db, task.id, 0);
    await completeTask(db, task.id);
  } else if (status === 0) {
    if (task.status === 1) await uncompleteTask(db, task.id);
    else await setTaskStatus(db, task.id, 0);
  } else if (status === 2) {
    if (task.status === 1) await uncompleteTask(db, task.id);
    await setTaskStatus(db, task.id, 2);
  }
}

/** Plain status change for "won't do" (0 ↔ 2). Completion goes through completeTask for recurrence + XP. */
async function setTaskStatus(db: SQLiteDatabase, id: string, status: 0 | 2): Promise<void> {
  await db.runAsync('UPDATE tasks SET status = ?, completed_at = NULL, updated_at = ? WHERE id = ?', status, now(), id);
  await logActivity(db, 'task', id, 'update', { status: [null, status] });
}
