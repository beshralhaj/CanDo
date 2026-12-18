import { logActivity } from '@/db/activity';
import { newId, now, type SQLiteDatabase } from '@/db/database';
import { createTaskInTransaction } from '@/features/tasks/taskRepository';
import { toPriority, type Priority, type TaskRow } from '@/features/tasks/types';

/** Serialisable task tree stored in templates.payload. Dates are intentionally not stored. */
export interface TemplateNode {
  title: string;
  notes: string;
  priority: Priority;
  tags: string[];
  rrule: string | null;
  durationMin: number | null;
  estimatedPomodoros: number;
  checklist: string[];
  subtasks: TemplateNode[];
}

export interface Template {
  id: string;
  name: string;
  description: string;
  root: TemplateNode;
  createdAt: number;
}

/** Guards against corrupt JSON from older versions or imports. */
function isTemplateNode(value: unknown): value is TemplateNode {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.title === 'string' &&
    Array.isArray(v.subtasks) &&
    Array.isArray(v.checklist) &&
    Array.isArray(v.tags) &&
    v.subtasks.every(isTemplateNode)
  );
}

async function readNode(db: SQLiteDatabase, taskId: string, depth: number): Promise<TemplateNode | null> {
  if (depth > 64) return null; // defensive: a corrupted parent cycle must not recurse forever
  const row = await db.getFirstAsync<TaskRow>('SELECT * FROM tasks WHERE id = ?', taskId);
  if (!row) return null;
  const tags = await db.getAllAsync<{ name: string }>(
    'SELECT tg.name FROM task_tags tt JOIN tags tg ON tg.id = tt.tag_id WHERE tt.task_id = ? ORDER BY tg.name',
    taskId,
  );
  const checklist = await db.getAllAsync<{ title: string }>(
    'SELECT title FROM checklist_items WHERE task_id = ? ORDER BY sort_order',
    taskId,
  );
  const children = await db.getAllAsync<{ id: string }>(
    'SELECT id FROM tasks WHERE parent_id = ? AND deleted_at IS NULL ORDER BY sort_order, created_at',
    taskId,
  );
  const subtasks: TemplateNode[] = [];
  for (const child of children) {
    const node = await readNode(db, child.id, depth + 1);
    if (node) subtasks.push(node);
  }
  return {
    title: row.title,
    notes: row.notes,
    priority: toPriority(row.priority),
    tags: tags.map((t) => t.name),
    rrule: row.rrule,
    durationMin: row.duration_min,
    estimatedPomodoros: row.estimated_pomodoros,
    checklist: checklist.map((c) => c.title),
    subtasks,
  };
}

/** Saves a task, its checklist, tags and entire subtask tree as a reusable template. */
export async function saveTaskAsTemplate(
  db: SQLiteDatabase,
  taskId: string,
  name?: string,
): Promise<string | null> {
  const root = await readNode(db, taskId, 0);
  if (!root) return null;
  const id = newId();
  const t = now();
  await db.withTransactionAsync(async () => {
    await db.runAsync(
      'INSERT INTO templates (id, name, description, payload, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
      id, (name ?? root.title).trim(), '', JSON.stringify(root), t, t,
    );
    await logActivity(db, 'template', id, 'create', { fromTaskId: taskId });
  });
  return id;
}

export async function getTemplates(db: SQLiteDatabase): Promise<Template[]> {
  const rows = await db.getAllAsync<{ id: string; name: string; description: string; payload: string; created_at: number }>(
    'SELECT id, name, description, payload, created_at FROM templates ORDER BY name COLLATE NOCASE',
  );
  const templates: Template[] = [];
  for (const r of rows) {
    try {
      const parsed: unknown = JSON.parse(r.payload);
      if (isTemplateNode(parsed)) {
        templates.push({ id: r.id, name: r.name, description: r.description, root: parsed, createdAt: r.created_at });
      }
    } catch {
      // Skip unreadable rows rather than breaking the whole screen.
    }
  }
  return templates;
}

export function countTemplateTasks(node: TemplateNode): number {
  return 1 + node.subtasks.reduce((sum, child) => sum + countTemplateTasks(child), 0);
}

/** Creates a fresh task tree from a template in the given list. Returns the root task id. */
export async function instantiateTemplate(
  db: SQLiteDatabase,
  template: Template,
  listId: string,
  dueAt: number | null = null,
): Promise<string> {
  let rootId = '';
  const insert = async (node: TemplateNode, parentId: string | null): Promise<string> => {
    const id = await createTaskInTransaction(db, {
      title: node.title,
      notes: node.notes,
      priority: node.priority,
      tags: node.tags,
      rrule: node.rrule,
      durationMin: node.durationMin,
      estimatedPomodoros: node.estimatedPomodoros,
      checklist: node.checklist,
      listId,
      parentId,
      dueAt: parentId === null ? dueAt : null,
    });
    for (const child of node.subtasks) await insert(child, id);
    return id;
  };
  await db.withTransactionAsync(async () => {
    rootId = await insert(template.root, null);
  });
  return rootId;
}

export async function renameTemplate(db: SQLiteDatabase, id: string, name: string): Promise<void> {
  await db.runAsync('UPDATE templates SET name = ?, updated_at = ? WHERE id = ?', name.trim(), now(), id);
}

export async function deleteTemplate(db: SQLiteDatabase, id: string): Promise<void> {
  await db.withTransactionAsync(async () => {
    await db.runAsync('DELETE FROM templates WHERE id = ?', id);
    await logActivity(db, 'template', id, 'purge');
  });
}
