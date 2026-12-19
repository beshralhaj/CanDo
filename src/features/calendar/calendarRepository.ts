import { addDays, format, startOfDay } from 'date-fns';

import { newId, now, type SQLiteDatabase } from '@/db/database';
import { queryTaskItems } from '@/features/tasks/taskRepository';
import type { TaskListItem } from '@/features/tasks/types';

import { feedName, parseIcs } from './ics';

export interface CalendarSubscription {
  id: string;
  name: string;
  url: string;
  color: string | null;
  enabled: boolean;
  refreshIntervalMin: number;
  lastSyncedAt: number | null;
  lastError: string | null;
  eventCount: number;
}

export interface CalendarEvent {
  id: string;
  subscriptionId: string;
  title: string;
  description: string | null;
  location: string | null;
  startAt: number;
  endAt: number | null;
  isAllDay: boolean;
  color: string | null;
  calendarName: string;
}

interface SubscriptionRow {
  id: string;
  name: string;
  url: string;
  color: string | null;
  enabled: number;
  refresh_interval_min: number;
  etag: string | null;
  last_synced_at: number | null;
  last_error: string | null;
  event_count: number;
}

/** webcal:// is just HTTPS with a different scheme. */
export function normaliseFeedUrl(url: string): string {
  const trimmed = url.trim();
  if (/^webcals?:\/\//i.test(trimmed)) return trimmed.replace(/^webcals?:\/\//i, 'https://');
  return trimmed;
}

export async function getSubscriptions(db: SQLiteDatabase): Promise<CalendarSubscription[]> {
  const rows = await db.getAllAsync<SubscriptionRow>(
    `SELECT s.*, (SELECT COUNT(*) FROM calendar_events e WHERE e.subscription_id = s.id) AS event_count
       FROM calendar_subscriptions s ORDER BY s.created_at`,
  );
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    url: r.url,
    color: r.color,
    enabled: r.enabled === 1,
    refreshIntervalMin: r.refresh_interval_min,
    lastSyncedAt: r.last_synced_at,
    lastError: r.last_error,
    eventCount: r.event_count,
  }));
}

export async function addSubscription(db: SQLiteDatabase, input: { name: string; url: string; color: string }): Promise<string> {
  const url = normaliseFeedUrl(input.url);
  if (!/^https?:\/\//i.test(url) && !url.startsWith('google://')) throw new Error('Enter an https:// or webcal:// calendar address.');
  const exists = await db.getFirstAsync<{ id: string }>('SELECT id FROM calendar_subscriptions WHERE url = ?', url);
  if (exists) throw new Error('You are already subscribed to this calendar.');
  const id = newId();
  await db.runAsync(
    'INSERT INTO calendar_subscriptions (id, name, url, color, created_at) VALUES (?, ?, ?, ?, ?)',
    id,
    input.name.trim() || 'Calendar',
    url,
    input.color,
    now(),
  );
  return id;
}

export async function updateSubscription(db: SQLiteDatabase, id: string, patch: { name?: string; color?: string; enabled?: boolean }): Promise<void> {
  if (patch.name !== undefined) await db.runAsync('UPDATE calendar_subscriptions SET name = ? WHERE id = ?', patch.name.trim(), id);
  if (patch.color !== undefined) await db.runAsync('UPDATE calendar_subscriptions SET color = ? WHERE id = ?', patch.color, id);
  if (patch.enabled !== undefined) await db.runAsync('UPDATE calendar_subscriptions SET enabled = ? WHERE id = ?', patch.enabled ? 1 : 0, id);
}

export async function deleteSubscription(db: SQLiteDatabase, id: string): Promise<void> {
  await db.runAsync('DELETE FROM calendar_subscriptions WHERE id = ?', id);
}

/** One event ready to store (from an .ics feed or a provider such as Google Calendar). */
export interface StoredEventInput {
  uid: string;
  title: string;
  description: string | null;
  location: string | null;
  startAt: number;
  endAt: number | null;
  isAllDay: boolean;
  rrule: string | null;
}

/** Replaces a subscription's stored events (one transaction). `advertisedName` renames a still-default "Calendar". */
export async function storeEvents(
  db: SQLiteDatabase,
  subscriptionId: string,
  events: StoredEventInput[],
  etag: string | null,
  advertisedName: string | null,
): Promise<number> {
  await db.withTransactionAsync(async () => {
    await db.runAsync('DELETE FROM calendar_events WHERE subscription_id = ?', subscriptionId);
    for (const e of events) {
      await db.runAsync(
        `INSERT OR IGNORE INTO calendar_events (id, subscription_id, uid, title, description, location, start_at, end_at, is_all_day, rrule)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        newId(),
        subscriptionId,
        e.uid,
        e.title,
        e.description,
        e.location,
        e.startAt,
        e.endAt,
        e.isAllDay ? 1 : 0,
        e.rrule,
      );
    }
    await db.runAsync(
      `UPDATE calendar_subscriptions SET etag = ?, last_synced_at = ?, last_error = NULL,
         name = CASE WHEN name = 'Calendar' AND ? IS NOT NULL THEN ? ELSE name END WHERE id = ?`,
      etag,
      now(),
      advertisedName,
      advertisedName,
      subscriptionId,
    );
  });
  return events.length;
}

/** Replaces a subscription's stored events with freshly parsed ones (one transaction). */
export async function storeFeed(
  db: SQLiteDatabase,
  subscriptionId: string,
  icsText: string,
  etag: string | null,
  reference: Date = new Date(),
): Promise<number> {
  const from = addDays(startOfDay(reference), -90).getTime();
  const to = addDays(startOfDay(reference), 400).getTime();
  return storeEvents(db, subscriptionId, parseIcs(icsText, from, to), etag, feedName(icsText));
}

/** The window of events kept for every calendar. */
export function eventWindow(reference: Date = new Date()): { from: number; to: number } {
  return { from: addDays(startOfDay(reference), -90).getTime(), to: addDays(startOfDay(reference), 400).getTime() };
}

/**
 * Calendars that aren't .ics feeds (e.g. google://calendar/<id>) register a provider for their address prefix.
 * Kept as a registry so this module stays free of sign-in code (and runs in Node tests).
 */
export type FeedProvider = (db: SQLiteDatabase, subscriptionId: string, url: string) => Promise<number>;
const providers = new Map<string, FeedProvider>();
export function registerFeedProvider(prefix: string, provider: FeedProvider): void {
  providers.set(prefix, provider);
}

const MAX_FEED_BYTES = 8 * 1024 * 1024;

/** Downloads and stores one feed. Network/HTTP errors are recorded on the row and rethrown. */
export async function syncSubscription(db: SQLiteDatabase, id: string, force = false): Promise<number> {
  const sub = await db.getFirstAsync<SubscriptionRow>('SELECT *, 0 AS event_count FROM calendar_subscriptions WHERE id = ?', id);
  if (!sub) return 0;
  const provider = [...providers.entries()].find(([prefix]) => sub.url.startsWith(prefix))?.[1];
  if (provider) {
    try {
      return await provider(db, id, sub.url);
    } catch (e) {
      const message = e instanceof Error ? e.message : 'Could not refresh this calendar.';
      await db.runAsync('UPDATE calendar_subscriptions SET last_error = ? WHERE id = ?', message, id);
      throw new Error(message);
    }
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 30000);
  try {
    const headers: Record<string, string> = { Accept: 'text/calendar, text/plain;q=0.8, */*;q=0.5' };
    if (sub.etag && !force) headers['If-None-Match'] = sub.etag;
    const res = await fetch(sub.url, { headers, signal: controller.signal });
    if (res.status === 304) {
      await db.runAsync('UPDATE calendar_subscriptions SET last_synced_at = ?, last_error = NULL WHERE id = ?', now(), id);
      return -1;
    }
    if (!res.ok) throw new Error(`The calendar server answered ${res.status}.`);
    const text = await res.text();
    if (text.length > MAX_FEED_BYTES) throw new Error('This calendar is too large to import (over 8 MB).');
    if (!/BEGIN:VCALENDAR/i.test(text)) throw new Error('That address did not return an iCalendar (.ics) feed.');
    return await storeFeed(db, id, text, res.headers.get('etag'));
  } catch (e) {
    const message =
      e instanceof Error && e.name === 'AbortError'
        ? 'Timed out while downloading the calendar.'
        : e instanceof Error
          ? e.message
          : 'Could not download the calendar.';
    await db.runAsync('UPDATE calendar_subscriptions SET last_error = ? WHERE id = ?', message, id);
    throw new Error(message);
  } finally {
    clearTimeout(timer);
  }
}

/** Refreshes enabled feeds whose refresh interval has elapsed. Errors are stored, not thrown. */
export async function syncStaleSubscriptions(db: SQLiteDatabase): Promise<void> {
  const subs = await getSubscriptions(db);
  const t = now();
  for (const s of subs) {
    if (!s.enabled) continue;
    if (s.lastSyncedAt !== null && t - s.lastSyncedAt < s.refreshIntervalMin * 60000) continue;
    try {
      await syncSubscription(db, s.id);
    } catch {
      // recorded in last_error; shown in Settings › Calendars
    }
  }
}

export async function getEventsInRange(db: SQLiteDatabase, from: number, to: number): Promise<CalendarEvent[]> {
  const rows = await db.getAllAsync<{
    id: string;
    subscription_id: string;
    title: string;
    description: string | null;
    location: string | null;
    start_at: number;
    end_at: number | null;
    is_all_day: number;
    color: string | null;
    name: string;
  }>(
    `SELECT e.id, e.subscription_id, e.title, e.description, e.location, e.start_at, e.end_at, e.is_all_day, s.color, s.name
       FROM calendar_events e JOIN calendar_subscriptions s ON s.id = e.subscription_id
      WHERE s.enabled = 1 AND e.start_at < ? AND COALESCE(e.end_at, e.start_at + 1) > ?
      ORDER BY e.start_at`,
    to,
    from,
  );
  return rows.map((r) => ({
    id: r.id,
    subscriptionId: r.subscription_id,
    title: r.title,
    description: r.description,
    location: r.location,
    startAt: r.start_at,
    endAt: r.end_at,
    isAllDay: r.is_all_day === 1,
    color: r.color,
    calendarName: r.name,
  }));
}

/**
 * Ids of tasks in [from, to): due in range, or a span that started before `to` and is still running.
 * Written as a UNION of two index lookups (idx_tasks_due, idx_tasks_start) so the plan never falls
 * back to a full scan, with or without ANALYZE statistics. Params: from, to, to, from.
 */
const RANGE_IDS = `SELECT id FROM tasks WHERE deleted_at IS NULL AND due_at >= ? AND due_at < ?
  UNION SELECT id FROM tasks WHERE start_at IS NOT NULL AND deleted_at IS NULL AND start_at < ? AND COALESCE(due_at, start_at) >= ?`;

/** Tasks scheduled in [from, to): by due date, or by start date for spans that begin in range. */
export async function getTasksInRange(db: SQLiteDatabase, from: number, to: number, includeCompleted = true): Promise<TaskListItem[]> {
  return queryTaskItems(
    db,
    `t.id IN (${RANGE_IDS}) ${includeCompleted ? 'AND t.status IN (0, 1)' : 'AND t.status = 0'}`,
    [from, to, to, from],
    't.is_all_day DESC, COALESCE(t.start_at, t.due_at), t.priority DESC',
  );
}

/** Completed tasks grouped by completion day (for the "Completed" calendar). */
export async function getCompletedInRange(db: SQLiteDatabase, from: number, to: number): Promise<TaskListItem[]> {
  return queryTaskItems(db, 't.deleted_at IS NULL AND t.status = 1 AND t.completed_at >= ? AND t.completed_at < ?', [from, to], 't.completed_at');
}

/** Open, undated tasks (for drag-free "schedule this" pickers and Kova's auto-scheduler). */
export async function getUnscheduledTasks(db: SQLiteDatabase, limit = 50): Promise<TaskListItem[]> {
  return queryTaskItems(db, 't.deleted_at IS NULL AND t.status = 0 AND t.due_at IS NULL AND t.parent_id IS NULL', [], 't.priority DESC, t.created_at', limit);
}

/**
 * Items per local day in [from, to) — for the Year view, which only shades days, so it reads
 * two columns instead of full task rows. Multi-day spans count on every day they cover.
 */
export async function getDayCounts(db: SQLiteDatabase, from: number, to: number): Promise<Map<string, number>> {
  const counts = new Map<string, number>();
  const bump = (start: number, end: number) => {
    const s = Math.max(start, from);
    const e = Math.min(Math.max(end, start + 1), to);
    for (let d = startOfDay(new Date(s)); d.getTime() < e; d = addDays(d, 1)) {
      const k = format(d, 'yyyy-MM-dd');
      counts.set(k, (counts.get(k) ?? 0) + 1);
    }
  };
  const tasks = await db.getAllAsync<{ due_at: number | null; start_at: number | null }>(
    `SELECT due_at, start_at FROM tasks t WHERE t.id IN (${RANGE_IDS}) AND t.status IN (0, 1)`,
    from,
    to,
    to,
    from,
  );
  for (const t of tasks) {
    const start = t.start_at ?? t.due_at ?? from;
    bump(start, t.due_at ?? start);
  }
  for (const e of await getEventsInRange(db, from, to)) bump(e.startAt, e.endAt ?? e.startAt);
  return counts;
}
