import Storage from 'expo-sqlite/kv-store';

/**
 * Lightweight app preferences stored in expo-sqlite/kv-store (a separate key-value
 * SQLite database). Values are JSON-encoded so each key keeps its type.
 */
export type AiProviderId = 'gemini' | 'openai' | 'anthropic';

export interface Preferences {
  /** 'system' follows the OS light/dark setting. */
  colorMode: 'system' | 'light' | 'dark' | 'amoled';
  /** Id from THEME_PRESETS. */
  themePreset: string;
  /** Show completed tasks at the bottom of list views. */
  showCompleted: boolean;
  /** List new quick-add tasks land in when no ~list token is typed. */
  defaultListId: string;
  /** Email of the Google account signed in for Google Calendar, or null. */
  googleAccount: string | null;
  /** Email of the signed-in CanDo account (sync across devices), or null. Tokens and keys live in SecureStore. */
  accountEmail: string | null;
  /** Random id naming this device's sync copy. */
  syncDeviceId: string;
  /** The one-time "sync across devices?" offer after the first new task has been answered or dismissed. */
  syncPromptSeen: boolean;
  /** Last successful sync (epoch ms), or 0. */
  lastSyncAt: number;
  /** Device id → updated_at of the synced copies already merged. */
  syncSeen: Record<string, string>;
  /** First day of week for NLP + calendar: 0 = Sunday, 1 = Monday. */
  weekStartsOn: 0 | 1;
  /** Seconds the undo toast stays visible. */
  undoSeconds: number;
  /** Kova: active provider and the model id chosen for each provider. API keys live in SecureStore, never here. */
  aiProvider: AiProviderId;
  aiModels: Record<AiProviderId, string>;
  /** Kova: which local data is shared with the model as context. */
  aiContext: { tasks: boolean; lists: boolean; habits: boolean };
  /** Working hours used by Kova's auto-scheduler, 'HH:mm'. */
  workHours: { start: string; end: string };
  /** Pomodoro lengths in minutes. */
  focus: { work: number; shortBreak: number; longBreak: number; longEvery: number; autoStartBreaks: boolean };
  /** App lock. The PIN hash itself is stored in SecureStore. */
  appLock: { enabled: boolean; biometrics: boolean; graceSeconds: number };
  /** Reminder shown when a task with a due time is created without an explicit reminder (minutes before; null = off). */
  defaultReminderMin: number | null;
}

export const DEFAULT_PREFERENCES: Preferences = {
  colorMode: 'system',
  showCompleted: true,
  defaultListId: 'inbox',
  googleAccount: null,
  accountEmail: null,
  syncDeviceId: '',
  syncPromptSeen: false,
  lastSyncAt: 0,
  syncSeen: {},
  weekStartsOn: 1,
  undoSeconds: 5,
  themePreset: 'cando',
  aiProvider: 'gemini',
  aiModels: { gemini: 'gemini-4-hydrogen', openai: 'gpt-6.2-sol', anthropic: 'claude-sonnet-5-5' },
  aiContext: { tasks: true, lists: true, habits: true },
  workHours: { start: '09:00', end: '18:00' },
  focus: { work: 25, shortBreak: 5, longBreak: 15, longEvery: 4, autoStartBreaks: false },
  appLock: { enabled: false, biometrics: true, graceSeconds: 30 },
  defaultReminderMin: null,
};

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const key = (name: keyof Preferences): string => `pref.${name}`;

export function getPreference<K extends keyof Preferences>(name: K): Preferences[K] {
  const raw = Storage.getItemSync(key(name));
  if (raw === null) return DEFAULT_PREFERENCES[name];
  try {
    const parsed = JSON.parse(raw) as Preferences[K];
    const fallback = DEFAULT_PREFERENCES[name];
    // Object preferences gain new keys over time: fill any missing ones from the defaults.
    if (isPlainObject(fallback) && isPlainObject(parsed))
      return { ...(fallback as Record<string, unknown>), ...(parsed as Record<string, unknown>) } as Preferences[K];
    return parsed;
  } catch {
    return DEFAULT_PREFERENCES[name];
  }
}

export function setPreference<K extends keyof Preferences>(name: K, value: Preferences[K]): void {
  Storage.setItemSync(key(name), JSON.stringify(value));
}
