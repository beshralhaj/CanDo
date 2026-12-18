import { create } from 'zustand';

import { getPreference, setPreference, type Preferences } from '@/db/preferences';

type ColorMode = Preferences['colorMode'];

interface ThemeState {
  presetId: string;
  colorMode: ColorMode;
  setPreset: (id: string) => void;
  setColorMode: (mode: ColorMode) => void;
}

/** Live theme selection. Changes apply instantly everywhere and persist to kv-store. */
export const useThemeStore = create<ThemeState>((set) => ({
  presetId: getPreference('themePreset'),
  colorMode: getPreference('colorMode'),
  setPreset: (presetId) => {
    setPreference('themePreset', presetId);
    set({ presetId });
  },
  setColorMode: (colorMode) => {
    setPreference('colorMode', colorMode);
    set({ colorMode });
  },
}));
