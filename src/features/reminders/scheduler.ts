import type { SQLiteDatabase } from '@/db/database';
import { getPreference } from '@/db/preferences';
import { getHabitSummaries, habitDays } from '@/features/habits/habitRepository';
import { WEEKDAYS } from '@/features/tasks/recurrence';

import { cancelKinds, hasNotificationPermission, scheduleAt, scheduleRepeating } from './notifications';
import { syncGeofences } from './geofence';
import { getPendingNotifications } from './reminderRepository';

/** iOS allows 64 pending local notifications per app; keep headroom for the focus timer and habits. */
const MAX_TASK_NOTIFICATIONS = 40;

let running = false;
let dirty = false;

/**
 * Makes the OS schedule match the database: cancels CanDo's reminder/habit notifications
 * and schedules the soonest pending ones again. Idempotent and cheap, so it simply runs
 * (debounced) after every data change. The focus-timer notification is left alone.
 */
export async function rescheduleNotifications(db: SQLiteDatabase): Promise<void> {
  if (running) {
    dirty = true;
    return;
  }
  running = true;
  try {
    do {
      dirty = false;
      // Geofences don't depend on the notification schedule, but fire notifications — same gate.
      if (!(await hasNotificationPermission())) return;
      await syncGeofences(db);
      await cancelKinds(['reminder', 'habit']);
      const pending = await getPendingNotifications(db, {
        from: Date.now() + 5000,
        defaultReminderMin: getPreference('defaultReminderMin'),
        limit: MAX_TASK_NOTIFICATIONS,
      });
      for (const n of pending) {
        await scheduleAt(n.fireAt, {
          title: n.title,
          body: n.body,
          kind: 'reminder',
          url: `/task/${n.taskId}`,
          taskId: n.taskId,
          checklistItemId: n.checklistItemId,
          reminderId: n.reminderId,
        });
      }
      const habits = await getHabitSummaries(db);
      for (const h of habits) {
        const m = h.reminderTime ? /^(\d{1,2}):(\d{2})$/.exec(h.reminderTime) : null;
        if (!m) continue;
        const hour = Number(m[1]);
        const minute = Number(m[2]);
        const content = {
          title: h.name,
          body: h.currentStreak > 0 ? `Keep your ${h.currentStreak}-day streak going 🔥` : 'Time for your habit',
          kind: 'habit' as const,
          url: `/habits/${h.id}`,
        };
        const days = habitDays(h.rrule);
        if (days.length === 0) await scheduleRepeating(hour, minute, null, content);
        else for (const d of days) await scheduleRepeating(hour, minute, WEEKDAYS.indexOf(d) + 1, content);
      }
    } while (dirty);
  } finally {
    running = false;
  }
}
