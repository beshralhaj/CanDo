import { create } from 'zustand';

/**
 * Global invalidation counter. Every mutation calls `invalidate()`; every
 * `useDbQuery` re-runs when the counter changes. Simple, predictable and fast
 * enough for a single-user local database.
 */
interface DataState {
  version: number;
  invalidate: () => void;
}

export const useDataStore = create<DataState>((set) => ({
  version: 0,
  invalidate: () => set((s) => ({ version: s.version + 1 })),
}));

export const invalidateData = (): void => useDataStore.getState().invalidate();
