import { addYears } from 'date-fns';

import { logActivity } from '@/db/activity';
import { newId, now, type SQLiteDatabase } from '@/db/database';

export interface Countdown {
  id: string;
  title: string;
  targetAt: number;
  isAllDay: boolean;
  /** 'FREQ=YEARLY' for birthdays/anniversaries; null = one-off. */
  rrule: string | null;
  color: string | null;
  icon: string | null;
  pinned: boolean;
}

interface CountdownRow {
  id: string;
  title: string;
  target_at: number;
  is_all_day: number;
  rrule: string | null;
  color: string | null;
  icon: string | null;
  pinned: number;
}

/** For yearly countdowns, the next anniversary on/after `reference`. */
export function nextTarget(c: Pick<Countdown, 'targetAt' | 'rrule' | 'isAllDay'>, reference: number = Date.now()): number {
  if (c.rrule !== 'FREQ=YEARLY') return c.targetAt;
  let target = new Date(c.targetAt);
  const graceMs = c.isAllDay ? 86400000 : 0; // all-day events count as "today" for the whole day
  for (let i = 0; i < 400 && target.getTime() + graceMs <= reference; i += 1) target = addYears(new Date(c.targetAt), i + 1);
  return target.getTime();
}

export interface Remaining {
  past: boolean;
  days: number;
  hours: number;
  minutes: number;
  /** "Today", "Tomorrow", "in 12 days", "3 days ago". */
  label: string;
}

export function remaining(target: number, isAllDay: boolean, reference: number = Date.now()): Remaining {
  if (isAllDay) {
    const startRef = new Date(reference);
    startRef.setHours(0, 0, 0, 0);
    const days = Math.round((target - startRef.getTime()) / 86400000);
    const label = days === 0 ? 'Today' : days === 1 ? 'Tomorrow' : days > 0 ? `in ${days} days` : `${-days} day${days === -1 ? '' : 's'} ago`;
    return { past: days < 0, days: Math.abs(days), hours: 0, minutes: 0, label };
  }
  const diff = target - reference;
  const abs = Math.abs(diff);
  const days = Math.floor(abs / 86400000);
  const hours = Math.floor((abs % 86400000) / 3600000);
  const minutes = Math.floor((abs % 3600000) / 60000);
  const span = days > 0 ? `${days}d ${hours}h` : hours > 0 ? `${hours}h ${minutes}m` : `${minutes}m`;
  return { past: diff < 0, days, hours, minutes, label: diff >= 0 ? `in ${span}` : `${span} ago` };
}

const toCountdown = (r: CountdownRow): Countdown => ({
  id: r.id,
  title: r.title,
  targetAt: r.target_at,
  isAllDay: r.is_all_day === 1,
  rrule: r.rrule,
  color: r.color,
  icon: r.icon,
  pinned: r.pinned === 1,
});

/** All countdowns, upcoming first (by next occurrence), then past ones. */
export async function getCountdowns(db: SQLiteDatabase, options: { pinnedOnly?: boolean } = {}): Promise<Countdown[]> {
  const rows = await db.getAllAsync<CountdownRow>(`SELECT * FROM countdowns ${options.pinnedOnly ? 'WHERE pinned = 1' : ''}`);
  const t = Date.now();
  return rows
    .map(toCountdown)
    .map((c) => ({ c, next: nextTarget(c, t) }))
    .sort((a, b) => {
      const aPast = a.next < t && !a.c.isAllDay;
      const bPast = b.next < t && !b.c.isAllDay;
      if (aPast !== bPast) return aPast ? 1 : -1;
      return aPast ? b.next - a.next : a.next - b.next;
    })
    .map(({ c }) => c);
}

export interface CountdownInput {
  title: string;
  targetAt: number;
  isAllDay: boolean;
  yearly: boolean;
  color: string | null;
  pinned: boolean;
}

export async function saveCountdown(db: SQLiteDatabase, id: string | null, input: CountdownInput): Promise<string> {
  const t = now();
  if (id) {
    await db.runAsync(
      'UPDATE countdowns SET title = ?, target_at = ?, is_all_day = ?, rrule = ?, color = ?, pinned = ?, updated_at = ? WHERE id = ?',
      input.title.trim(),
      input.targetAt,
      input.isAllDay ? 1 : 0,
      input.yearly ? 'FREQ=YEARLY' : null,
      input.color,
      input.pinned ? 1 : 0,
      t,
      id,
    );
    await logActivity(db, 'countdown', id, 'update');
    return id;
  }
  const newCountdownId = newId();
  await db.runAsync(
    'INSERT INTO countdowns (id, title, target_at, is_all_day, rrule, color, pinned, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    newCountdownId,
    input.title.trim(),
    input.targetAt,
    input.isAllDay ? 1 : 0,
    input.yearly ? 'FREQ=YEARLY' : null,
    input.color,
    input.pinned ? 1 : 0,
    t,
    t,
  );
  await logActivity(db, 'countdown', newCountdownId, 'create');
  return newCountdownId;
}

export async function getCountdown(db: SQLiteDatabase, id: string): Promise<Countdown | null> {
  const row = await db.getFirstAsync<CountdownRow>('SELECT * FROM countdowns WHERE id = ?', id);
  return row ? toCountdown(row) : null;
}

export async function deleteCountdown(db: SQLiteDatabase, id: string): Promise<void> {
  await db.runAsync('DELETE FROM countdowns WHERE id = ?', id);
  await logActivity(db, 'countdown', id, 'delete');
}

export async function setCountdownPinned(db: SQLiteDatabase, id: string, pinned: boolean): Promise<void> {
  await db.runAsync('UPDATE countdowns SET pinned = ?, updated_at = ? WHERE id = ?', pinned ? 1 : 0, now(), id);
}
