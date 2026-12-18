/**
 * App entry. Background work must be registered at module scope before the router boots, so the
 * OS can run it while CanDo is closed: notification action buttons, geofences and the widget.
 */
import { Platform } from 'react-native';

import './src/background/tasks';
import { isExpoGo } from './src/features/reminders/notifications';

if (Platform.OS === 'android' && !isExpoGo) {
  // Native widget module is not in Expo Go — load it only in the APK / dev build.
  /* eslint-disable @typescript-eslint/no-require-imports */
  const { registerWidgetTaskHandler } = require('react-native-android-widget') as typeof import('react-native-android-widget');
  const { widgetTaskHandler } = require('./src/widget/widgetTaskHandler') as typeof import('./src/widget/widgetTaskHandler');
  /* eslint-enable @typescript-eslint/no-require-imports */
  registerWidgetTaskHandler(widgetTaskHandler);
}

// eslint-disable-next-line import/first
import 'expo-router/entry';
