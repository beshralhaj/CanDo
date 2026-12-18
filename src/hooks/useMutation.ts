import { type SQLiteDatabase, useSQLiteContext } from 'expo-sqlite';
import { useCallback } from 'react';
import { Alert } from 'react-native';

import { invalidateData } from '@/stores/dataStore';

/**
 * Wraps a database write: runs it, refreshes every live query, and surfaces errors
 * in an alert instead of an unhandled promise rejection.
 */
export function useMutation(): <T>(action: (db: SQLiteDatabase) => Promise<T>) => Promise<T | undefined> {
  const db = useSQLiteContext();
  return useCallback(
    async <T,>(action: (db: SQLiteDatabase) => Promise<T>): Promise<T | undefined> => {
      try {
        const result = await action(db);
        return result;
      } catch (e) {
        const message = e instanceof Error ? e.message : String(e);
        Alert.alert('Something went wrong', message);
        return undefined;
      } finally {
        invalidateData();
      }
    },
    [db],
  );
}
