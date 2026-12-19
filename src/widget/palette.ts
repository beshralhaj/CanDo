import type { ColorProp } from 'react-native-android-widget';

/** Widget colours (the CanDo slate palette), light and dark. */
export interface Palette {
  bg: ColorProp;
  card: ColorProp;
  text: ColorProp;
  muted: ColorProp;
  accent: ColorProp;
  danger: ColorProp;
  success: ColorProp;
  accentText: ColorProp;
  track: ColorProp;
}

export const LIGHT: Palette = {
  bg: '#F8FAFC',
  card: '#FFFFFF',
  text: '#1E2B38',
  muted: '#64748B',
  accent: '#2C3E50',
  danger: '#D64545',
  success: '#1F9D6B',
  accentText: '#FFFFFF',
  track: '#E2E8F0',
};

export const DARK: Palette = {
  bg: '#0E1621',
  card: '#16202D',
  text: '#F1F5F9',
  muted: '#94A3B8',
  accent: '#A9BCD6',
  danger: '#FF6B6E',
  success: '#4ADE9B',
  accentText: '#0E1621',
  track: '#253244',
};
