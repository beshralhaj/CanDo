import { format } from 'date-fns';

import type { SQLiteDatabase } from '@/db/database';
import { getSmartListTasks } from '@/features/tasks/taskRepository';

import type { WidgetTask } from './TodayWidget';

export const WIDGET_NAME = 'TodayTasks';
const MAX_ROWS = 5;

/** Today's open tasks (incl. overdue) in the shape the widget renders. */
export async function loadWidgetTasks(db: SQLiteDatabase): Promise<{ tasks: WidgetTask[]; total: number }> {
  const all = (await getSmartListTasks(db, 'today')).filter((t) => t.status === 0 && t.parentId === null);
  const startToday = new Date().setHours(0, 0, 0, 0);
  const tasks = all.slice(0, MAX_ROWS).map((t) => ({
    id: t.id,
    title: t.title,
    priority: t.priority,
    overdue: t.dueAt !== null && (t.isAllDay ? t.dueAt < startToday : t.dueAt < Date.now()),
    time: t.dueAt === null ? null : t.dueAt < startToday ? format(t.dueAt, 'MMM d') : t.isAllDay ? null : format(t.dueAt, 'HH:mm'),
  }));
  return { tasks, total: all.length };
}
