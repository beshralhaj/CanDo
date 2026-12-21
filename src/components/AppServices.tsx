import * as Notifications from 'expo-notifications';
import { router, type Href } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect } from 'react';
import * as ScreenOrientation from 'expo-screen-orientation';
import { AppState, Dimensions, Platform } from 'react-native';

import { registerBackgroundTasks } from '@/background/tasks';
import { useAiKeysStore } from '@/features/ai/keyStore';
import { sweepOrphanAttachmentFiles } from '@/features/attachments/attachmentFiles';
import { syncStaleSubscriptions } from '@/features/calendar/calendarRepository';
import { elapsedMs, phaseDurationMs, useFocusStore } from '@/features/focus/focusStore';
import { getBestStreakOverall } from '@/features/habits/habitRepository';
import { checkPlacesNow } from '@/features/reminders/geofence';
import { configureNotifications, urlFromResponse } from '@/features/reminders/notifications';
import { optimizeDb } from '@/db/database';
import { sweepOrphanAudio } from '@/features/audio/audioNotes';
import { deliverDueWebhooks } from '@/features/reminders/delivery';
import { handleReminderAction } from '@/features/reminders/reminderActions';
import { rescheduleNotifications } from '@/features/reminders/scheduler';
import { useLockStore } from '@/features/security/appLock';
import { evaluateAchievements } from '@/features/stats/xp';
import { invalidateData, useDataStore } from '@/stores/dataStore';
import { TABLET_MIN_SIDE } from '@/hooks/useLayout';
import { autoSync } from '@/features/sync/autoSync';
import '@/features/google/googleCalendar'; // registers the google:// calendar provider
import { refreshWidgets } from '@/widget';

/**
 * Background housekeeping that needs the database but renders nothing:
 * reminder scheduling, notification taps and action buttons, place checks, the focus timer,
 * calendar refresh, home-screen widget refresh, app-lock timing, attachment cleanup and achievements.
 */
/** Phone-only services (widgets, geofences, background tasks, local files) are skipped in the desktop app. */
const NATIVE = Platform.OS !== 'web';

export function AppServices() {
  const db = useSQLiteContext();

  // Phones stay in portrait; tablets and iPads rotate freely (app.json allows every orientation).
  useEffect(() => {
    if (!NATIVE) return;
    const { width, height } = Dimensions.get('screen');
    if (Math.min(width, height) < TABLET_MIN_SIDE) {
      ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.PORTRAIT_UP).catch(() => undefined);
    }
  }, []);

  // One-time startup work.
  useEffect(() => {
    void configureNotifications()
      .then(() => rescheduleNotifications(db))
      .catch(() => undefined);
    void useAiKeysStore.getState().refresh();
    if (NATIVE) {
      void registerBackgroundTasks();
      void checkPlacesNow(db);
      void refreshWidgets(db);
      void sweepOrphanAttachmentFiles(db);
      void sweepOrphanAudio(db);
    }
    setTimeout(() => void optimizeDb(db), 5000);
    void syncStaleSubscriptions(db).then(invalidateData);
    void autoSync(db, true);
    void getBestStreakOverall(db)
      .then((best) => evaluateAchievements(db, best))
      .catch(() => undefined);
  }, [db]);

  // Keep scheduled notifications in step with the data (debounced); local edits sync ~30 s later.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    let syncTimer: ReturnType<typeof setTimeout> | null = null;
    const scheduleSync = () => {
      if (syncTimer) clearTimeout(syncTimer);
      syncTimer = setTimeout(() => void autoSync(db, false), 30_000);
    };
    const unsubscribe = useDataStore.subscribe((state, prev) => {
      if (state.version === prev.version) return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        void rescheduleNotifications(db).catch(() => undefined);
        if (NATIVE) void refreshWidgets(db);
      }, 1500);
      scheduleSync();
    });
    return () => {
      unsubscribe();
      if (timer) clearTimeout(timer);
      if (syncTimer) clearTimeout(syncTimer);
    };
  }, [db]);

  // Reminder taps open the task; Snooze / Mark done buttons run without opening a screen.
  useEffect(() => {
    let sub: Notifications.EventSubscription | null = null;
    const handle = async (response: Notifications.NotificationResponse, delay: number) => {
      const handled = await handleReminderAction(db, response);
      invalidateData(); // also reschedules: an acknowledged persistent reminder stops re-firing
      if (handled) return;
      const url = urlFromResponse(response);
      if (url) setTimeout(() => router.push(url as Href), delay);
    };
    try {
      const last = Notifications.getLastNotificationResponse();
      if (last) void handle(last, 400);
      sub = Notifications.addNotificationResponseReceivedListener((response) => void handle(response, 0));
    } catch {
      // notifications unavailable in this environment
    }
    return () => sub?.remove();
  }, [db]);

  // Webhook reminders: sent by the phone itself, checked every minute while the app is open.
  useEffect(() => {
    const run = () => void deliverDueWebhooks(db).catch(() => undefined);
    run();
    const interval = setInterval(run, 60_000);
    return () => clearInterval(interval);
  }, [db]);

  // Focus timer: finish pomodoro phases even when the Focus tab is not visible.
  useEffect(() => {
    const tick = () => {
      const s = useFocusStore.getState();
      if (s.mode === 'pomodoro' && s.status === 'running' && elapsedMs(s) >= phaseDurationMs(s.phase)) {
        void s.completePhase(db);
      }
    };
    const interval = setInterval(tick, 1000);
    return () => clearInterval(interval);
  }, [db]);

  // App lock + refresh relative data when returning to the app.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'background' || state === 'inactive') {
        useLockStore.getState().markBackground();
      } else if (state === 'active') {
        useLockStore.getState().markForeground();
        invalidateData();
        void syncStaleSubscriptions(db).then(invalidateData);
        void checkPlacesNow(db);
        void autoSync(db, true);
      }
    });
    return () => sub.remove();
  }, [db]);

  return null;
}
