import { newId, now, type SQLiteDatabase } from '@/db/database';

export type GeofenceEvent = 'enter' | 'exit';

export interface PlaceSpec {
  kind: 'location';
  latitude: number;
  longitude: number;
  radiusM: number;
  event: GeofenceEvent;
  placeName: string;
}

export type TimeSpec = { kind: 'relative'; offsetMin: number } | { kind: 'absolute'; fireAt: number };
export type ReminderSpec = TimeSpec | PlaceSpec;

export type ReminderChannel = 'push' | 'webhook';

/** How a reminder is delivered: re-fire until acknowledged, and/or send to a webhook instead of a notification. */
export interface ReminderOptions {
  /** Re-notify every N seconds until opened, snoozed or done (null = once). */
  repeatEverySec: number | null;
  channel: ReminderChannel;
  /** Webhook URL (https) when channel = 'webhook'. */
  target: string | null;
}

export const DEFAULT_REMINDER_OPTIONS: ReminderOptions = { repeatEverySec: null, channel: 'push', target: null };

/** How many times a persistent reminder re-fires before it gives up. */
export const PERSISTENT_REPEATS = 6;

export interface Reminder {
  id: string;
  taskId: string | null;
  checklistItemId: string | null;
  checklistTitle: string | null;
  spec: ReminderSpec;
  options: ReminderOptions;
  acknowledgedAt: number | null;
  lastSentAt: number | null;
}

interface ReminderRow {
  id: string;
  task_id: string | null;
  checklist_item_id: string | null;
  trigger_type: 'absolute' | 'relative' | 'location';
  fire_at: number | null;
  offset_min: number | null;
  latitude: number | null;
  longitude: number | null;
  radius_m: number | null;
  geofence_event: GeofenceEvent | null;
  place_name: string | null;
  checklist_title: string | null;
  is_persistent: number;
  repeat_every_sec: number | null;
  channel: string;
  channel_target: string | null;
  acknowledged_at: number | null;
  last_sent_at: number | null;
}

function toReminder(r: ReminderRow): Reminder | null {
  let spec: ReminderSpec | null = null;
  if (r.trigger_type === 'relative' && r.offset_min !== null) spec = { kind: 'relative', offsetMin: r.offset_min };
  else if (r.trigger_type === 'absolute' && r.fire_at !== null) spec = { kind: 'absolute', fireAt: r.fire_at };
  else if (r.trigger_type === 'location' && r.latitude !== null && r.longitude !== null) {
    spec = {
      kind: 'location',
      latitude: r.latitude,
      longitude: r.longitude,
      radiusM: r.radius_m ?? 200,
      event: r.geofence_event ?? 'enter',
      placeName: r.place_name ?? 'a saved place',
    };
  }
  if (!spec) return null;
  return {
    id: r.id,
    taskId: r.task_id,
    checklistItemId: r.checklist_item_id,
    checklistTitle: r.checklist_title,
    spec,
    options: {
      repeatEverySec: r.is_persistent === 1 ? (r.repeat_every_sec ?? 300) : null,
      channel: r.channel === 'webhook' ? 'webhook' : 'push',
      target: r.channel_target,
    },
    acknowledgedAt: r.acknowledged_at,
    lastSentAt: r.last_sent_at,
  };
}

/** Short suffix for the reminder list, e.g. " · every 5 min · webhook". */
export function describeOptions(o: ReminderOptions): string {
  const parts: string[] = [];
  if (o.repeatEverySec) parts.push(`repeats every ${Math.round(o.repeatEverySec / 60)} min`);
  if (o.channel === 'webhook') parts.push('webhook');
  return parts.length ? ` · ${parts.join(' · ')}` : '';
}

/** Only https webhooks (plain http only for a device on the same network: localhost / private IPs). */
export function isValidWebhookUrl(url: string): boolean {
  let u: URL;
  try {
    u = new URL(url.trim());
  } catch {
    return false;
  }
  if (u.protocol === 'https:') return u.hostname.length > 0;
  return u.protocol === 'http:' && /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|[^.]+\.local$)/.test(u.hostname);
}

export async function setReminderOptions(db: SQLiteDatabase, id: string, o: ReminderOptions): Promise<void> {
  const target = o.channel === 'webhook' ? (o.target?.trim() ?? null) : null;
  if (o.channel === 'webhook' && (!target || !isValidWebhookUrl(target))) throw new Error('Webhook URL must start with https://');
  await db.runAsync(
    'UPDATE reminders SET is_persistent = ?, repeat_every_sec = ?, channel = ?, channel_target = ?, acknowledged_at = NULL, last_sent_at = NULL WHERE id = ?',
    o.repeatEverySec ? 1 : 0,
    o.repeatEverySec,
    o.channel,
    target,
    id,
  );
}

/** Stops a persistent reminder from re-firing (opened, snoozed or done). */
export async function acknowledgeReminder(db: SQLiteDatabase, id: string): Promise<void> {
  await db.runAsync('UPDATE reminders SET acknowledged_at = ? WHERE id = ? AND acknowledged_at IS NULL', now(), id);
}

/** Hour used for "relative" reminders on all-day tasks (their due time is midnight). */
export const ALL_DAY_REMINDER_HOUR = 9;

/** When a reminder fires, or null if it cannot (relative reminder on an undated task). */
export function reminderFireTime(spec: ReminderSpec, dueAt: number | null, isAllDay: boolean): number | null {
  if (spec.kind === 'location') return null;
  if (spec.kind === 'absolute') return spec.fireAt;
  if (dueAt === null) return null;
  const anchor = isAllDay ? dueAt + ALL_DAY_REMINDER_HOUR * 3600000 : dueAt;
  return anchor + spec.offsetMin * 60000;
}

export function describeReminder(spec: ReminderSpec): string {
  if (spec.kind === 'location') {
    const r = spec.radiusM >= 1000 ? `${spec.radiusM / 1000} km` : `${spec.radiusM} m`;
    return `${spec.event === 'enter' ? 'Arriving at' : 'Leaving'} ${spec.placeName} · ${r}`;
  }
  if (spec.kind === 'absolute') {
    return new Date(spec.fireAt).toLocaleString(undefined, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  }
  const m = -spec.offsetMin;
  if (m === 0) return 'At due time';
  if (m < 0) return `${-m} min after`;
  if (m % 1440 === 0) return m === 1440 ? '1 day before' : `${m / 1440} days before`;
  if (m % 60 === 0) return m === 60 ? '1 hour before' : `${m / 60} hours before`;
  return `${m} min before`;
}

/** Quick presets offered on the task screen (offset relative to due; negative = before). */
export const REMINDER_PRESETS: readonly { label: string; offsetMin: number }[] = [
  { label: 'At due time', offsetMin: 0 },
  { label: '10 min before', offsetMin: -10 },
  { label: '1 hour before', offsetMin: -60 },
  { label: '1 day before', offsetMin: -1440 },
];

/** Task reminders plus reminders on the task's checklist items. */
export async function getTaskReminders(db: SQLiteDatabase, taskId: string): Promise<Reminder[]> {
  const rows = await db.getAllAsync<ReminderRow>(
    `SELECT r.*, NULL AS checklist_title FROM reminders r WHERE r.task_id = ?
     UNION ALL
     SELECT r.*, ci.title AS checklist_title FROM reminders r JOIN checklist_items ci ON ci.id = r.checklist_item_id WHERE ci.task_id = ?
     ORDER BY created_at`,
    taskId,
    taskId,
  );
  return rows.map(toReminder).filter((r): r is Reminder => r !== null);
}

export async function addTaskReminder(db: SQLiteDatabase, taskId: string, spec: ReminderSpec): Promise<string> {
  if (spec.kind === 'location') return addLocationReminder(db, taskId, spec);
  const id = newId();
  await db.runAsync(
    'INSERT INTO reminders (id, task_id, trigger_type, fire_at, offset_min, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    id,
    taskId,
    spec.kind,
    spec.kind === 'absolute' ? spec.fireAt : null,
    spec.kind === 'relative' ? spec.offsetMin : null,
    now(),
  );
  return id;
}

export async function addChecklistReminder(db: SQLiteDatabase, checklistItemId: string, fireAt: number): Promise<string> {
  const id = newId();
  await db.runAsync(
    "INSERT INTO reminders (id, checklist_item_id, trigger_type, fire_at, created_at) VALUES (?, ?, 'absolute', ?, ?)",
    id,
    checklistItemId,
    fireAt,
    now(),
  );
  return id;
}

export async function addLocationReminder(db: SQLiteDatabase, taskId: string, place: Omit<PlaceSpec, 'kind'>): Promise<string> {
  const id = newId();
  await db.runAsync(
    `INSERT INTO reminders (id, task_id, trigger_type, latitude, longitude, radius_m, geofence_event, place_name, created_at)
     VALUES (?, ?, 'location', ?, ?, ?, ?, ?, ?)`,
    id,
    taskId,
    place.latitude,
    place.longitude,
    Math.max(100, Math.round(place.radiusM)),
    place.event,
    place.placeName.trim() || 'a saved place',
    now(),
  );
  return id;
}

export interface ActivePlaceReminder extends PlaceSpec {
  id: string;
  taskId: string;
  title: string;
}

/** Location reminders on open, non-deleted tasks — what geofencing should watch. */
export async function getActivePlaceReminders(db: SQLiteDatabase): Promise<ActivePlaceReminder[]> {
  const rows = await db.getAllAsync<ReminderRow & { title: string; task_id: string }>(
    `SELECT r.*, NULL AS checklist_title, t.title FROM reminders r JOIN tasks t ON t.id = r.task_id
      WHERE r.trigger_type = 'location' AND r.acknowledged_at IS NULL AND t.status = 0 AND t.deleted_at IS NULL
      ORDER BY r.created_at`,
  );
  const out: ActivePlaceReminder[] = [];
  for (const row of rows) {
    const r = toReminder(row);
    if (r && r.spec.kind === 'location') out.push({ ...r.spec, id: row.id, taskId: row.task_id, title: row.title });
  }
  return out;
}

/** Looks up one reminder with its task (used by the geofence task). */
export async function getPlaceReminder(db: SQLiteDatabase, id: string): Promise<ActivePlaceReminder | null> {
  const all = await getActivePlaceReminders(db);
  return all.find((r) => r.id === id) ?? null;
}

export async function deleteReminder(db: SQLiteDatabase, id: string): Promise<void> {
  await db.runAsync('DELETE FROM reminders WHERE id = ?', id);
}

export interface PendingNotification {
  key: string;
  fireAt: number;
  title: string;
  body: string;
  taskId: string;
  checklistItemId: string | null;
  /** Source reminder row (null for the default reminder). */
  reminderId: string | null;
  /** 0 for the first fire, 1..n for persistent re-fires. */
  attempt: number;
}

/**
 * Everything that should currently be scheduled, soonest first: reminders on open tasks,
 * reminders on unchecked checklist items, and the optional default reminder for timed tasks.
 */
export async function getPendingNotifications(
  db: SQLiteDatabase,
  options: { from: number; defaultReminderMin: number | null; limit: number },
): Promise<PendingNotification[]> {
  const rows = await db.getAllAsync<{
    id: string;
    trigger_type: 'absolute' | 'relative' | 'location';
    fire_at: number | null;
    offset_min: number | null;
    task_id: string;
    title: string;
    due_at: number | null;
    is_all_day: number;
    checklist_id: string | null;
    checklist_title: string | null;
    is_persistent: number;
    repeat_every_sec: number | null;
  }>(
    // Webhook reminders are delivered by `delivery.ts`, not as notifications.
    `SELECT r.id, r.trigger_type, r.fire_at, r.offset_min, t.id AS task_id, t.title, t.due_at, t.is_all_day, NULL AS checklist_id, NULL AS checklist_title,
            r.is_persistent, r.repeat_every_sec
       FROM reminders r JOIN tasks t ON t.id = r.task_id
      WHERE r.acknowledged_at IS NULL AND r.channel = 'push' AND t.status = 0 AND t.deleted_at IS NULL
     UNION ALL
     SELECT r.id, r.trigger_type, r.fire_at, r.offset_min, t.id, t.title, t.due_at, t.is_all_day, ci.id, ci.title, r.is_persistent, r.repeat_every_sec
       FROM reminders r JOIN checklist_items ci ON ci.id = r.checklist_item_id JOIN tasks t ON t.id = ci.task_id
      WHERE r.acknowledged_at IS NULL AND r.channel = 'push' AND ci.is_done = 0 AND t.status = 0 AND t.deleted_at IS NULL`,
  );
  const out: PendingNotification[] = [];
  for (const r of rows) {
    const spec: ReminderSpec | null =
      r.trigger_type === 'absolute' && r.fire_at !== null
        ? { kind: 'absolute', fireAt: r.fire_at }
        : r.trigger_type === 'relative' && r.offset_min !== null
          ? { kind: 'relative', offsetMin: r.offset_min }
          : null;
    if (!spec) continue;
    const fireAt = reminderFireTime(spec, r.due_at, r.is_all_day === 1);
    if (fireAt === null) continue;
    const body = r.checklist_title ? `Checklist · ${r.title}` : formatBody(r.due_at, r.is_all_day === 1);
    // Persistent: the first fire plus re-fires until acknowledged (a reschedule after acknowledging drops them).
    const every = r.is_persistent === 1 ? Math.max(60, r.repeat_every_sec ?? 300) * 1000 : 0;
    const attempts = every ? PERSISTENT_REPEATS + 1 : 1;
    for (let attempt = 0; attempt < attempts; attempt += 1) {
      const at = fireAt + attempt * every;
      if (at <= options.from) continue;
      out.push({
        key: attempt === 0 ? r.id : `${r.id}:${attempt}`,
        fireAt: at,
        title: attempt === 0 ? (r.checklist_title ?? r.title) : `⏰ ${r.checklist_title ?? r.title}`,
        body: attempt === 0 ? body : `Still waiting (${attempt}/${PERSISTENT_REPEATS}) · ${body}`,
        taskId: r.task_id,
        checklistItemId: r.checklist_id,
        reminderId: r.id,
        attempt,
      });
    }
  }
  if (options.defaultReminderMin !== null) {
    const defaults = await db.getAllAsync<{ id: string; title: string; due_at: number }>(
      `SELECT t.id, t.title, t.due_at FROM tasks t
        WHERE t.status = 0 AND t.deleted_at IS NULL AND t.is_all_day = 0 AND t.due_at > ?
          AND NOT EXISTS (SELECT 1 FROM reminders r WHERE r.task_id = t.id)
        ORDER BY t.due_at LIMIT ?`,
      options.from,
      options.limit,
    );
    for (const t of defaults) {
      const fireAt = t.due_at - options.defaultReminderMin * 60000;
      if (fireAt > options.from)
        out.push({
          key: `default-${t.id}`,
          fireAt,
          title: t.title,
          body: formatBody(t.due_at, false),
          taskId: t.id,
          checklistItemId: null,
          reminderId: null,
          attempt: 0,
        });
    }
  }
  return out.sort((a, b) => a.fireAt - b.fireAt).slice(0, options.limit);
}

function formatBody(dueAt: number | null, isAllDay: boolean): string {
  if (dueAt === null) return 'Reminder';
  const d = new Date(dueAt);
  return isAllDay
    ? `Due ${d.toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' })}`
    : `Due ${d.toLocaleString(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' })}`;
}
