import { newId, type SQLiteDatabase } from '@/db/database';
import { awardXp, XP_RULES } from '@/features/stats/xp';

export type FocusMode = 'pomodoro' | 'stopwatch';
export type FocusPhase = 'work' | 'short_break' | 'long_break';

export interface FocusSessionInput {
  taskId: string | null;
  mode: FocusMode;
  phase: FocusPhase;
  startedAt: number;
  endedAt: number;
  durationSec: number;
  /** A pomodoro that ran to the end (stopwatch sessions are always "completed"). */
  completed: boolean;
}

/** Stores a finished session and credits the linked task + XP (work phases only). */
export async function recordFocusSession(db: SQLiteDatabase, input: FocusSessionInput): Promise<string | null> {
  const duration = Math.max(0, Math.round(input.durationSec));
  if (duration < 30) return null; // ignore accidental taps
  const id = newId();
  await db.withTransactionAsync(async () => {
    await db.runAsync(
      `INSERT INTO focus_sessions (id, task_id, mode, phase, started_at, ended_at, duration_sec, completed)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      id,
      input.taskId,
      input.mode,
      input.phase,
      input.startedAt,
      input.endedAt,
      duration,
      input.completed ? 1 : 0,
    );
    if (input.phase !== 'work') return;
    if (input.taskId) {
      await db.runAsync(
        'UPDATE tasks SET actual_focus_sec = actual_focus_sec + ?, actual_pomodoros = actual_pomodoros + ? WHERE id = ?',
        duration,
        input.mode === 'pomodoro' && input.completed ? 1 : 0,
        input.taskId,
      );
    }
    const points =
      input.mode === 'pomodoro'
        ? input.completed
          ? XP_RULES.pomodoro
          : Math.floor((duration / 60) * XP_RULES.stopwatchPerMinute)
        : Math.min(120, Math.floor((duration / 60) * XP_RULES.stopwatchPerMinute));
    await awardXp(db, 'focus', id, points);
  });
  return id;
}

export interface FocusDaySummary {
  sessions: number;
  pomodoros: number;
  focusSec: number;
}

export async function getFocusSummary(db: SQLiteDatabase, from: number, to: number): Promise<FocusDaySummary> {
  const row = await db.getFirstAsync<{ sessions: number; poms: number | null; sec: number | null }>(
    `SELECT COUNT(*) AS sessions,
            SUM(CASE WHEN mode = 'pomodoro' AND completed = 1 THEN 1 ELSE 0 END) AS poms,
            SUM(duration_sec) AS sec
       FROM focus_sessions WHERE phase = 'work' AND started_at >= ? AND started_at < ?`,
    from,
    to,
  );
  return { sessions: row?.sessions ?? 0, pomodoros: row?.poms ?? 0, focusSec: row?.sec ?? 0 };
}

export interface FocusLogEntry {
  id: string;
  taskTitle: string | null;
  mode: FocusMode;
  startedAt: number;
  durationSec: number;
  completed: boolean;
}

export async function getRecentSessions(db: SQLiteDatabase, limit = 20): Promise<FocusLogEntry[]> {
  const rows = await db.getAllAsync<{ id: string; title: string | null; mode: FocusMode; started_at: number; duration_sec: number; completed: number }>(
    `SELECT f.id, t.title, f.mode, f.started_at, f.duration_sec, f.completed
       FROM focus_sessions f LEFT JOIN tasks t ON t.id = f.task_id
      WHERE f.phase = 'work' ORDER BY f.started_at DESC LIMIT ?`,
    limit,
  );
  return rows.map((r) => ({ id: r.id, taskTitle: r.title, mode: r.mode, startedAt: r.started_at, durationSec: r.duration_sec, completed: r.completed === 1 }));
}
