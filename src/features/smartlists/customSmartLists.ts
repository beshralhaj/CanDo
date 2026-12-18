import { logActivity } from '@/db/activity';
import { newId, now, placeholders, type SQLiteDatabase } from '@/db/database';
import { EMPTY_FILTER, matchesFilter, parseFilter, type TaskFilter } from '@/features/filters/filters';
import { queryTaskItems } from '@/features/tasks/taskRepository';
import type { TaskListItem } from '@/features/tasks/types';

/**
 * User-defined smart lists (`smart_lists` table). `rules` is JSON: a TaskFilter (priorities,
 * due window, tags, lists — shared with the Eisenhower Matrix) plus status and sort order.
 */
export type StatusRule = 'open' | 'done' | 'all';
export type SortRule = 'due' | 'priority' | 'created' | 'title';

export interface SmartRules extends TaskFilter {
  status: StatusRule;
  sort: SortRule;
}

export interface CustomSmartList {
  id: string;
  name: string;
  icon: string;
  color: string;
  rules: SmartRules;
}

export const DEFAULT_RULES: SmartRules = { ...EMPTY_FILTER, status: 'open', sort: 'due' };

/** Ionicons offered in the editor (all exist in @expo/vector-icons). */
export const SMART_ICONS = ['funnel', 'star', 'flash', 'briefcase', 'school', 'home', 'cart', 'heart', 'barbell', 'book', 'code-slash', 'airplane'] as const;

const MAX_RESULTS = 500;

const ORDER: Record<SortRule, string> = {
  due: 't.due_at IS NULL, t.due_at, t.priority DESC, t.sort_order',
  priority: 't.priority DESC, t.due_at IS NULL, t.due_at, t.sort_order',
  created: 't.created_at DESC',
  title: 't.title COLLATE NOCASE, t.created_at',
};

export function parseRules(raw: string | null | undefined): SmartRules {
  try {
    const value: unknown = raw ? JSON.parse(raw) : {};
    const v = (typeof value === 'object' && value !== null ? value : {}) as Record<string, unknown>;
    const status: StatusRule = v.status === 'done' || v.status === 'all' ? v.status : 'open';
    const sort: SortRule = v.sort === 'priority' || v.sort === 'created' || v.sort === 'title' ? v.sort : 'due';
    return { ...parseFilter(v), status, sort };
  } catch {
    return DEFAULT_RULES;
  }
}

interface Row {
  id: string;
  name: string;
  icon: string | null;
  color: string | null;
  rules: string;
}

const toList = (r: Row): CustomSmartList => ({ id: r.id, name: r.name, icon: r.icon ?? 'funnel', color: r.color ?? '#2C3E50', rules: parseRules(r.rules) });

export async function getCustomSmartLists(db: SQLiteDatabase): Promise<CustomSmartList[]> {
  const rows = await db.getAllAsync<Row>('SELECT id, name, icon, color, rules FROM smart_lists ORDER BY sort_order, created_at');
  return rows.map(toList);
}

export async function getCustomSmartList(db: SQLiteDatabase, id: string): Promise<CustomSmartList | null> {
  const row = await db.getFirstAsync<Row>('SELECT id, name, icon, color, rules FROM smart_lists WHERE id = ?', id);
  return row ? toList(row) : null;
}

export async function saveCustomSmartList(db: SQLiteDatabase, id: string | null, input: Omit<CustomSmartList, 'id'>): Promise<string> {
  const name = input.name.trim() || 'Smart list';
  const rules = JSON.stringify(input.rules);
  const t = now();
  if (id) {
    await db.runAsync('UPDATE smart_lists SET name = ?, icon = ?, color = ?, rules = ?, updated_at = ? WHERE id = ?', name, input.icon, input.color, rules, t, id);
    await logActivity(db, 'smart_list', id, 'update');
    return id;
  }
  const newListId = newId();
  const max = await db.getFirstAsync<{ m: number | null }>('SELECT MAX(sort_order) AS m FROM smart_lists');
  await db.runAsync(
    'INSERT INTO smart_lists (id, name, icon, color, rules, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    newListId,
    name,
    input.icon,
    input.color,
    rules,
    (max?.m ?? 0) + 1,
    t,
    t,
  );
  await logActivity(db, 'smart_list', newListId, 'create');
  return newListId;
}

export async function deleteCustomSmartList(db: SQLiteDatabase, id: string): Promise<void> {
  await db.runAsync('DELETE FROM smart_lists WHERE id = ?', id);
  await logActivity(db, 'smart_list', id, 'delete');
}

/**
 * Tasks matching the rules. Status, lists and priorities narrow the SQL (indexed); tags and the
 * due window are evaluated by the shared filter engine so smart lists and the matrix agree.
 */
export async function getCustomSmartListTasks(db: SQLiteDatabase, rules: SmartRules, reference: Date = new Date()): Promise<TaskListItem[]> {
  const where: string[] = ['t.deleted_at IS NULL'];
  const params: (string | number)[] = [];
  where.push(rules.status === 'open' ? 't.status = 0' : rules.status === 'done' ? 't.status = 1' : 't.status IN (0, 1)');
  if (rules.listIds.length > 0) {
    where.push(`t.list_id IN ${placeholders(rules.listIds.length)}`);
    params.push(...rules.listIds);
  }
  if (rules.priorities.length > 0) {
    where.push(`t.priority IN ${placeholders(rules.priorities.length)}`);
    params.push(...rules.priorities);
  }
  const rows = await queryTaskItems(db, where.join(' AND '), params, ORDER[rules.sort], MAX_RESULTS * 2);
  return rows.filter((t) => matchesFilter(t, rules, reference)).slice(0, MAX_RESULTS);
}

/** Open-task count per smart list, for the Tasks tab. */
export async function getCustomSmartListCounts(db: SQLiteDatabase, lists: CustomSmartList[]): Promise<Record<string, number>> {
  const counts: Record<string, number> = {};
  for (const l of lists) counts[l.id] = (await getCustomSmartListTasks(db, l.rules)).length;
  return counts;
}
