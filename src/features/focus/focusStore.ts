import { create } from 'zustand';

import type { SQLiteDatabase } from '@/db/database';
import { getPreference } from '@/db/preferences';
import { cancelNotification, scheduleAt } from '@/features/reminders/notifications';
import { invalidateData } from '@/stores/dataStore';

import { recordFocusSession, type FocusMode, type FocusPhase } from './focusRepository';

export type TimerStatus = 'idle' | 'running' | 'paused';

interface FocusState {
  mode: FocusMode;
  phase: FocusPhase;
  status: TimerStatus;
  taskId: string | null;
  taskTitle: string | null;
  /** Wall-clock start of the current running stretch (timestamps survive backgrounding). */
  runStartedAt: number | null;
  /** Time accumulated before the current stretch (pauses). */
  accumulatedMs: number;
  /** First start of the current phase, for the session record. */
  phaseStartedAt: number | null;
  /** Work sessions finished in the current long-break cycle. */
  cycleCount: number;
  notificationId: string | null;
  setMode: (mode: FocusMode) => void;
  setTask: (taskId: string | null, taskTitle: string | null) => void;
  start: () => void;
  pause: () => void;
  /** Ends the current phase early and stores it (as incomplete for pomodoros). */
  stop: (db: SQLiteDatabase) => Promise<void>;
  /** Pomodoro only: jump to the next phase. */
  skip: (db: SQLiteDatabase) => Promise<void>;
  /** Called by the engine when a pomodoro phase runs out. */
  completePhase: (db: SQLiteDatabase) => Promise<void>;
}

export function phaseDurationMs(phase: FocusPhase): number {
  const f = getPreference('focus');
  const minutes = phase === 'work' ? f.work : phase === 'short_break' ? f.shortBreak : f.longBreak;
  return Math.max(1, minutes) * 60000;
}

export function elapsedMs(s: Pick<FocusState, 'status' | 'runStartedAt' | 'accumulatedMs'>, at: number = Date.now()): number {
  return s.accumulatedMs + (s.status === 'running' && s.runStartedAt !== null ? at - s.runStartedAt : 0);
}

export const PHASE_LABELS: Record<FocusPhase, string> = { work: 'Focus', short_break: 'Short break', long_break: 'Long break' };

const IDLE = { status: 'idle' as const, runStartedAt: null, accumulatedMs: 0, phaseStartedAt: null, notificationId: null };

async function scheduleEnd(phase: FocusPhase, remainingMs: number, taskTitle: string | null): Promise<string | null> {
  return scheduleAt(Date.now() + remainingMs, {
    title: phase === 'work' ? 'Focus session complete 🎉' : 'Break is over',
    body: phase === 'work' ? (taskTitle ? `Nice work on “${taskTitle}”. Time for a break.` : 'Time for a break.') : 'Ready for the next focus session?',
    kind: 'focus',
    url: '/focus',
  });
}

export const useFocusStore = create<FocusState>((set, get) => ({
  mode: 'pomodoro',
  phase: 'work',
  ...IDLE,
  taskId: null,
  taskTitle: null,
  cycleCount: 0,

  setMode: (mode) => {
    if (get().status !== 'idle') return;
    set({ mode, phase: 'work' });
  },

  setTask: (taskId, taskTitle) => set({ taskId, taskTitle }),

  start: () => {
    const s = get();
    if (s.status === 'running') return;
    const t = Date.now();
    set({ status: 'running', runStartedAt: t, phaseStartedAt: s.phaseStartedAt ?? t });
    if (s.mode === 'pomodoro') {
      const remaining = phaseDurationMs(s.phase) - s.accumulatedMs;
      void scheduleEnd(s.phase, remaining, s.taskTitle).then((notificationId) => {
        if (get().status === 'running') set({ notificationId });
        else void cancelNotification(notificationId);
      });
    }
  },

  pause: () => {
    const s = get();
    if (s.status !== 'running') return;
    void cancelNotification(s.notificationId);
    set({ status: 'paused', accumulatedMs: elapsedMs(s), runStartedAt: null, notificationId: null });
  },

  stop: async (db) => {
    const s = get();
    if (s.status === 'idle') return;
    void cancelNotification(s.notificationId);
    const duration = elapsedMs(s);
    set({ ...IDLE, phase: s.mode === 'pomodoro' ? s.phase : 'work' });
    if (s.phaseStartedAt !== null && s.phase === 'work') {
      await recordFocusSession(db, {
        taskId: s.taskId,
        mode: s.mode,
        phase: 'work',
        startedAt: s.phaseStartedAt,
        endedAt: Date.now(),
        durationSec: duration / 1000,
        completed: s.mode === 'stopwatch',
      });
      invalidateData();
    }
  },

  skip: async (db) => {
    const s = get();
    if (s.mode !== 'pomodoro') return;
    void cancelNotification(s.notificationId);
    if (s.phase === 'work' && s.phaseStartedAt !== null) {
      await recordFocusSession(db, {
        taskId: s.taskId,
        mode: 'pomodoro',
        phase: 'work',
        startedAt: s.phaseStartedAt,
        endedAt: Date.now(),
        durationSec: elapsedMs(s) / 1000,
        completed: false,
      });
      invalidateData();
    }
    const longEvery = getPreference('focus').longEvery;
    const nextPhase: FocusPhase = s.phase === 'work' ? ((s.cycleCount + 1) % longEvery === 0 ? 'long_break' : 'short_break') : 'work';
    set({ ...IDLE, phase: nextPhase, cycleCount: s.phase === 'work' ? s.cycleCount + 1 : s.cycleCount });
  },

  completePhase: async (db) => {
    const s = get();
    if (s.mode !== 'pomodoro' || s.status !== 'running') return;
    const duration = phaseDurationMs(s.phase);
    const startedAt = s.phaseStartedAt ?? Date.now() - duration;
    const settings = getPreference('focus');
    const cycleCount = s.phase === 'work' ? s.cycleCount + 1 : s.cycleCount;
    const nextPhase: FocusPhase =
      s.phase === 'work' ? (cycleCount % Math.max(1, settings.longEvery) === 0 ? 'long_break' : 'short_break') : 'work';
    // Update state first so the engine never double-completes.
    set({ ...IDLE, phase: nextPhase, cycleCount: nextPhase === 'work' && s.phase === 'long_break' ? 0 : cycleCount });
    await recordFocusSession(db, {
      taskId: s.phase === 'work' ? s.taskId : null,
      mode: 'pomodoro',
      phase: s.phase,
      startedAt,
      endedAt: startedAt + duration,
      durationSec: duration / 1000,
      completed: true,
    });
    invalidateData();
    if (settings.autoStartBreaks && nextPhase !== 'work') get().start();
  },
}));
