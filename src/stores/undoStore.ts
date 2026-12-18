import { create } from 'zustand';

export interface UndoEntry {
  id: number;
  message: string;
  /** Reverts the action. Called at most once. */
  undo: () => Promise<void>;
}

interface UndoState {
  current: UndoEntry | null;
  show: (message: string, undo: () => Promise<void>) => void;
  dismiss: (id?: number) => void;
}

let counter = 0;

export const useUndoStore = create<UndoState>((set, get) => ({
  current: null,
  show: (message, undo) => {
    counter += 1;
    set({ current: { id: counter, message, undo } });
  },
  dismiss: (id) => {
    const current = get().current;
    if (current && (id === undefined || current.id === id)) set({ current: null });
  },
}));

/** Shows the undo toast for a reversible action. */
export const showUndo = (message: string, undo: () => Promise<void>): void =>
  useUndoStore.getState().show(message, undo);
