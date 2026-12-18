import { useFocusEffect } from 'expo-router';
import { type SQLiteDatabase, useSQLiteContext } from 'expo-sqlite';
import { useCallback, useEffect, useRef, useState } from 'react';

import { useDataStore } from '@/stores/dataStore';

export interface DbQueryState<T> {
  /** Last successful result; kept while a refresh is in flight (no flicker). */
  data: T | undefined;
  error: Error | null;
  /** True until the result for the current deps/version has arrived. */
  loading: boolean;
  refetch: () => void;
}

type Primitive = string | number | boolean | null | undefined;

interface Settled<T> {
  key: string;
  data: T | undefined;
  error: Error | null;
}

/**
 * Runs `query` against the app database and re-runs it whenever data is invalidated,
 * when `deps` change, or when the screen regains focus (so relative lists like
 * "Today" stay correct after midnight). `deps` must be primitives.
 */
export function useDbQuery<T>(query: (db: SQLiteDatabase) => Promise<T>, deps: readonly Primitive[]): DbQueryState<T> {
  const db = useSQLiteContext();
  const version = useDataStore((s) => s.version);
  const [focusTick, setFocusTick] = useState(0);
  const [settled, setSettled] = useState<Settled<T>>({ key: '', data: undefined, error: null });
  const queryRef = useRef(query);
  const focusedOnce = useRef(false);

  useEffect(() => {
    queryRef.current = query;
  });

  useFocusEffect(
    useCallback(() => {
      // The first focus coincides with mount, which already runs the query.
      if (!focusedOnce.current) {
        focusedOnce.current = true;
        return;
      }
      setFocusTick((n) => n + 1);
    }, []),
  );

  const key = JSON.stringify([version, focusTick, ...deps]);

  useEffect(() => {
    let cancelled = false;
    queryRef
      .current(db)
      .then((data) => {
        if (!cancelled) setSettled({ key, data, error: null });
      })
      .catch((e: unknown) => {
        if (!cancelled) {
          setSettled((prev) => ({ key, data: prev.data, error: e instanceof Error ? e : new Error(String(e)) }));
        }
      });
    return () => {
      cancelled = true;
    };
  }, [db, key]);

  const refetch = useCallback(() => setFocusTick((n) => n + 1), []);
  return { data: settled.data, error: settled.error, loading: settled.key !== key, refetch };
}
