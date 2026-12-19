import { Platform } from 'react-native';

import type { SQLiteDatabase } from '@/db/database';
import { isExpoGo } from '@/features/reminders/notifications';

/** Home-screen widgets need native code that Expo Go doesn't ship — they exist only in the APK. */
export const widgetsSupported = Platform.OS === 'android' && !isExpoGo;

/** Redraws every placed CanDo widget after data changes. No-op in Expo Go / iOS. */
export async function refreshWidgets(db: SQLiteDatabase): Promise<void> {
  if (!widgetsSupported) return;
  try {
    const [{ requestWidgetUpdate }, { renderWidgetByName }, { ALL_WIDGETS }] = await Promise.all([
      import('react-native-android-widget'),
      import('./render'),
      import('./widgetData'),
    ]);
    for (const widgetName of ALL_WIDGETS) {
      const trees = await renderWidgetByName(db, widgetName);
      if (!trees) continue;
      await requestWidgetUpdate({ widgetName, renderWidget: () => trees }).catch(() => undefined);
    }
  } catch {
    // No widget placed or the module is unavailable — nothing to update.
  }
}
