import { logActivity } from '@/db/activity';
import { newId, now, type SQLiteDatabase } from '@/db/database';
import { matchesFilter, parseFilter, type TaskFilter } from '@/features/filters/filters';
import { queryTaskItems } from '@/features/tasks/taskRepository';
import type { TaskListItem } from '@/features/tasks/types';

export interface Quadrant {
  title: string;
  color: string;
  filter: TaskFilter;
}

export interface MatrixView {
  id: string;
  name: string;
  quadrants: [Quadrant, Quadrant, Quadrant, Quadrant];
}

/** Classic Eisenhower defaults: "urgent" = due within 2 days (incl. overdue), "important" = medium/high priority. */
export const DEFAULT_QUADRANTS: MatrixView['quadrants'] = [
  { title: 'Do first', color: '#E5484D', filter: { priorities: [2, 3], due: { kind: 'within', days: 2 }, tags: [], listIds: [] } },
  { title: 'Schedule', color: '#2F6FEB', filter: { priorities: [2, 3], due: { kind: 'any' }, tags: [], listIds: [] } },
  { title: 'Delegate', color: '#D97706', filter: { priorities: [0, 1], due: { kind: 'within', days: 2 }, tags: [], listIds: [] } },
  { title: 'Later', color: '#64748B', filter: { priorities: [], due: { kind: 'any' }, tags: [], listIds: [] } },
];

function parseQuadrants(raw: string): MatrixView['quadrants'] {
  try {
    const value: unknown = JSON.parse(raw);
    if (!Array.isArray(value) || value.length !== 4) return DEFAULT_QUADRANTS;
    const out = value.map((q: unknown, i): Quadrant => {
      const o = (typeof q === 'object' && q !== null ? q : {}) as Record<string, unknown>;
      return {
        title: typeof o.title === 'string' && o.title.trim() ? o.title : DEFAULT_QUADRANTS[i].title,
        color: typeof o.color === 'string' ? o.color : DEFAULT_QUADRANTS[i].color,
        filter: parseFilter(o.filter),
      };
    });
    return [out[0], out[1], out[2], out[3]];
  } catch {
    return DEFAULT_QUADRANTS;
  }
}

/** Returns the first matrix view, creating the default one on first use. */
export async function getMatrixView(db: SQLiteDatabase): Promise<MatrixView> {
  const row = await db.getFirstAsync<{ id: string; name: string; quadrants: string }>(
    'SELECT id, name, quadrants FROM matrix_views ORDER BY sort_order, created_at LIMIT 1',
  );
  if (row) return { id: row.id, name: row.name, quadrants: parseQuadrants(row.quadrants) };
  const id = newId();
  const t = now();
  await db.runAsync(
    'INSERT INTO matrix_views (id, name, quadrants, sort_order, created_at, updated_at) VALUES (?, ?, ?, 0, ?, ?)',
    id,
    'Eisenhower',
    JSON.stringify(DEFAULT_QUADRANTS),
    t,
    t,
  );
  return { id, name: 'Eisenhower', quadrants: DEFAULT_QUADRANTS };
}

export async function saveMatrixQuadrants(db: SQLiteDatabase, id: string, quadrants: MatrixView['quadrants']): Promise<void> {
  await db.runAsync('UPDATE matrix_views SET quadrants = ?, updated_at = ? WHERE id = ?', JSON.stringify(quadrants), now(), id);
  await logActivity(db, 'matrix_view', id, 'update');
}

/** Buckets every open task into the first quadrant whose filter matches it. */
export function bucketTasks(tasks: TaskListItem[], quadrants: MatrixView['quadrants'], reference: Date = new Date()): TaskListItem[][] {
  const buckets: TaskListItem[][] = [[], [], [], []];
  for (const task of tasks) {
    const index = quadrants.findIndex((q) => matchesFilter(task, q.filter, reference));
    if (index >= 0) buckets[index].push(task);
  }
  return buckets;
}

export async function getMatrix(db: SQLiteDatabase, reference: Date = new Date()): Promise<{ view: MatrixView; buckets: TaskListItem[][] }> {
  const view = await getMatrixView(db);
  const tasks = await queryTaskItems(db, 't.status = 0 AND t.deleted_at IS NULL');
  return { view, buckets: bucketTasks(tasks, view.quadrants, reference) };
}
