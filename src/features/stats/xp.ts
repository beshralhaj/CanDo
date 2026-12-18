import { newId, now, type SQLiteDatabase } from '@/db/database';

export type XpSource = 'task' | 'habit' | 'focus' | 'streak' | 'achievement';

/** XP rules — tuned so a solid day (8 tasks, 4 pomodoros, 3 habits) is ~250 XP. */
export const XP_RULES = {
  taskBase: 10,
  taskPerPriority: 5,
  pomodoro: 15,
  stopwatchPerMinute: 0.5,
  habit: 5,
  streakMilestone: 50,
} as const;

/** Writes one XP event. Safe inside or outside a transaction. */
export async function awardXp(db: SQLiteDatabase, source: XpSource, sourceId: string | null, points: number): Promise<void> {
  if (points <= 0) return;
  await db.runAsync(
    'INSERT INTO xp_events (id, source, source_id, points, created_at) VALUES (?, ?, ?, ?, ?)',
    newId(),
    source,
    sourceId,
    Math.round(points),
    now(),
  );
}

/** Removes XP previously granted for a source (e.g. a task marked not done again). */
export async function revokeXp(db: SQLiteDatabase, source: XpSource, sourceId: string): Promise<void> {
  await db.runAsync('DELETE FROM xp_events WHERE source = ? AND source_id = ?', source, sourceId);
}

export async function getTotalXp(db: SQLiteDatabase): Promise<number> {
  const row = await db.getFirstAsync<{ total: number | null }>('SELECT SUM(points) AS total FROM xp_events');
  return row?.total ?? 0;
}

export interface LevelInfo {
  level: number;
  /** XP earned inside the current level. */
  into: number;
  /** XP needed to finish the current level. */
  needed: number;
  progress: number;
  total: number;
}

/** Level n → n+1 costs 100·n XP (L1→2: 100, L2→3: 200 …). */
export function levelFor(totalXp: number): LevelInfo {
  let level = 1;
  let remaining = Math.max(0, totalXp);
  while (remaining >= level * 100) {
    remaining -= level * 100;
    level += 1;
  }
  const needed = level * 100;
  return { level, into: remaining, needed, progress: remaining / needed, total: totalXp };
}

export const LEVEL_TITLES = ['Starter', 'Doer', 'Achiever', 'Planner', 'Finisher', 'Strategist', 'Momentum', 'Master', 'Legend'] as const;

export function levelTitle(level: number): string {
  return LEVEL_TITLES[Math.min(LEVEL_TITLES.length - 1, Math.floor((level - 1) / 2))];
}

// ───────────────────────── Achievements ─────────────────────────

export interface AchievementDef {
  key: string;
  title: string;
  description: string;
  icon: string;
  target: number;
}

export const ACHIEVEMENTS: readonly AchievementDef[] = [
  { key: 'first_task', title: 'First step', description: 'Complete your first task', icon: 'checkmark-circle', target: 1 },
  { key: 'tasks_50', title: 'Getting it done', description: 'Complete 50 tasks', icon: 'ribbon', target: 50 },
  { key: 'tasks_500', title: 'Unstoppable', description: 'Complete 500 tasks', icon: 'trophy', target: 500 },
  { key: 'focus_10h', title: 'Deep worker', description: 'Focus for 10 hours', icon: 'timer', target: 600 },
  { key: 'pomodoro_100', title: 'Tomato farmer', description: 'Finish 100 pomodoros', icon: 'nutrition', target: 100 },
  { key: 'habit_streak_7', title: 'One week strong', description: 'Reach a 7-day habit streak', icon: 'flame', target: 7 },
  { key: 'habit_streak_30', title: 'Habit formed', description: 'Reach a 30-day habit streak', icon: 'bonfire', target: 30 },
  { key: 'level_5', title: 'Rising', description: 'Reach level 5', icon: 'trending-up', target: 5 },
];

export interface AchievementState extends AchievementDef {
  progress: number;
  unlockedAt: number | null;
}

/** Recomputes achievement progress from the data and stores any new unlocks. Returns newly unlocked keys. */
export async function evaluateAchievements(db: SQLiteDatabase, bestHabitStreak: number): Promise<string[]> {
  const tasks = await db.getFirstAsync<{ n: number }>('SELECT COUNT(*) AS n FROM tasks WHERE status = 1 AND deleted_at IS NULL');
  const focus = await db.getFirstAsync<{ sec: number | null; poms: number }>(
    "SELECT SUM(CASE WHEN phase = 'work' THEN duration_sec ELSE 0 END) AS sec, SUM(CASE WHEN mode = 'pomodoro' AND phase = 'work' AND completed = 1 THEN 1 ELSE 0 END) AS poms FROM focus_sessions",
  );
  const level = levelFor(await getTotalXp(db)).level;
  const progress: Record<string, number> = {
    first_task: tasks?.n ?? 0,
    tasks_50: tasks?.n ?? 0,
    tasks_500: tasks?.n ?? 0,
    focus_10h: Math.floor((focus?.sec ?? 0) / 60),
    pomodoro_100: focus?.poms ?? 0,
    habit_streak_7: bestHabitStreak,
    habit_streak_30: bestHabitStreak,
    level_5: level,
  };
  const existing = await db.getAllAsync<{ key: string; unlocked_at: number | null }>('SELECT key, unlocked_at FROM achievements');
  const unlocked = new Set(existing.filter((r) => r.unlocked_at !== null).map((r) => r.key));
  const fresh: string[] = [];
  const t = now();
  for (const def of ACHIEVEMENTS) {
    const value = progress[def.key] ?? 0;
    const reached = value >= def.target;
    if (reached && !unlocked.has(def.key)) fresh.push(def.key);
    await db.runAsync(
      `INSERT INTO achievements (key, progress, unlocked_at) VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET progress = excluded.progress,
         unlocked_at = COALESCE(achievements.unlocked_at, excluded.unlocked_at)`,
      def.key,
      value,
      reached ? t : null,
    );
  }
  for (const key of fresh) await awardXp(db, 'achievement', key, 25);
  return fresh;
}

export async function getAchievements(db: SQLiteDatabase): Promise<AchievementState[]> {
  const rows = await db.getAllAsync<{ key: string; progress: number; unlocked_at: number | null }>('SELECT * FROM achievements');
  const byKey = new Map(rows.map((r) => [r.key, r]));
  return ACHIEVEMENTS.map((def) => ({
    ...def,
    progress: byKey.get(def.key)?.progress ?? 0,
    unlockedAt: byKey.get(def.key)?.unlocked_at ?? null,
  }));
}
