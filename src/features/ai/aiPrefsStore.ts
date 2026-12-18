import { create } from 'zustand';

import { getPreference, setPreference, type Preferences } from '@/db/preferences';

import type { AiProviderId } from './providers';

/** Reactive mirror of Kova's preferences (provider, models, context toggles), persisted in kv-store. */
interface AiPrefsState {
  provider: AiProviderId;
  models: Preferences['aiModels'];
  context: Preferences['aiContext'];
  setProvider: (provider: AiProviderId) => void;
  setModel: (provider: AiProviderId, model: string) => void;
  setContext: (patch: Partial<Preferences['aiContext']>) => void;
}

export const useAiPrefsStore = create<AiPrefsState>((set, get) => ({
  provider: getPreference('aiProvider'),
  models: getPreference('aiModels'),
  context: getPreference('aiContext'),
  setProvider: (provider) => {
    setPreference('aiProvider', provider);
    set({ provider });
  },
  setModel: (provider, model) => {
    const models = { ...get().models, [provider]: model.trim() };
    setPreference('aiModels', models);
    set({ models });
  },
  setContext: (patch) => {
    const context = { ...get().context, ...patch };
    setPreference('aiContext', context);
    set({ context });
  },
}));
