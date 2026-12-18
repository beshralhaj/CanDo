import Storage from 'expo-sqlite/kv-store';
import * as Notifications from 'expo-notifications';

import type { SQLiteDatabase } from '@/db/database';
import { setChecklistItemDone } from '@/features/tasks/taskDetailsRepository';
import { completeTask, getTask } from '@/features/tasks/taskRepository';

import { readData, REMINDER_ACTIONS, scheduleAt } from './notifications';
import { acknowledgeReminder, addChecklistReminder, addTaskReminder } from './reminderRepository';

const HANDLED_KEY = 'notifications.handledActions';
const SNOOZE_MIN: Record<string, number> = { [REMINDER_ACTIONS.snooze10]: 10, [REMINDER_ACTIONS.snooze60]: 60 };

/**
 * Runs a reminder's action button (Snooze 10m / Snooze 1h / Mark done).
 * Called from the foreground response listener *and* the Android background notification task,
 * so it is idempotent: each (notification, action) pair is applied once.
 * Returns true when the response was an action button (the caller should not navigate).
 */
export async function handleReminderAction(db: SQLiteDatabase, response: Notifications.NotificationResponse): Promise<boolean> {
  const action = response.actionIdentifier;
  const data = readData(response.notification);
  // Any interaction (open, snooze, done) acknowledges a persistent reminder, so its re-fires stop.
  if (data?.reminderId) await acknowledgeReminder(db, data.reminderId);
  if (!action || action === Notifications.DEFAULT_ACTION_IDENTIFIER) return false;
  if (!data?.taskId) return true;

  const key = `${response.notification.request.identifier}:${action}`;
  if (!markHandled(key)) return true;

  try {
    if (action === REMINDER_ACTIONS.done) {
      if (data.checklistItemId) await setChecklistItemDone(db, data.checklistItemId, true);
      else {
        const task = await getTask(db, data.taskId);
        if (task && task.status === 0 && task.deletedAt === null) await completeTask(db, data.taskId);
      }
    } else if (SNOOZE_MIN[action]) {
      const fireAt = Date.now() + SNOOZE_MIN[action] * 60000;
      // Persisted as a normal exact-time reminder, so a later reschedule keeps it.
      if (data.checklistItemId) await addChecklistReminder(db, data.checklistItemId, fireAt);
      else await addTaskReminder(db, data.taskId, { kind: 'absolute', fireAt });
      const content = response.notification.request.content;
      await scheduleAt(fireAt, {
        title: content.title ?? 'Reminder',
        body: `Snoozed · ${content.body ?? ''}`.trim(),
        kind: 'reminder',
        url: data.url ?? `/task/${data.taskId}`,
        taskId: data.taskId,
        checklistItemId: data.checklistItemId ?? null,
      });
    }
  } finally {
    try {
      await Notifications.dismissNotificationAsync(response.notification.request.identifier);
    } catch {
      // already gone
    }
  }
  return true;
}

/** Records the key; false when it was already handled. Keeps the last 100 keys. */
function markHandled(key: string): boolean {
  let list: string[] = [];
  try {
    const raw = Storage.getItemSync(HANDLED_KEY);
    list = raw ? (JSON.parse(raw) as string[]) : [];
  } catch {
    list = [];
  }
  if (list.includes(key)) return false;
  list.push(key);
  Storage.setItemSync(HANDLED_KEY, JSON.stringify(list.slice(-100)));
  return true;
}
