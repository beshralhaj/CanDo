import { useMemo } from 'react';
import { useColorScheme } from 'react-native';

import { useThemeStore } from '@/stores/themeStore';

import { getTheme } from './presets';
import type { Theme, ThemeMode } from './tokens';

/** Resolves 'system' against the OS setting. */
export function resolveMode(colorMode: 'system' | ThemeMode, scheme: string | null | undefined): ThemeMode {
  if (colorMode === 'system') return scheme === 'dark' ? 'dark' : 'light';
  return colorMode;
}

/** Current theme: the chosen preset in the chosen mode (persisted in kv-store). */
export function useTheme(): Theme {
  const scheme = useColorScheme();
  const presetId = useThemeStore((s) => s.presetId);
  const colorMode = useThemeStore((s) => s.colorMode);
  return useMemo(() => getTheme(presetId, resolveMode(colorMode, scheme)), [presetId, colorMode, scheme]);
}
