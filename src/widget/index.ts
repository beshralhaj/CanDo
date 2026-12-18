import { Platform } from 'react-native';

import type { SQLiteDatabase } from '@/db/database';
import { isExpoGo } from '@/features/reminders/notifications';

/** Home-screen widgets need native code that Expo Go doesn't ship — they exist only in the APK. */
export const widgetsSupported = Platform.OS === 'android' && !isExpoGo;

/** Redraws every placed "Today" widget after data changes. No-op in Expo Go / iOS. */
export async function refreshWidgets(db: SQLiteDatabase): Promise<void> {
  if (!widgetsSupported) return;
  try {
    const [{ requestWidgetUpdate }, { createElement }, { TodayWidget }, { loadWidgetTasks, WIDGET_NAME }] = await Promise.all([
      import('react-native-android-widget'),
      import('react'),
      import('./TodayWidget'),
      import('./widgetData'),
    ]);
    const data = await loadWidgetTasks(db);
    await requestWidgetUpdate({
      widgetName: WIDGET_NAME,
      renderWidget: () => ({ light: createElement(TodayWidget, data), dark: createElement(TodayWidget, { ...data, dark: true }) }),
    });
  } catch {
    // No widget placed or the module is unavailable — nothing to update.
  }
}
