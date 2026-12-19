import { addDays, format, startOfDay } from 'date-fns';

import type { SQLiteDatabase } from '@/db/database';
import { getFocusSummary } from '@/features/focus/focusRepository';
import { getHabitSummaries } from '@/features/habits/habitRepository';
import { getSmartListTasks } from '@/features/tasks/taskRepository';

import type { FocusWidgetData } from './FocusWidget';
import type { WidgetHabit } from './HabitsWidget';
import type { ProgressWidgetData } from './ProgressWidget';
import type { WidgetTask } from './TodayWidget';

/** Widget names, as registered in app.json (react-native-android-widget plugin). */
export const WIDGET_NAME = 'TodayTasks';
export const FOCUS_WIDGET = 'FocusTimer';
export const PROGRESS_WIDGET = 'Progress';
export const HABITS_WIDGET = 'Habits';
export const ALL_WIDGETS = [WIDGET_NAME, FOCUS_WIDGET, PROGRESS_WIDGET, HABITS_WIDGET] as const;
export type WidgetName = (typeof ALL_WIDGETS)[number];

const MAX_ROWS = 5;
const HABIT_COLOR = '#2C3E50';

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

export async function loadFocusData(db: SQLiteDatabase, now: Date = new Date()): Promise<FocusWidgetData> {
  const start = startOfDay(now).getTime();
  const summary = await getFocusSummary(db, start, addDays(new Date(start), 1).getTime());
  return { focusMin: Math.round(summary.focusSec / 60), pomodoros: summary.pomodoros, sessions: summary.sessions };
}

export async function loadProgressData(db: SQLiteDatabase, now: Date = new Date()): Promise<ProgressWidgetData> {
  const today = startOfDay(now);
  const weekStart = addDays(today, -6).getTime();
  const rows = await db.getAllAsync<{ day: string; n: number }>(
    `SELECT strftime('%Y-%m-%d', completed_at / 1000, 'unixepoch', 'localtime') AS day, COUNT(*) AS n
       FROM tasks WHERE status = 1 AND deleted_at IS NULL AND completed_at >= ? GROUP BY day`,
    weekStart,
  );
  const byDay = new Map(rows.map((r) => [r.day, r.n]));
  const week = Array.from({ length: 7 }, (_, i) => {
    const d = addDays(today, i - 6);
    return { label: format(d, 'EEEEE'), count: byDay.get(format(d, 'yyyy-MM-dd')) ?? 0 };
  });
  const open = (await getSmartListTasks(db, 'today', now)).filter((t) => t.status === 0 && t.parentId === null).length;
  const doneToday = week[6].count;
  const focus = await loadFocusData(db, now);
  const habits = await getHabitSummaries(db, {}, now);
  return {
    doneToday,
    totalToday: doneToday + open,
    focusMin: focus.focusMin,
    bestStreak: habits.reduce((m, h) => Math.max(m, h.currentStreak), 0),
    week,
  };
}

export async function loadHabitsData(db: SQLiteDatabase, now: Date = new Date()): Promise<{ habits: WidgetHabit[] }> {
  const habits = (await getHabitSummaries(db, {}, now)).filter((h) => h.todayScheduled).slice(0, MAX_ROWS);
  return {
    habits: habits.map((h) => ({
      id: h.id,
      name: h.name,
      done: h.todayLog?.status === 'done',
      progress: h.goalPerDay > 1 ? `${Math.min(h.todayLog?.count ?? 0, h.goalPerDay)}/${h.goalPerDay}` : null,
      streak: h.currentStreak,
      color: h.color ?? HABIT_COLOR,
    })),
  };
}
