import { addDays, startOfDay } from 'date-fns';

import type { BindParams } from '@/db/database';
import { SYSTEM_IDS } from '@/db/schema';

export const SMART_LIST_KEYS = [
  'inbox',
  'today',
  'tomorrow',
  'next7',
  'high',
  'completed',
  'trash',
] as const;
export type SmartListKey = (typeof SMART_LIST_KEYS)[number];

export interface SmartListDefinition {
  key: SmartListKey;
  title: string;
  /** Ionicons glyph name. */
  icon: 'file-tray' | 'today' | 'sunny' | 'calendar' | 'flag' | 'checkmark-done' | 'trash';
  /** Theme accent key. */
  tint: 'primary' | 'success' | 'warning' | 'info' | 'danger' | 'muted';
  /** Whether new tasks can be added directly from this view. */
  canAdd: boolean;
}

export const SMART_LISTS: Record<SmartListKey, SmartListDefinition> = {
  inbox: { key: 'inbox', title: 'Inbox', icon: 'file-tray', tint: 'primary', canAdd: true },
  today: { key: 'today', title: 'Today', icon: 'today', tint: 'success', canAdd: true },
  tomorrow: { key: 'tomorrow', title: 'Tomorrow', icon: 'sunny', tint: 'warning', canAdd: true },
  next7: { key: 'next7', title: 'Next 7 Days', icon: 'calendar', tint: 'info', canAdd: true },
  high: { key: 'high', title: 'High Priority', icon: 'flag', tint: 'danger', canAdd: true },
  completed: { key: 'completed', title: 'Completed', icon: 'checkmark-done', tint: 'muted', canAdd: false },
  trash: { key: 'trash', title: 'Trash', icon: 'trash', tint: 'muted', canAdd: false },
};

export function isSmartListKey(value: string): value is SmartListKey {
  return (SMART_LIST_KEYS as readonly string[]).includes(value);
}

export interface SmartListQuery {
  where: string;
  params: BindParams;
  orderBy: string;
}

const OPEN = 't.status = 0 AND t.deleted_at IS NULL';
const DEFAULT_ORDER =
  't.status, CASE WHEN t.due_at IS NULL THEN 1 ELSE 0 END, t.due_at, t.priority DESC, t.sort_order, t.created_at';

/** WHERE / ORDER BY for a built-in smart list, relative to `reference` (local time). */
export function smartListQuery(key: SmartListKey, reference: Date = new Date()): SmartListQuery {
  const today = startOfDay(reference);
  const tomorrow = addDays(today, 1).getTime();
  const dayAfter = addDays(today, 2).getTime();
  const in7 = addDays(today, 7).getTime();

  switch (key) {
    case 'inbox':
      return { where: `${OPEN} AND t.list_id = ? AND t.parent_id IS NULL`, params: [SYSTEM_IDS.inboxList], orderBy: DEFAULT_ORDER };
    case 'today': // due today or overdue
      return { where: `${OPEN} AND t.due_at IS NOT NULL AND t.due_at < ?`, params: [tomorrow], orderBy: DEFAULT_ORDER };
    case 'tomorrow':
      return { where: `${OPEN} AND t.due_at >= ? AND t.due_at < ?`, params: [tomorrow, dayAfter], orderBy: DEFAULT_ORDER };
    case 'next7': // overdue + today + next 6 days
      return { where: `${OPEN} AND t.due_at IS NOT NULL AND t.due_at < ?`, params: [in7], orderBy: DEFAULT_ORDER };
    case 'high':
      return { where: `${OPEN} AND t.priority = 3`, params: [], orderBy: DEFAULT_ORDER };
    case 'completed':
      return { where: 't.status = 1 AND t.deleted_at IS NULL', params: [], orderBy: 't.completed_at DESC' };
    case 'trash': // top-most deleted rows only; children come back with their parent
      return {
        where: `t.deleted_at IS NOT NULL AND (t.parent_id IS NULL OR NOT EXISTS (
                  SELECT 1 FROM tasks p WHERE p.id = t.parent_id AND p.deleted_at = t.deleted_at))`,
        params: [],
        orderBy: 't.deleted_at DESC',
      };
  }
}

export const USER_LIST_ORDER = DEFAULT_ORDER;
