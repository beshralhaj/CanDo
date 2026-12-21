/**
 * Everything the app needs at start-up. Background work must be registered at module scope before the router boots,
 * so the OS can run it while CanDo is closed: notification action buttons, geofences and the widget.
 */
import { Platform } from 'react-native';

import './background/tasks';
import { isExpoGo } from './features/reminders/notifications';

if (Platform.OS === 'android' && !isExpoGo) {
  // Native widget module is not in Expo Go — load it only in the APK / dev build.
  /* eslint-disable @typescript-eslint/no-require-imports */
  const { registerWidgetTaskHandler } = require('react-native-android-widget') as typeof import('react-native-android-widget');
  const { widgetTaskHandler } = require('./widget/widgetTaskHandler') as typeof import('./widget/widgetTaskHandler');
  /* eslint-enable @typescript-eslint/no-require-imports */
  registerWidgetTaskHandler(widgetTaskHandler);
}

if (Platform.OS === 'web') {
  // react-native-web's Alert.alert does nothing; route it to CanDo's own dialog.
  /* eslint-disable-next-line @typescript-eslint/no-require-imports */
  (require('./components/ui/WebAlert') as typeof import('./components/ui/WebAlert')).installWebAlert();
}

if (Platform.OS === 'web' && typeof document !== 'undefined') {
  // Desktop: text fields show a caret and their own border, so drop the browser's focus ring around them.
  const style = document.createElement('style');
  style.textContent = 'input:focus, textarea:focus { outline: none; }';
  document.head.appendChild(style);
}

// eslint-disable-next-line import/first
import 'expo-router/entry';
