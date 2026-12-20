import { StyleSheet, type TextStyle } from 'react-native';

import type { Priority } from '@/features/tasks/types';

import { alpha, ensureContrast, mix, readableOn } from './color';

/**
 * Design tokens. Every component reads colours through `useTheme()`, so the 40+
 * presets in `presets.ts` are pure data: a preset + a mode (light / dark / AMOLED)
 * is turned into a full `Theme` by `buildTheme`.
 */
export interface ColorTokens {
  background: string;
  surface: string;
  surfaceAlt: string;
  /** Subtle fill for pressed rows, inputs and chips. */
  fill: string;
  border: string;
  borderStrong: string;
  text: string;
  textMuted: string;
  textFaint: string;
  primary: string;
  primaryText: string;
  /** Primary tinted onto the surface — selected rows, soft buttons, icon tiles. */
  primarySoft: string;
  accent: string;
  success: string;
  warning: string;
  danger: string;
  info: string;
  muted: string;
  overlay: string;
  toast: string;
  toastText: string;
  tabBar: string;
  shadow: string;
  /** Text and icons on a saturated fill (list / habit / tag colours, danger buttons, event bars). */
  onColor: string;
  /** Secondary text on a saturated fill. */
  onColorMuted: string;
  /** Translucent badge or track on a saturated fill. */
  onColorSoft: string;
}

export type ThemeMode = 'light' | 'dark' | 'amoled';

export interface Theme {
  id: string;
  name: string;
  mode: ThemeMode;
  dark: boolean;
  colors: ColorTokens;
  priority: Record<Priority, string>;
  /** Two-stop brand gradient for hero surfaces (progress ring, Kova avatar). */
  gradient: readonly [string, string];
}

/** Neutral families give presets their character (cool, warm, tinted…). */
export type NeutralFamily = 'brand' | 'slate' | 'zinc' | 'stone' | 'sand' | 'mint' | 'rose' | 'ocean' | 'lavender';

interface NeutralScale {
  light: { background: string; surface: string; surfaceAlt: string; border: string; text: string; textMuted: string; textFaint: string };
  dark: { background: string; surface: string; surfaceAlt: string; border: string; text: string; textMuted: string; textFaint: string };
}

export const NEUTRALS: Record<NeutralFamily, NeutralScale> = {
  /** The CanDo brand palette: crisp off-white paper, white cards, soft slate borders; navy-slate at night. */
  brand: {
    light: { background: '#F8FAFC', surface: '#FFFFFF', surfaceAlt: '#F1F5F9', border: '#E2E8F0', text: '#1E2B38', textMuted: '#4A5B6C', textFaint: '#94A3B8' },
    dark: { background: '#0E1621', surface: '#16202D', surfaceAlt: '#1D2938', border: '#28374A', text: '#F1F5F9', textMuted: '#A7B6C8', textFaint: '#64748B' },
  },
  slate: {
    light: { background: '#F6F7FB', surface: '#FFFFFF', surfaceAlt: '#EEF1F6', border: '#E3E7EF', text: '#0F172A', textMuted: '#4B5568', textFaint: '#94A0B4' },
    dark: { background: '#0B0E16', surface: '#141823', surfaceAlt: '#1B2130', border: '#252C3D', text: '#F1F4F9', textMuted: '#A6B0C3', textFaint: '#667089' },
  },
  zinc: {
    light: { background: '#F7F7F8', surface: '#FFFFFF', surfaceAlt: '#F0F0F2', border: '#E4E4E7', text: '#18181B', textMuted: '#52525B', textFaint: '#A1A1AA' },
    dark: { background: '#0C0C0E', surface: '#161618', surfaceAlt: '#1E1E21', border: '#2A2A2E', text: '#F4F4F5', textMuted: '#A1A1AA', textFaint: '#6B6B73' },
  },
  stone: {
    light: { background: '#F8F7F5', surface: '#FFFFFF', surfaceAlt: '#F1EFEC', border: '#E7E4DF', text: '#1C1917', textMuted: '#57534E', textFaint: '#A8A29E' },
    dark: { background: '#0E0D0C', surface: '#181715', surfaceAlt: '#211F1D', border: '#2E2B28', text: '#F5F5F4', textMuted: '#AFA9A3', textFaint: '#726C66' },
  },
  sand: {
    light: { background: '#FBF8F3', surface: '#FFFEFB', surfaceAlt: '#F4EEE4', border: '#EAE1D3', text: '#2A2118', textMuted: '#6B5D4D', textFaint: '#B0A290' },
    dark: { background: '#100D0A', surface: '#1B1712', surfaceAlt: '#241F18', border: '#332B22', text: '#F7F1E8', textMuted: '#BCAE9B', textFaint: '#7D705F' },
  },
  mint: {
    light: { background: '#F4F8F6', surface: '#FFFFFF', surfaceAlt: '#EAF2EE', border: '#DCE7E1', text: '#0F1F18', textMuted: '#45594F', textFaint: '#8EA398' },
    dark: { background: '#09100D', surface: '#111A16', surfaceAlt: '#18231E', border: '#22302A', text: '#EEF6F2', textMuted: '#A0B5AB', textFaint: '#62776D' },
  },
  rose: {
    light: { background: '#FBF6F7', surface: '#FFFFFF', surfaceAlt: '#F5ECEE', border: '#EDDFE2', text: '#22121A', textMuted: '#664E58', textFaint: '#AE96A0' },
    dark: { background: '#110B0D', surface: '#1B1316', surfaceAlt: '#241A1E', border: '#33252A', text: '#F8EEF1', textMuted: '#BEA6AE', textFaint: '#7C6670' },
  },
  ocean: {
    light: { background: '#F3F7FA', surface: '#FFFFFF', surfaceAlt: '#E8F0F6', border: '#DAE5EE', text: '#0C1A26', textMuted: '#435768', textFaint: '#8CA1B2' },
    dark: { background: '#080E14', surface: '#0F1821', surfaceAlt: '#16212D', border: '#1F2D3B', text: '#ECF4FA', textMuted: '#9DB2C4', textFaint: '#5F7486' },
  },
  lavender: {
    light: { background: '#F7F6FC', surface: '#FFFFFF', surfaceAlt: '#EFEDF8', border: '#E3E0F0', text: '#17132A', textMuted: '#544E6E', textFaint: '#A09AB8' },
    dark: { background: '#0D0B15', surface: '#16131F', surfaceAlt: '#1E1A2A', border: '#2A2539', text: '#F2F0FA', textMuted: '#ADA7C4', textFaint: '#6E6886' },
  },
};

export interface ThemePreset {
  id: string;
  name: string;
  primary: string;
  accent: string;
  neutral: NeutralFamily;
  /** Optional primary for dark modes (e.g. a near-white instead of a dimmed dark brand colour). */
  darkPrimary?: string;
}

export const BRAND = {
  /** Deep slate charcoal of the logo mark. */
  ink: '#2C3E50',
  /** Off-white paper the mark sits on. */
  paper: '#F8FAFC',
  /** Steel-blue companion used for gradients and accents. */
  steel: '#4A6FA5',
  /** Lighter steel for the bottom of the Kova mark's gradient. */
  steelLight: '#5B7FB5',
  /** The spark drawn on the Kova mark. */
  spark: '#FFFFFF',
} as const;

const STATUS_LIGHT = { success: '#0E9F6E', warning: '#D97706', danger: '#E5484D', info: '#2F6FEB' };
const STATUS_DARK = { success: '#3DD68C', warning: '#F5B544', danger: '#FF6B6E', info: '#6FA3FF' };

/** Turns a preset + mode into the full token set used by every screen. */
export function buildTheme(preset: ThemePreset, mode: ThemeMode): Theme {
  const dark = mode !== 'light';
  const n = dark ? NEUTRALS[preset.neutral].dark : NEUTRALS[preset.neutral].light;
  const amoled = mode === 'amoled';
  const background = amoled ? '#000000' : n.background;
  const surface = amoled ? mix('#000000', n.surface, 0.55) : n.surface;
  const surfaceAlt = amoled ? mix('#000000', n.surfaceAlt, 0.7) : n.surfaceAlt;
  const border = amoled ? mix('#000000', n.border, 0.75) : n.border;

  // Keep the brand colour recognisable but always legible against the surface.
  const primary = ensureContrast(dark ? (preset.darkPrimary ?? mix(preset.primary, '#FFFFFF', 0.12)) : preset.primary, surface, dark ? 4 : 3.2);
  const accent = ensureContrast(preset.accent, surface, 2.6);
  const status = dark ? STATUS_DARK : STATUS_LIGHT;

  return {
    id: preset.id,
    name: preset.name,
    mode,
    dark,
    gradient: [primary, accent],
    colors: {
      background,
      surface,
      surfaceAlt,
      fill: dark ? mix(surface, '#FFFFFF', 0.06) : mix(surface, n.text, 0.045),
      border,
      borderStrong: dark ? mix(border, '#FFFFFF', 0.12) : mix(border, '#000000', 0.1),
      text: n.text,
      textMuted: n.textMuted,
      textFaint: n.textFaint,
      primary,
      primaryText: readableOn(primary),
      primarySoft: mix(surface, primary, dark ? 0.2 : 0.11),
      accent,
      ...status,
      muted: n.textFaint,
      overlay: dark ? 'rgba(0, 0, 0, 0.62)' : alpha(n.text, 0.38),
      toast: dark ? n.text : mix(n.text, '#000000', 0.2),
      toastText: dark ? background : '#FFFFFF',
      tabBar: amoled ? '#000000' : surface,
      shadow: dark ? '#000000' : alpha(n.text, 0.5),
      onColor: '#FFFFFF',
      onColorMuted: alpha('#FFFFFF', 0.85),
      onColorSoft: alpha('#FFFFFF', 0.22),
    },
    priority: {
      0: n.textFaint,
      1: status.info,
      2: status.warning,
      3: status.danger,
    },
  };
}

export const spacing = { xxs: 2, xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32, xxxl: 48 } as const;
export const radius = { xs: 6, sm: 8, md: 12, lg: 16, xl: 22, pill: 999 } as const;
export const fontSize = { nano: 9, micro: 10, xs: 11, sm: 13, md: 15, lg: 17, xl: 22, xxl: 28, hero: 34 } as const;

/** Border widths: hairline dividers between rows, 1px outlines on elevated cards. */
export const borderWidth = { hairline: StyleSheet.hairlineWidth, card: 1, strong: 2 } as const;

/** Fixed component sizes, so headers, buttons and inputs line up on every screen. */
export const size = {
  /** Minimum touch target (Material + HIG). */
  tap: 44,
  control: 48,
  controlSmall: 36,
  header: 56,
  fab: 56,
  fabSmall: 44,
  iconBadge: 76,
  pill: 30,
  /** Tappable list row (folders, pickers, task links). */
  row: 52,
  /** Focus play button. */
  play: 84,
  /** Bottom padding of scrolling content so the floating + and Kova buttons never cover the last row. */
  fabClearance: 140,
  /** Small square icon tile next to a row or tile label. */
  tile: 32,
  icon: { xs: 14, sm: 16, md: 20, lg: 24, xl: 34 },
} as const;

/** Animation durations (ms). */
export const motion = { fast: 120, base: 200, slow: 320 } as const;

/** Typography scale — every text style comes from here. */
export const typography = {
  display: { fontSize: 34, lineHeight: 40, fontWeight: '800', letterSpacing: -1 },
  largeTitle: { fontSize: 32, lineHeight: 38, fontWeight: '800', letterSpacing: -0.8 },
  title: { fontSize: 22, lineHeight: 28, fontWeight: '700', letterSpacing: -0.4 },
  title3: { fontSize: 20, lineHeight: 25, fontWeight: '800', letterSpacing: -0.3 },
  headline: { fontSize: 17, lineHeight: 22, fontWeight: '600', letterSpacing: -0.2 },
  body: { fontSize: 15, lineHeight: 21, fontWeight: '400' },
  bodyStrong: { fontSize: 15, lineHeight: 21, fontWeight: '600' },
  callout: { fontSize: 14, lineHeight: 19, fontWeight: '500' },
  subhead: { fontSize: 13, lineHeight: 17, fontWeight: '700' },
  caption: { fontSize: 12, lineHeight: 16, fontWeight: '500' },
  overline: { fontSize: 11, lineHeight: 14, fontWeight: '700', letterSpacing: 0.8, textTransform: 'uppercase' },
  label: { fontSize: 11, lineHeight: 14, fontWeight: '600' },
  micro: { fontSize: 10, lineHeight: 12, fontWeight: '600' },
  nano: { fontSize: 9, lineHeight: 11, fontWeight: '600' },
  stat: { fontSize: 24, lineHeight: 28, fontWeight: '800', fontVariant: ['tabular-nums'] },
  hero: { fontSize: 34, lineHeight: 40, fontWeight: '800', letterSpacing: -1, fontVariant: ['tabular-nums'] },
  keypad: { fontSize: 28, lineHeight: 34, fontWeight: '500' },
  timer: { fontSize: 56, lineHeight: 64, fontWeight: '300', letterSpacing: -1, fontVariant: ['tabular-nums'] },
} as const satisfies Record<string, TextStyle>;

/** Minimum touch target (Material + HIG). */
export const TAP = size.tap;

export { SWATCHES } from './swatches';
