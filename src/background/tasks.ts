import { LocationGeofencingEventType, type LocationRegion } from 'expo-location';
import * as Notifications from 'expo-notifications';
import * as TaskManager from 'expo-task-manager';

import { deliverDueWebhooks } from '@/features/reminders/delivery';
import { GEOFENCE_TASK, handleGeofenceEvent } from '@/features/reminders/geofence';
import { isExpoGo } from '@/features/reminders/notifications';
import { handleReminderAction } from '@/features/reminders/reminderActions';
import { rescheduleNotifications } from '@/features/reminders/scheduler';

import { openBackgroundDb } from './db';

/**
 * Background tasks, defined at module scope from the app entry (index.ts) so the OS can run them
 * while CanDo is closed. Everything is guarded: in Expo Go these are simply never triggered.
 */
export const NOTIFICATION_TASK = 'cando-notification-actions';
export const PERIODIC_TASK = 'cando-periodic';

try {
  // Android: runs when a reminder's action button (Snooze / Mark done) is tapped in the background.
  TaskManager.defineTask<Notifications.NotificationTaskPayload>(NOTIFICATION_TASK, async ({ data, error }) => {
    if (error || !data || !('actionIdentifier' in data)) return Notifications.BackgroundNotificationTaskResult.NoData;
    const db = await openBackgroundDb();
    await handleReminderAction(db, data);
    await rescheduleNotifications(db); // drops re-fires of an acknowledged persistent reminder
    return Notifications.BackgroundNotificationTaskResult.NewData;
  });

  // Periodic (~15 min, OS-controlled): webhook reminders while the app is closed.
  TaskManager.defineTask(PERIODIC_TASK, async () => {
    try {
      const db = await openBackgroundDb();
      await deliverDueWebhooks(db);
      return 1; // BackgroundTaskResult.Success
    } catch {
      return 2; // BackgroundTaskResult.Failed
    }
  });

  // Geofence enter / exit for place reminders (APK only — needs background location).
  TaskManager.defineTask<{ eventType: LocationGeofencingEventType; region: LocationRegion }>(GEOFENCE_TASK, async ({ data, error }) => {
    if (error || !data?.region.identifier) return;
    const db = await openBackgroundDb();
    const event = data.eventType === LocationGeofencingEventType.Enter ? 'enter' : 'exit';
    await handleGeofenceEvent(db, data.region.identifier, event);
  });
} catch {
  // Task manager unavailable on this platform.
}

/** Called once on launch: lets Android deliver action-button taps to NOTIFICATION_TASK. */
export async function registerBackgroundTasks(): Promise<void> {
  if (isExpoGo) return;
  try {
    await Notifications.registerTaskAsync(NOTIFICATION_TASK);
  } catch {
    // Not supported here — the foreground listener still handles actions while the app runs.
  }
  try {
    // Imported lazily so an environment without the native module (Expo Go) never loads it.
    const BackgroundTask = await import('expo-background-task');
    if ((await BackgroundTask.getStatusAsync()) === BackgroundTask.BackgroundTaskStatus.Available) {
      await BackgroundTask.registerTaskAsync(PERIODIC_TASK, { minimumInterval: 15 });
    }
  } catch {
    // WorkManager unavailable — webhooks are still sent while the app is open.
  }
}
