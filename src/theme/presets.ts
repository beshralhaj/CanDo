import { buildTheme, type Theme, type ThemeMode, type ThemePreset } from './tokens';

/** 44 curated presets. Each works in Light, Dark and AMOLED. Ids are persisted — never rename one. */
export const THEME_PRESETS: readonly ThemePreset[] = [
  // Default: matches the logo (slate charcoal #2C3E50 on #F8FAFC paper).
  { id: 'cando', name: 'CanDo', primary: '#2C3E50', accent: '#4A6FA5', neutral: 'brand', darkPrimary: '#E2E8F0' },
  // The original indigo → cyan look, kept for anyone who preferred it.
  { id: 'electric', name: 'Electric', primary: '#4F46E5', accent: '#06B6D4', neutral: 'slate' },
  { id: 'minimal', name: 'Minimal', primary: '#27272A', accent: '#71717A', neutral: 'zinc', darkPrimary: '#E4E4E7' },
  { id: 'mono', name: 'Mono', primary: '#000000', accent: '#52525B', neutral: 'zinc', darkPrimary: '#FAFAFA' },
  { id: 'paper', name: 'Paper', primary: '#57534E', accent: '#A8A29E', neutral: 'sand' },
  { id: 'indigo', name: 'Indigo', primary: '#6366F1', accent: '#A5B4FC', neutral: 'slate' },
  { id: 'midnight', name: 'Midnight', primary: '#4338CA', accent: '#7C3AED', neutral: 'lavender' },
  { id: 'violet', name: 'Violet', primary: '#7C3AED', accent: '#C084FC', neutral: 'lavender' },
  { id: 'purple', name: 'Purple', primary: '#9333EA', accent: '#E879F9', neutral: 'lavender' },
  { id: 'lavender', name: 'Lavender', primary: '#8B5CF6', accent: '#F0ABFC', neutral: 'lavender' },
  { id: 'nebula', name: 'Nebula', primary: '#A855F7', accent: '#22D3EE', neutral: 'lavender' },
  { id: 'plum', name: 'Plum', primary: '#86198F', accent: '#DB2777', neutral: 'rose' },
  { id: 'fuchsia', name: 'Fuchsia', primary: '#C026D3', accent: '#F472B6', neutral: 'rose' },
  { id: 'pink', name: 'Pink', primary: '#DB2777', accent: '#FB7185', neutral: 'rose' },
  { id: 'blossom', name: 'Blossom', primary: '#EC4899', accent: '#F9A8D4', neutral: 'rose' },
  { id: 'rose', name: 'Rose', primary: '#E11D48', accent: '#FB923C', neutral: 'rose' },
  { id: 'red', name: 'Red', primary: '#DC2626', accent: '#F97316', neutral: 'stone' },
  { id: 'ember', name: 'Ember', primary: '#B91C1C', accent: '#F59E0B', neutral: 'stone' },
  { id: 'coral', name: 'Coral', primary: '#EF5B4C', accent: '#FDBA74', neutral: 'sand' },
  { id: 'sunset', name: 'Sunset', primary: '#F97316', accent: '#EC4899', neutral: 'sand' },
  { id: 'orange', name: 'Orange', primary: '#EA580C', accent: '#FACC15', neutral: 'stone' },
  { id: 'peach', name: 'Peach', primary: '#FB923C', accent: '#F472B6', neutral: 'sand' },
  { id: 'amber', name: 'Amber', primary: '#D97706', accent: '#F43F5E', neutral: 'sand' },
  { id: 'honey', name: 'Honey', primary: '#CA8A04', accent: '#EA580C', neutral: 'sand' },
  { id: 'mocha', name: 'Mocha', primary: '#92400E', accent: '#D97706', neutral: 'sand' },
  { id: 'lime', name: 'Lime', primary: '#65A30D', accent: '#14B8A6', neutral: 'mint' },
  { id: 'green', name: 'Green', primary: '#16A34A', accent: '#84CC16', neutral: 'mint' },
  { id: 'emerald', name: 'Emerald', primary: '#059669', accent: '#34D399', neutral: 'mint' },
  { id: 'mint', name: 'Mint', primary: '#10B981', accent: '#06B6D4', neutral: 'mint' },
  { id: 'jade', name: 'Jade', primary: '#047857', accent: '#0EA5E9', neutral: 'mint' },
  { id: 'forest', name: 'Forest', primary: '#166534', accent: '#CA8A04', neutral: 'mint' },
  { id: 'sage', name: 'Sage', primary: '#5F8D6E', accent: '#A3B18A', neutral: 'stone' },
  { id: 'teal', name: 'Teal', primary: '#0D9488', accent: '#2DD4BF', neutral: 'ocean' },
  { id: 'aurora', name: 'Aurora', primary: '#14B8A6', accent: '#8B5CF6', neutral: 'ocean' },
  { id: 'cyan', name: 'Cyan', primary: '#0891B2', accent: '#22D3EE', neutral: 'ocean' },
  { id: 'aqua', name: 'Aqua', primary: '#06B6D4', accent: '#3B82F6', neutral: 'ocean' },
  { id: 'sky', name: 'Sky', primary: '#0284C7', accent: '#38BDF8', neutral: 'ocean' },
  { id: 'ocean', name: 'Ocean', primary: '#0369A1', accent: '#14B8A6', neutral: 'ocean' },
  { id: 'blue', name: 'Blue', primary: '#2563EB', accent: '#60A5FA', neutral: 'slate' },
  { id: 'cobalt', name: 'Cobalt', primary: '#1D4ED8', accent: '#F59E0B', neutral: 'ocean' },
  { id: 'nordic', name: 'Nordic', primary: '#5E81AC', accent: '#88C0D0', neutral: 'slate' },
  { id: 'slate', name: 'Slate', primary: '#475569', accent: '#0EA5E9', neutral: 'slate' },
  { id: 'graphite', name: 'Graphite', primary: '#3F3F46', accent: '#F97316', neutral: 'zinc' },
  { id: 'stone', name: 'Stone', primary: '#78716C', accent: '#D97706', neutral: 'stone' },
];

export const DEFAULT_PRESET_ID = 'cando';

const cache = new Map<string, Theme>();

export function findPreset(id: string): ThemePreset {
  return THEME_PRESETS.find((p) => p.id === id) ?? THEME_PRESETS[0];
}

/** Memoised: building a theme does colour maths, so each preset/mode pair is built once. */
export function getTheme(presetId: string, mode: ThemeMode): Theme {
  const key = `${presetId}:${mode}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const theme = buildTheme(findPreset(presetId), mode);
  cache.set(key, theme);
  return theme;
}
