import { logActivity } from '@/db/activity';
import { now, type SQLiteDatabase } from '@/db/database';

/**
 * Manual task ordering. A list is either 'smart' (status → due date → priority) or 'manual'
 * (the user's drag order in `tasks.sort_order`). Reordering inserts at the midpoint between
 * the new neighbours, so a move is a single UPDATE; when neighbours get too close the
 * siblings are renumbered once.
 */
export type TaskOrder = 'smart' | 'manual';

export const SMART_ORDER = 't.status, CASE WHEN t.due_at IS NULL THEN 1 ELSE 0 END, t.due_at, t.priority DESC, t.sort_order, t.created_at';
export const MANUAL_ORDER = 't.status, t.sort_order, t.created_at';

const STEP = 1024;
const MIN_GAP = 1e-6;

export async function getListTaskOrder(db: SQLiteDatabase, listId: string): Promise<TaskOrder> {
  const row = await db.getFirstAsync<{ task_order: string }>('SELECT task_order FROM lists WHERE id = ?', listId);
  return row?.task_order === 'manual' ? 'manual' : 'smart';
}

export async function setListTaskOrder(db: SQLiteDatabase, listId: string, order: TaskOrder): Promise<void> {
  if ((await getListTaskOrder(db, listId)) === order) return;
  await db.withTransactionAsync(async () => {
    if (order === 'manual') await freezeCurrentOrder(db, listId);
    await db.runAsync('UPDATE lists SET task_order = ?, updated_at = ? WHERE id = ?', order, now(), listId);
  });
  await logActivity(db, 'list', listId, 'update', { taskOrder: order });
}

/** Switching to manual keeps what the user sees: the smart order becomes the manual order. */
async function freezeCurrentOrder(db: SQLiteDatabase, listId: string): Promise<void> {
  const parents = await db.getAllAsync<{ parent_id: string | null }>('SELECT DISTINCT parent_id FROM tasks WHERE list_id = ? AND deleted_at IS NULL', listId);
  for (const p of parents) await renumber(db, listId, p.parent_id, SMART_ORDER);
}

async function renumber(db: SQLiteDatabase, listId: string, parentId: string | null, orderBy: string): Promise<void> {
  const rows = await db.getAllAsync<{ id: string }>(`SELECT t.id FROM tasks t WHERE t.list_id = ? AND t.parent_id IS ? AND t.deleted_at IS NULL ORDER BY ${orderBy}`, listId, parentId);
  for (let i = 0; i < rows.length; i += 1) await db.runAsync('UPDATE tasks SET sort_order = ? WHERE id = ?', (i + 1) * STEP, rows[i].id);
}

/**
 * Places `taskId` between `aboveId` and `belowId` (either may be null for the ends).
 * Switches the task's list to manual order if needed. Runs in one transaction.
 */
export async function reorderTask(db: SQLiteDatabase, taskId: string, aboveId: string | null, belowId: string | null): Promise<void> {
  const task = await db.getFirstAsync<{ list_id: string; parent_id: string | null }>('SELECT list_id, parent_id FROM tasks WHERE id = ?', taskId);
  if (!task) return;
  await setListTaskOrder(db, task.list_id, 'manual');
  const orderOf = async (id: string | null) =>
    id ? ((await db.getFirstAsync<{ sort_order: number }>('SELECT sort_order FROM tasks WHERE id = ?', id))?.sort_order ?? null) : null;

  await db.withTransactionAsync(async () => {
    let above = await orderOf(aboveId);
    let below = await orderOf(belowId);
    if (above !== null && below !== null && Math.abs(below - above) < MIN_GAP) {
      await renumber(db, task.list_id, task.parent_id, MANUAL_ORDER);
      above = await orderOf(aboveId);
      below = await orderOf(belowId);
    }
    const next = above !== null && below !== null ? (above + below) / 2 : above !== null ? above + STEP : below !== null ? below - STEP : STEP;
    await db.runAsync('UPDATE tasks SET sort_order = ?, updated_at = ? WHERE id = ?', next, now(), taskId);
  });
  await logActivity(db, 'task', taskId, 'move', { aboveId, belowId });
}
