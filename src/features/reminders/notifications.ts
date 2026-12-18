import Constants, { ExecutionEnvironment } from 'expo-constants';
import * as Notifications from 'expo-notifications';
import { AndroidImportance } from 'expo-notifications';
import { Platform } from 'react-native';

/**
 * Thin, crash-proof wrapper around expo-notifications (local notifications only — CanDo
 * never registers for push). Every call is guarded so a missing permission or an
 * unsupported environment degrades to "no notification" instead of an error.
 */

export type NotificationKind = 'reminder' | 'habit' | 'focus';

export const CHANNELS = { reminders: 'reminders', focus: 'focus' } as const;

export const isExpoGo = Constants.executionEnvironment === ExecutionEnvironment.StoreClient;

/** Category with Snooze 10m / Snooze 1h / Mark done buttons, attached to every task reminder. */
export const REMINDER_CATEGORY = 'cando-reminder';
export const REMINDER_ACTIONS = { snooze10: 'snooze-10', snooze60: 'snooze-60', done: 'done' } as const;

/** Payload stored on every CanDo notification. */
export interface CanDoNotificationData {
  source: 'cando';
  kind: NotificationKind;
  url: string | null;
  taskId?: string | null;
  checklistItemId?: string | null;
  reminderId?: string | null;
}

interface Content {
  title: string;
  body: string;
  kind: NotificationKind;
  url?: string;
  taskId?: string;
  checklistItemId?: string | null;
  reminderId?: string | null;
}

function buildContent(content: Content): Notifications.NotificationContentInput {
  const data: CanDoNotificationData = {
    source: 'cando',
    kind: content.kind,
    url: content.url ?? null,
    taskId: content.taskId ?? null,
    checklistItemId: content.checklistItemId ?? null,
    reminderId: content.reminderId ?? null,
  };
  return {
    title: content.title,
    body: content.body,
    sound: true,
    data: data as unknown as Record<string, unknown>,
    // Action buttons only make sense when there is a task to snooze or complete.
    ...(content.kind === 'reminder' && content.taskId ? { categoryIdentifier: REMINDER_CATEGORY } : {}),
  };
}

let configured = false;

export async function configureNotifications(): Promise<void> {
  if (configured) return;
  configured = true;
  try {
    Notifications.setNotificationHandler({
      handleNotification: async () => ({
        shouldShowBanner: true,
        shouldShowList: true,
        shouldPlaySound: true,
        shouldSetBadge: false,
      }),
    });
    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync(CHANNELS.reminders, {
        name: 'Task & habit reminders',
        importance: AndroidImportance.HIGH,
        vibrationPattern: [0, 200, 120, 200],
        lightColor: '#2C3E50',
      });
      await Notifications.setNotificationChannelAsync(CHANNELS.focus, {
        name: 'Focus timer',
        importance: AndroidImportance.HIGH,
      });
    }
    await Notifications.setNotificationCategoryAsync(REMINDER_CATEGORY, [
      { identifier: REMINDER_ACTIONS.snooze10, buttonTitle: 'Snooze 10m', options: { opensAppToForeground: false } },
      { identifier: REMINDER_ACTIONS.snooze60, buttonTitle: 'Snooze 1h', options: { opensAppToForeground: false } },
      { identifier: REMINDER_ACTIONS.done, buttonTitle: 'Mark done', options: { opensAppToForeground: false } },
    ]);
  } catch {
    // Unsupported environment (e.g. web) — reminders simply stay silent.
  }
}

export async function hasNotificationPermission(): Promise<boolean> {
  try {
    const status = await Notifications.getPermissionsAsync();
    return status.granted;
  } catch {
    return false;
  }
}

/** Asks once (when allowed by the OS). Returns whether notifications can be shown. */
export async function requestNotificationPermission(): Promise<boolean> {
  try {
    const current = await Notifications.getPermissionsAsync();
    if (current.granted) return true;
    if (!current.canAskAgain) return false;
    const next = await Notifications.requestPermissionsAsync();
    return next.granted;
  } catch {
    return false;
  }
}

export async function scheduleAt(fireAt: number, content: Content): Promise<string | null> {
  if (fireAt <= Date.now() + 1000) return null;
  try {
    return await Notifications.scheduleNotificationAsync({
      content: buildContent(content),
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DATE,
        date: fireAt,
        channelId: content.kind === 'focus' ? CHANNELS.focus : CHANNELS.reminders,
      },
    });
  } catch {
    return null;
  }
}

/** Repeating daily (weekday = null) or weekly (1 = Sunday … 7 = Saturday) notification. */
export async function scheduleRepeating(hour: number, minute: number, weekday: number | null, content: Content): Promise<string | null> {
  try {
    return await Notifications.scheduleNotificationAsync({
      content: buildContent(content),
      trigger:
        weekday === null
          ? { type: Notifications.SchedulableTriggerInputTypes.DAILY, hour, minute, channelId: CHANNELS.reminders }
          : { type: Notifications.SchedulableTriggerInputTypes.WEEKLY, weekday, hour, minute, channelId: CHANNELS.reminders },
    });
  } catch {
    return null;
  }
}

/** Shows a notification right away (geofence hits, foreground place checks). */
export async function presentNow(content: Content): Promise<string | null> {
  try {
    return await Notifications.scheduleNotificationAsync({ content: buildContent(content), trigger: { channelId: CHANNELS.reminders } });
  } catch {
    return null;
  }
}

/** Reads CanDo's payload from any notification (null for foreign ones). */
export function readData(notification: Notifications.Notification | null | undefined): CanDoNotificationData | null {
  const data = notification?.request.content.data as Partial<CanDoNotificationData> | null | undefined;
  return data?.source === 'cando' ? (data as CanDoNotificationData) : null;
}

export async function cancelNotification(id: string | null): Promise<void> {
  if (!id) return;
  try {
    await Notifications.cancelScheduledNotificationAsync(id);
  } catch {
    // already fired or never scheduled
  }
}

/** Cancels every scheduled CanDo notification of the given kinds. */
export async function cancelKinds(kinds: readonly NotificationKind[]): Promise<void> {
  try {
    const scheduled = await Notifications.getAllScheduledNotificationsAsync();
    for (const n of scheduled) {
      const data = n.content.data as { source?: unknown; kind?: unknown } | null;
      if (data?.source === 'cando' && typeof data.kind === 'string' && (kinds as readonly string[]).includes(data.kind)) {
        await Notifications.cancelScheduledNotificationAsync(n.identifier);
      }
    }
  } catch {
    // nothing to cancel
  }
}

/** Deep link carried by a tapped notification, if any. */
export function urlFromResponse(response: Notifications.NotificationResponse | null | undefined): string | null {
  const data = response?.notification.request.content.data as { source?: unknown; url?: unknown } | undefined;
  return data?.source === 'cando' && typeof data.url === 'string' ? data.url : null;
}
