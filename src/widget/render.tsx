import type { ReactElement } from 'react';

import type { SQLiteDatabase } from '@/db/database';

import { FocusWidget } from './FocusWidget';
import { HabitsWidget } from './HabitsWidget';
import { ProgressWidget } from './ProgressWidget';
import { TodayWidget } from './TodayWidget';
import { FOCUS_WIDGET, HABITS_WIDGET, loadFocusData, loadHabitsData, loadProgressData, loadWidgetTasks, PROGRESS_WIDGET, WIDGET_NAME, type WidgetName } from './widgetData';

/** Loads a widget's data and builds its light / dark trees. Only used in the APK (native widget module). */
export async function renderWidgetByName(db: SQLiteDatabase, name: string): Promise<{ light: ReactElement; dark: ReactElement } | null> {
  switch (name as WidgetName) {
    case WIDGET_NAME: {
      const data = await loadWidgetTasks(db);
      return { light: <TodayWidget {...data} />, dark: <TodayWidget {...data} dark /> };
    }
    case FOCUS_WIDGET: {
      const data = await loadFocusData(db);
      return { light: <FocusWidget {...data} />, dark: <FocusWidget {...data} dark /> };
    }
    case PROGRESS_WIDGET: {
      const data = await loadProgressData(db);
      return { light: <ProgressWidget {...data} />, dark: <ProgressWidget {...data} dark /> };
    }
    case HABITS_WIDGET: {
      const data = await loadHabitsData(db);
      return { light: <HabitsWidget {...data} />, dark: <HabitsWidget {...data} dark /> };
    }
    default:
      return null;
  }
}
