import { addDays, format, startOfWeek } from 'date-fns';

import type { SQLiteDatabase } from '@/db/database';
import { getHabitSummaries, isScheduled } from '@/features/habits/habitRepository';

import { getTotalXp, levelFor, type LevelInfo } from './xp';

export interface DayStat {
  day: string;
  label: string;
  completed: number;
  focusMin: number;
}

export interface Breakdown {
  name: string;
  color: string | null;
  count: number;
}

export interface WeeklyStats {
  from: number;
  to: number;
  days: DayStat[];
  completed: number;
  /** Tasks due this week that are done / all tasks due this week. */
  completionRate: number;
  dueThisWeek: number;
  focusMin: number;
  pomodoros: number;
  byList: Breakdown[];
  byTag: Breakdown[];
  habitRate: number;
  xpThisWeek: number;
  level: LevelInfo;
}

export function weekRange(reference: Date, weekStartsOn: 0 | 1, offsetWeeks = 0): { from: Date; to: Date } {
  const from = addDays(startOfWeek(reference, { weekStartsOn }), offsetWeeks * 7);
  return { from, to: addDays(from, 7) };
}

export async function getWeeklyStats(db: SQLiteDatabase, from: Date, to: Date): Promise<WeeklyStats> {
  const f = from.getTime();
  const t = to.getTime();
  const days: DayStat[] = [];
  for (let d = from; d < to; d = addDays(d, 1)) {
    days.push({ day: format(d, 'yyyy-MM-dd'), label: format(d, 'EEEEE'), completed: 0, focusMin: 0 });
  }
  const indexOf = (ms: number) => Math.floor((ms - f) / 86400000);

  const done = await db.getAllAsync<{ completed_at: number }>(
    'SELECT completed_at FROM tasks WHERE status = 1 AND deleted_at IS NULL AND completed_at >= ? AND completed_at < ?',
    f,
    t,
  );
  for (const r of done) {
    const i = indexOf(r.completed_at);
    if (days[i]) days[i].completed += 1;
  }

  const focus = await db.getAllAsync<{ started_at: number; duration_sec: number; poms: number }>(
    `SELECT started_at, duration_sec, CASE WHEN mode = 'pomodoro' AND completed = 1 THEN 1 ELSE 0 END AS poms
       FROM focus_sessions WHERE phase = 'work' AND started_at >= ? AND started_at < ?`,
    f,
    t,
  );
  let pomodoros = 0;
  let focusSec = 0;
  for (const r of focus) {
    const i = indexOf(r.started_at);
    if (days[i]) days[i].focusMin += r.duration_sec / 60;
    pomodoros += r.poms;
    focusSec += r.duration_sec;
  }

  const due = await db.getFirstAsync<{ total: number; done: number | null }>(
    `SELECT COUNT(*) AS total, SUM(CASE WHEN status = 1 THEN 1 ELSE 0 END) AS done
       FROM tasks WHERE deleted_at IS NULL AND status IN (0, 1) AND due_at >= ? AND due_at < ?`,
    f,
    t,
  );

  const byList = await db.getAllAsync<Breakdown>(
    `SELECT l.name AS name, l.color AS color, COUNT(*) AS count
       FROM tasks t JOIN lists l ON l.id = t.list_id
      WHERE t.status = 1 AND t.deleted_at IS NULL AND t.completed_at >= ? AND t.completed_at < ?
      GROUP BY l.id ORDER BY count DESC LIMIT 8`,
    f,
    t,
  );
  const byTag = await db.getAllAsync<Breakdown>(
    `SELECT tg.name AS name, tg.color AS color, COUNT(*) AS count
       FROM tasks t JOIN task_tags tt ON tt.task_id = t.id JOIN tags tg ON tg.id = tt.tag_id
      WHERE t.status = 1 AND t.deleted_at IS NULL AND t.completed_at >= ? AND t.completed_at < ?
      GROUP BY tg.id ORDER BY count DESC LIMIT 8`,
    f,
    t,
  );

  // Habit adherence across the week (only days that have happened).
  const habits = await getHabitSummaries(db);
  let scheduled = 0;
  let habitDone = 0;
  const today = format(new Date(), 'yyyy-MM-dd');
  for (const h of habits) {
    const logs = await db.getAllAsync<{ day: string; status: string }>(
      'SELECT day, status FROM habit_logs WHERE habit_id = ? AND day >= ? AND day < ?',
      h.id,
      days[0].day,
      format(to, 'yyyy-MM-dd'),
    );
    const byDay = new Map(logs.map((l) => [l.day, l.status]));
    for (const d of days) {
      if (d.day > today || !isScheduled(h, d.day)) continue;
      const status = byDay.get(d.day);
      if (status === 'skipped') continue;
      if (d.day === today && status !== 'done') continue;
      scheduled += 1;
      if (status === 'done') habitDone += 1;
    }
  }

  const xpWeek = await db.getFirstAsync<{ n: number | null }>('SELECT SUM(points) AS n FROM xp_events WHERE created_at >= ? AND created_at < ?', f, t);

  return {
    from: f,
    to: t,
    days: days.map((d) => ({ ...d, focusMin: Math.round(d.focusMin) })),
    completed: done.length,
    completionRate: due && due.total > 0 ? (due.done ?? 0) / due.total : 0,
    dueThisWeek: due?.total ?? 0,
    focusMin: Math.round(focusSec / 60),
    pomodoros,
    byList,
    byTag,
    habitRate: scheduled === 0 ? 0 : habitDone / scheduled,
    xpThisWeek: xpWeek?.n ?? 0,
    level: levelFor(await getTotalXp(db)),
  };
}
