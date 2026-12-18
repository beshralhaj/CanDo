import { addDays, format, parseISO, startOfDay } from 'date-fns';

import { logActivity } from '@/db/activity';
import { newId, now, type SQLiteDatabase } from '@/db/database';
import { awardXp, revokeXp, XP_RULES } from '@/features/stats/xp';
import { parseRRule, WEEKDAYS, type Weekday } from '@/features/tasks/recurrence';

export type HabitStatus = 'done' | 'partial' | 'skipped' | 'missed';

export interface Habit {
  id: string;
  name: string;
  icon: string | null;
  color: string | null;
  rrule: string;
  goalPerDay: number;
  unit: string | null;
  reminderTime: string | null;
  startDate: string;
  archivedAt: number | null;
}

export interface HabitLog {
  day: string;
  status: HabitStatus;
  count: number;
}

export interface HabitSummary extends Habit {
  todayScheduled: boolean;
  todayLog: HabitLog | null;
  currentStreak: number;
  bestStreak: number;
  /** done / scheduled over the last 30 days (skips excluded). */
  rate30: number;
  /** Last 7 days, oldest first. */
  week: { day: string; scheduled: boolean; status: HabitStatus | null }[];
}

interface HabitRow {
  id: string;
  name: string;
  icon: string | null;
  color: string | null;
  rrule: string;
  goal_per_day: number;
  unit: string | null;
  reminder_time: string | null;
  start_date: string;
  archived_at: number | null;
}

const toHabit = (r: HabitRow): Habit => ({
  id: r.id,
  name: r.name,
  icon: r.icon,
  color: r.color,
  rrule: r.rrule,
  goalPerDay: r.goal_per_day,
  unit: r.unit,
  reminderTime: r.reminder_time,
  startDate: r.start_date,
  archivedAt: r.archived_at,
});

export const dayKey = (d: Date): string => format(d, 'yyyy-MM-dd');

/** Weekdays a habit is due on; empty = every day. */
export function habitDays(rrule: string): Weekday[] {
  const rule = parseRRule(rrule);
  return rule && rule.freq === 'WEEKLY' ? rule.byDay : [];
}

export function isScheduled(habit: Pick<Habit, 'rrule' | 'startDate'>, day: string): boolean {
  if (day < habit.startDate) return false;
  const days = habitDays(habit.rrule);
  if (days.length === 0) return true;
  return days.includes(WEEKDAYS[parseISO(day).getDay()]);
}

/**
 * Current streak, counted back from today. Skipped days are neutral; today does not
 * break the streak until it is over; partial / missed / empty past days end it.
 */
export function currentStreak(habit: Pick<Habit, 'rrule' | 'startDate'>, logs: Map<string, HabitLog>, today: Date = new Date()): number {
  let streak = 0;
  const todayKey = dayKey(today);
  for (let d = startOfDay(today); ; d = addDays(d, -1)) {
    const key = dayKey(d);
    if (key < habit.startDate) break;
    if (!isScheduled(habit, key)) continue;
    const status = logs.get(key)?.status;
    if (status === 'done') streak += 1;
    else if (status === 'skipped') continue;
    else if (key === todayKey) continue;
    else break;
  }
  return streak;
}

export function bestStreak(habit: Pick<Habit, 'rrule' | 'startDate'>, logs: Map<string, HabitLog>, today: Date = new Date()): number {
  let best = 0;
  let run = 0;
  const todayKey = dayKey(today);
  for (let d = parseISO(habit.startDate); dayKey(d) <= todayKey; d = addDays(d, 1)) {
    const key = dayKey(d);
    if (!isScheduled(habit, key)) continue;
    const status = logs.get(key)?.status;
    if (status === 'done') {
      run += 1;
      best = Math.max(best, run);
    } else if (status === 'skipped' || key === todayKey) {
      continue;
    } else run = 0;
  }
  return best;
}

export function completionRate(habit: Pick<Habit, 'rrule' | 'startDate'>, logs: Map<string, HabitLog>, days: number, today: Date = new Date()): number {
  let scheduled = 0;
  let done = 0;
  const todayKey = dayKey(today);
  for (let i = 0; i < days; i += 1) {
    const key = dayKey(addDays(startOfDay(today), -i));
    if (!isScheduled(habit, key)) continue;
    const status = logs.get(key)?.status;
    if (status === 'skipped') continue;
    if (key === todayKey && status !== 'done') continue;
    scheduled += 1;
    if (status === 'done') done += 1;
  }
  return scheduled === 0 ? 0 : done / scheduled;
}

async function getLogs(db: SQLiteDatabase, habitId: string): Promise<Map<string, HabitLog>> {
  const rows = await db.getAllAsync<HabitLog>('SELECT day, status, count FROM habit_logs WHERE habit_id = ?', habitId);
  return new Map(rows.map((r) => [r.day, r]));
}

function summarise(habit: Habit, logs: Map<string, HabitLog>, today: Date): HabitSummary {
  const todayKey = dayKey(today);
  const week = Array.from({ length: 7 }, (_, i) => {
    const key = dayKey(addDays(startOfDay(today), i - 6));
    return { day: key, scheduled: isScheduled(habit, key), status: logs.get(key)?.status ?? null };
  });
  return {
    ...habit,
    todayScheduled: isScheduled(habit, todayKey),
    todayLog: logs.get(todayKey) ?? null,
    currentStreak: currentStreak(habit, logs, today),
    bestStreak: bestStreak(habit, logs, today),
    rate30: completionRate(habit, logs, 30, today),
    week,
  };
}

export async function getHabitSummaries(db: SQLiteDatabase, options: { includeArchived?: boolean } = {}, today: Date = new Date()): Promise<HabitSummary[]> {
  const rows = await db.getAllAsync<HabitRow>(
    `SELECT * FROM habits ${options.includeArchived ? '' : 'WHERE archived_at IS NULL'} ORDER BY archived_at IS NOT NULL, sort_order, created_at`,
  );
  const out: HabitSummary[] = [];
  for (const row of rows) out.push(summarise(toHabit(row), await getLogs(db, row.id), today));
  return out;
}

export async function getHabitDetail(db: SQLiteDatabase, id: string, today: Date = new Date()): Promise<{ summary: HabitSummary; logs: HabitLog[] } | null> {
  const row = await db.getFirstAsync<HabitRow>('SELECT * FROM habits WHERE id = ?', id);
  if (!row) return null;
  const logs = await getLogs(db, id);
  return { summary: summarise(toHabit(row), logs, today), logs: [...logs.values()] };
}

export interface HabitInput {
  name: string;
  icon: string | null;
  color: string | null;
  /** Empty = every day. */
  days: Weekday[];
  goalPerDay: number;
  unit: string | null;
  reminderTime: string | null;
}

const rruleFor = (days: Weekday[]): string => (days.length === 0 || days.length === 7 ? 'FREQ=DAILY' : `FREQ=WEEKLY;BYDAY=${days.join(',')}`);

export async function createHabit(db: SQLiteDatabase, input: HabitInput, today: Date = new Date()): Promise<string> {
  const id = newId();
  const t = now();
  const max = await db.getFirstAsync<{ m: number | null }>('SELECT MAX(sort_order) AS m FROM habits');
  await db.runAsync(
    `INSERT INTO habits (id, name, icon, color, rrule, goal_per_day, unit, reminder_time, start_date, sort_order, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    id,
    input.name.trim(),
    input.icon,
    input.color,
    rruleFor(input.days),
    Math.max(1, Math.round(input.goalPerDay)),
    input.unit,
    input.reminderTime,
    dayKey(today),
    (max?.m ?? 0) + 1,
    t,
    t,
  );
  await logActivity(db, 'habit', id, 'create', { name: input.name });
  return id;
}

export async function updateHabit(db: SQLiteDatabase, id: string, input: HabitInput): Promise<void> {
  await db.runAsync(
    'UPDATE habits SET name = ?, icon = ?, color = ?, rrule = ?, goal_per_day = ?, unit = ?, reminder_time = ?, updated_at = ? WHERE id = ?',
    input.name.trim(),
    input.icon,
    input.color,
    rruleFor(input.days),
    Math.max(1, Math.round(input.goalPerDay)),
    input.unit,
    input.reminderTime,
    now(),
    id,
  );
  await logActivity(db, 'habit', id, 'update');
}

export async function setHabitArchived(db: SQLiteDatabase, id: string, archived: boolean): Promise<void> {
  await db.runAsync('UPDATE habits SET archived_at = ?, updated_at = ? WHERE id = ?', archived ? now() : null, now(), id);
}

export async function deleteHabit(db: SQLiteDatabase, id: string): Promise<void> {
  await db.withTransactionAsync(async () => {
    await db.runAsync("DELETE FROM xp_events WHERE source IN ('habit', 'streak') AND source_id LIKE ?", `${id}:%`);
    await db.runAsync('DELETE FROM habits WHERE id = ?', id);
    await logActivity(db, 'habit', id, 'delete');
  });
}

const STREAK_MILESTONES = [7, 30, 100, 365] as const;

/** Sets (or clears, with status null) one day's log and keeps XP in step. */
export async function setHabitLog(db: SQLiteDatabase, habitId: string, day: string, status: HabitStatus | null, count = 1): Promise<void> {
  await db.withTransactionAsync(async () => {
    const xpId = `${habitId}:${day}`;
    if (status === null) {
      await db.runAsync('DELETE FROM habit_logs WHERE habit_id = ? AND day = ?', habitId, day);
    } else {
      await db.runAsync(
        `INSERT INTO habit_logs (id, habit_id, day, status, count, created_at) VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(habit_id, day) DO UPDATE SET status = excluded.status, count = excluded.count`,
        newId(),
        habitId,
        day,
        status,
        Math.max(0, count),
        now(),
      );
    }
    await revokeXp(db, 'habit', xpId);
    if (status === 'done') {
      await awardXp(db, 'habit', xpId, XP_RULES.habit);
      const row = await db.getFirstAsync<HabitRow>('SELECT * FROM habits WHERE id = ?', habitId);
      if (row) {
        const streak = currentStreak(toHabit(row), await getLogs(db, habitId));
        for (const m of STREAK_MILESTONES) {
          if (streak < m) continue;
          const key = `${habitId}:streak:${m}`;
          const has = await db.getFirstAsync<{ id: string }>("SELECT id FROM xp_events WHERE source = 'streak' AND source_id = ?", key);
          if (!has) await awardXp(db, 'streak', key, XP_RULES.streakMilestone);
        }
      }
    }
  });
}

/** One tap on the Today/Habits screens: count up toward the goal, or toggle for single-check habits. */
export async function tapHabitToday(db: SQLiteDatabase, habit: Pick<HabitSummary, 'id' | 'goalPerDay' | 'todayLog'>, today: Date = new Date()): Promise<void> {
  const day = dayKey(today);
  const log = habit.todayLog;
  if (habit.goalPerDay <= 1) {
    await setHabitLog(db, habit.id, day, log?.status === 'done' ? null : 'done');
    return;
  }
  const current = log && (log.status === 'done' || log.status === 'partial') ? log.count : 0;
  const next = current >= habit.goalPerDay ? 0 : current + 1;
  await setHabitLog(db, habit.id, day, next === 0 ? null : next >= habit.goalPerDay ? 'done' : 'partial', next);
}

/** Cycles a past day in the heat map: empty → done → skipped → missed → empty. */
export async function cycleHabitDay(db: SQLiteDatabase, habitId: string, day: string, current: HabitStatus | null, goal: number): Promise<void> {
  const next: HabitStatus | null = current === null || current === 'partial' ? 'done' : current === 'done' ? 'skipped' : current === 'skipped' ? 'missed' : null;
  await setHabitLog(db, habitId, day, next, next === 'done' ? goal : 1);
}

export async function getBestStreakOverall(db: SQLiteDatabase): Promise<number> {
  const habits = await getHabitSummaries(db, { includeArchived: true });
  return habits.reduce((m, h) => Math.max(m, h.bestStreak), 0);
}
