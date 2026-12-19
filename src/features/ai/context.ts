import { addDays, format, startOfDay } from 'date-fns';

import type { SQLiteDatabase } from '@/db/database';
import { getEventsInRange, getUnscheduledTasks } from '@/features/calendar/calendarRepository';
import { getFocusSummary } from '@/features/focus/focusRepository';
import { getHabitSummaries } from '@/features/habits/habitRepository';
import { getLists } from '@/features/lists/listRepository';
import { getTagDetails } from '@/features/tasks/taskDetailsRepository';
import { queryTaskItems } from '@/features/tasks/taskRepository';
import { PRIORITY_LABELS, type TaskListItem } from '@/features/tasks/types';

/**
 * Builds the compact, token-friendly snapshot of the user's data that Kova sees.
 * Tasks carry a short ref (first 8 chars of the id) so Kova can propose reschedules
 * that we can resolve back to real rows.
 */
export interface ContextToggles {
  tasks: boolean;
  lists: boolean;
  habits: boolean;
}

export const taskRef = (id: string) => id.replace(/-/g, '').slice(0, 8);

function when(ms: number, allDay: boolean): string {
  return allDay ? format(ms, 'EEE MMM d') : format(ms, 'EEE MMM d HH:mm');
}

function taskLine(t: TaskListItem): string {
  const bits = [`[${taskRef(t.id)}] "${t.title.replace(/"/g, "'")}"`];
  if (t.dueAt !== null) bits.push(`due ${when(t.dueAt, t.isAllDay)}`);
  if (t.priority > 0) bits.push(PRIORITY_LABELS[t.priority].toLowerCase());
  if (t.durationMin) bits.push(`${t.durationMin} min`);
  if (t.estimatedPomodoros > 0) bits.push(`${t.estimatedPomodoros} pomodoros`);
  if (t.tags.length > 0) bits.push(t.tags.map((g) => `#${g.name}`).join(' '));
  if (t.childCount > 0) bits.push(`${t.childDoneCount}/${t.childCount} subtasks`);
  bits.push(`list ${t.listName}`);
  return `- ${bits.join(' · ')}`;
}

export async function buildContext(
  db: SQLiteDatabase,
  toggles: ContextToggles,
  workHours: { start: string; end: string },
  reference: Date = new Date(),
): Promise<string> {
  const today = startOfDay(reference);
  const tomorrow = addDays(today, 1).getTime();
  const weekEnd = addDays(today, 8).getTime();
  const offsetMin = -reference.getTimezoneOffset();
  const tz = `UTC${offsetMin >= 0 ? '+' : '-'}${String(Math.floor(Math.abs(offsetMin) / 60)).padStart(2, '0')}:${String(Math.abs(offsetMin) % 60).padStart(2, '0')}`;
  const out: string[] = [
    `Now: ${format(reference, "EEEE, MMMM d, yyyy 'at' HH:mm")} (${tz}). Week starts Monday.`,
    `Working hours: ${workHours.start}–${workHours.end}.`,
  ];

  if (toggles.tasks) {
    const open = 't.status = 0 AND t.deleted_at IS NULL';
    const overdue = await queryTaskItems(db, `${open} AND t.due_at < ?`, [today.getTime()], 't.due_at', 30);
    const dueToday = await queryTaskItems(
      db,
      `${open} AND t.due_at >= ? AND t.due_at < ?`,
      [today.getTime(), tomorrow],
      't.is_all_day DESC, t.due_at, t.priority DESC',
      60,
    );
    const upcoming = await queryTaskItems(db, `${open} AND t.due_at >= ? AND t.due_at < ?`, [tomorrow, weekEnd], 't.due_at', 60);
    const unscheduled = await getUnscheduledTasks(db, 40);
    const doneToday = await queryTaskItems(db, 't.status = 1 AND t.deleted_at IS NULL AND t.completed_at >= ?', [today.getTime()], 't.completed_at DESC', 20);
    const focus = await getFocusSummary(db, today.getTime(), tomorrow);
    out.push('', `## Tasks (completed today: ${doneToday.length}${doneToday.length === 20 ? '+' : ''}; focused today: ${Math.round(focus.focusSec / 60)} min)`);
    if (doneToday.length > 0) out.push('### Done today', ...doneToday.map((t) => `- ✓ "${t.title.replace(/"/g, "'")}"`));
    out.push(`### Overdue (${overdue.length})`, ...(overdue.length ? overdue.map(taskLine) : ['- none']));
    out.push(`### Due today (${dueToday.length})`, ...(dueToday.length ? dueToday.map(taskLine) : ['- none']));
    out.push(`### Next 7 days (${upcoming.length})`, ...(upcoming.length ? upcoming.map(taskLine) : ['- none']));
    out.push(`### Unscheduled, by priority (${unscheduled.length})`, ...(unscheduled.length ? unscheduled.map(taskLine) : ['- none']));

    const events = await getEventsInRange(db, today.getTime(), weekEnd);
    if (events.length > 0) {
      out.push('### Calendar events (busy time)');
      for (const e of events.slice(0, 50)) {
        out.push(
          `- ${e.isAllDay ? `${format(e.startAt, 'EEE MMM d')} all day` : `${when(e.startAt, false)}–${e.endAt ? format(e.endAt, 'HH:mm') : '?'}`} · ${e.title}`,
        );
      }
    }
  }

  if (toggles.lists) {
    const lists = await getLists(db);
    out.push('', '## Lists', ...lists.map((l) => `- ${l.name} (${l.openCount} open)`));
    const tags = await getTagDetails(db);
    if (tags.length > 0) {
      out.push(
        '',
        '## Tags',
        ...tags.map((t) => `- #${t.name} (${t.openCount} open)${t.description ? `: ${t.description.replace(/\s+/g, ' ').slice(0, 160)}` : ''}`),
      );
    }
  }

  if (toggles.habits) {
    const habits = await getHabitSummaries(db, {}, reference);
    if (habits.length > 0) {
      out.push('', '## Habits today');
      for (const h of habits) {
        const status = !h.todayScheduled
          ? 'not scheduled today'
          : h.todayLog?.status === 'done'
            ? 'done'
            : `not done yet${h.goalPerDay > 1 ? ` (${h.todayLog?.count ?? 0}/${h.goalPerDay}${h.unit ? ` ${h.unit}` : ''})` : ''}`;
        out.push(`- ${h.name}: ${status} · streak ${h.currentStreak}`);
      }
    }
  }
  return out.join('\n');
}
