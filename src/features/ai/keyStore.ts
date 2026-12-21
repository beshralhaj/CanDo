import * as SecureStore from '@/features/security/secureStore';
import { create } from 'zustand';

import { PROVIDER_ORDER, type AiProviderId } from './providers';

/**
 * API keys live only in the OS secure store (Android Keystore-backed / iOS Keychain).
 * They are never written to SQLite, kv-store, backups or logs, and never shown in full.
 */
const keyName = (provider: AiProviderId) => `cando.ai.key.${provider}`;

export async function getApiKey(provider: AiProviderId): Promise<string | null> {
  try {
    return await SecureStore.getItemAsync(keyName(provider));
  } catch {
    return null;
  }
}

export async function saveApiKey(provider: AiProviderId, key: string): Promise<void> {
  const trimmed = key.trim();
  if (!trimmed) throw new Error('Paste an API key first.');
  if (/\s/.test(trimmed)) throw new Error('API keys never contain spaces — check the pasted value.');
  await SecureStore.setItemAsync(keyName(provider), trimmed, { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY });
  useAiKeysStore.getState().setHasKey(provider, true);
}

export async function deleteApiKey(provider: AiProviderId): Promise<void> {
  try {
    await SecureStore.deleteItemAsync(keyName(provider));
  } finally {
    useAiKeysStore.getState().setHasKey(provider, false);
  }
}

/** "sk-…abcd" — enough to recognise a key without revealing it. */
export function maskKey(key: string): string {
  if (key.length <= 8) return '••••';
  return `${key.slice(0, 4)}••••${key.slice(-4)}`;
}

interface AiKeysState {
  loaded: boolean;
  hasKey: Record<AiProviderId, boolean>;
  /** Last 4 characters only, for display. */
  hints: Record<AiProviderId, string | null>;
  setHasKey: (provider: AiProviderId, has: boolean) => void;
  refresh: () => Promise<void>;
}

export const useAiKeysStore = create<AiKeysState>((set) => ({
  loaded: false,
  hasKey: { gemini: false, openai: false, anthropic: false },
  hints: { gemini: null, openai: null, anthropic: null },
  setHasKey: (provider, has) => {
    set((s) => ({ hasKey: { ...s.hasKey, [provider]: has } }));
    void useAiKeysStore.getState().refresh();
  },
  refresh: async () => {
    const hasKey = { gemini: false, openai: false, anthropic: false };
    const hints: Record<AiProviderId, string | null> = { gemini: null, openai: null, anthropic: null };
    for (const p of PROVIDER_ORDER) {
      const key = await getApiKey(p);
      hasKey[p] = key !== null;
      hints[p] = key ? maskKey(key) : null;
    }
    set({ loaded: true, hasKey, hints });
  },
}));
