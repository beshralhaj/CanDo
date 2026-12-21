/**
 * App entry. On web (the desktop app) SQLite runs in a worker that loads asynchronously, while CanDo reads its
 * settings synchronously at start-up, so wait for the worker once before loading the app.
 */
import { Platform } from 'react-native';

/* eslint-disable @typescript-eslint/no-require-imports */
if (Platform.OS === 'web') {
  const { openDatabaseAsync } = require('expo-sqlite') as typeof import('expo-sqlite');
  void openDatabaseAsync('ExpoSQLiteStorage').then(() => require('./src/appEntry'));
} else {
  require('./src/appEntry');
}
/* eslint-enable @typescript-eslint/no-require-imports */
