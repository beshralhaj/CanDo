import { addDays, startOfDay } from 'date-fns';

import { PRIORITIES, type Priority, type TaskListItem } from '@/features/tasks/types';

/**
 * Filter rules used by the Eisenhower Matrix (and reusable for custom smart lists).
 * Stored as JSON in `matrix_views.quadrants` / `smart_lists.rules`.
 * Every non-empty criterion must match (AND); values inside one criterion are OR.
 */
export type DueCondition =
  | { kind: 'any' }
  | { kind: 'none' } // no due date
  | { kind: 'has' } // any due date
  | { kind: 'overdue' }
  | { kind: 'within'; days: number } // overdue, today … today + days - 1
  | { kind: 'beyond'; days: number }; // due on/after today + days

export interface TaskFilter {
  priorities: Priority[];
  due: DueCondition;
  /** Tag names, case-insensitive; empty = any. */
  tags: string[];
  /** List ids; empty = any. */
  listIds: string[];
}

/** Due-window presets offered by the matrix and smart-list editors. */
export const DUE_PRESETS: readonly { label: string; value: DueCondition }[] = [
  { label: 'Any', value: { kind: 'any' } },
  { label: 'Overdue', value: { kind: 'overdue' } },
  { label: 'Today', value: { kind: 'within', days: 1 } },
  { label: '≤ 2 days', value: { kind: 'within', days: 2 } },
  { label: '≤ 7 days', value: { kind: 'within', days: 7 } },
  { label: 'Later', value: { kind: 'beyond', days: 7 } },
  { label: 'Has date', value: { kind: 'has' } },
  { label: 'No date', value: { kind: 'none' } },
];

export const sameDue = (a: DueCondition, b: DueCondition): boolean =>
  a.kind === b.kind && (a.kind === 'within' || a.kind === 'beyond' ? a.days === (b as { days: number }).days : true);

export const EMPTY_FILTER: TaskFilter = { priorities: [], due: { kind: 'any' }, tags: [], listIds: [] };

export function matchesFilter(task: TaskListItem, filter: TaskFilter, reference: Date = new Date()): boolean {
  if (filter.priorities.length > 0 && !filter.priorities.includes(task.priority)) return false;
  if (filter.listIds.length > 0 && !filter.listIds.includes(task.listId)) return false;
  if (filter.tags.length > 0) {
    const names = new Set(task.tags.map((t) => t.name.toLowerCase()));
    if (!filter.tags.some((t) => names.has(t.toLowerCase()))) return false;
  }
  const today = startOfDay(reference).getTime();
  const due = task.dueAt;
  switch (filter.due.kind) {
    case 'any':
      return true;
    case 'none':
      return due === null;
    case 'has':
      return due !== null;
    case 'overdue':
      return due !== null && due < today;
    case 'within':
      return due !== null && due < addDays(new Date(today), Math.max(1, filter.due.days)).getTime();
    case 'beyond':
      return due !== null && due >= addDays(new Date(today), Math.max(0, filter.due.days)).getTime();
  }
}

export function describeFilter(filter: TaskFilter, listNames: Map<string, string> = new Map()): string {
  const parts: string[] = [];
  if (filter.priorities.length > 0 && filter.priorities.length < PRIORITIES.length) {
    const labels = ['none', 'low', 'medium', 'high'];
    parts.push(`priority ${filter.priorities.map((p) => labels[p]).join('/')}`);
  }
  switch (filter.due.kind) {
    case 'none':
      parts.push('no due date');
      break;
    case 'has':
      parts.push('has a due date');
      break;
    case 'overdue':
      parts.push('overdue');
      break;
    case 'within':
      parts.push(filter.due.days === 1 ? 'due today or overdue' : `due within ${filter.due.days} days`);
      break;
    case 'beyond':
      parts.push(`due in ${filter.due.days}+ days or later`);
      break;
    case 'any':
      break;
  }
  if (filter.tags.length > 0) parts.push(filter.tags.map((t) => `#${t}`).join(' or '));
  if (filter.listIds.length > 0) parts.push(`in ${filter.listIds.map((id) => listNames.get(id) ?? 'list').join(', ')}`);
  return parts.length > 0 ? parts.join(' · ') : 'Everything else';
}

function isPriority(v: unknown): v is Priority {
  return v === 0 || v === 1 || v === 2 || v === 3;
}

/** Parses untrusted JSON (from the DB or a backup) into a valid filter. */
export function parseFilter(value: unknown): TaskFilter {
  if (typeof value !== 'object' || value === null) return EMPTY_FILTER;
  const v = value as Record<string, unknown>;
  const priorities = Array.isArray(v.priorities) ? v.priorities.filter(isPriority) : [];
  const tags = Array.isArray(v.tags) ? v.tags.filter((t): t is string => typeof t === 'string') : [];
  const listIds = Array.isArray(v.listIds) ? v.listIds.filter((t): t is string => typeof t === 'string') : [];
  let due: DueCondition = { kind: 'any' };
  if (typeof v.due === 'object' && v.due !== null) {
    const d = v.due as Record<string, unknown>;
    const days = typeof d.days === 'number' && Number.isFinite(d.days) ? Math.max(0, Math.round(d.days)) : 2;
    if (d.kind === 'none' || d.kind === 'has' || d.kind === 'overdue' || d.kind === 'any') due = { kind: d.kind };
    else if (d.kind === 'within') due = { kind: 'within', days: Math.max(1, days) };
    else if (d.kind === 'beyond') due = { kind: 'beyond', days };
  }
  return { priorities, due, tags, listIds };
}
