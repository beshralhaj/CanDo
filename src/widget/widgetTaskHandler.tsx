import type { WidgetTaskHandlerProps } from 'react-native-android-widget';

import { openBackgroundDb } from '@/background/db';

import { TodayWidget } from './TodayWidget';
import { loadWidgetTasks, WIDGET_NAME } from './widgetData';

/** Headless handler the OS calls to (re)draw the widget — runs even when the app is closed. */
export async function widgetTaskHandler(props: WidgetTaskHandlerProps): Promise<void> {
  if (props.widgetInfo.widgetName !== WIDGET_NAME) return;
  switch (props.widgetAction) {
    case 'WIDGET_ADDED':
    case 'WIDGET_UPDATE':
    case 'WIDGET_RESIZED': {
      const db = await openBackgroundDb();
      const data = await loadWidgetTasks(db);
      props.renderWidget({ light: <TodayWidget {...data} />, dark: <TodayWidget {...data} dark /> });
      break;
    }
    default:
      break;
  }
}
