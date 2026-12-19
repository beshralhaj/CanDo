import type { WidgetTaskHandlerProps } from 'react-native-android-widget';

import { openBackgroundDb } from '@/background/db';
import { getHabitSummaries, tapHabitToday } from '@/features/habits/habitRepository';

import { HABIT_TAP } from './HabitsWidget';
import { renderWidgetByName } from './render';

/** Headless handler the OS calls to (re)draw widgets and handle in-widget taps — runs even when the app is closed. */
export async function widgetTaskHandler(props: WidgetTaskHandlerProps): Promise<void> {
  const name = props.widgetInfo.widgetName;
  switch (props.widgetAction) {
    case 'WIDGET_CLICK': {
      if (props.clickAction !== HABIT_TAP) return;
      const id = props.clickActionData?.id;
      const db = await openBackgroundDb();
      const habit = (await getHabitSummaries(db)).find((h) => h.id === id);
      if (habit) await tapHabitToday(db, habit);
      const trees = await renderWidgetByName(db, name);
      if (trees) props.renderWidget(trees);
      break;
    }
    case 'WIDGET_ADDED':
    case 'WIDGET_UPDATE':
    case 'WIDGET_RESIZED': {
      const db = await openBackgroundDb();
      const trees = await renderWidgetByName(db, name);
      if (trees) props.renderWidget(trees);
      break;
    }
    default:
      break;
  }
}
