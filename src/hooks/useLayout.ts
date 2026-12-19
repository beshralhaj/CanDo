import { useWindowDimensions } from 'react-native';

/** Content never gets wider than this on tablets; the rest becomes side margin. */
export const MAX_CONTENT_WIDTH = 860;
/** Width at which the tab bar moves to a side rail (tablets, large phones in landscape). */
export const RAIL_MIN_WIDTH = 900;
/** Android/iOS treat a device whose shorter side is at least this many dp as a tablet. */
export const TABLET_MIN_SIDE = 600;

export interface LayoutInfo {
  width: number;
  height: number;
  isTablet: boolean;
  /** Show the tab bar as a side rail. */
  rail: boolean;
  /** Horizontal padding that centres content at MAX_CONTENT_WIDTH (0 on phones). */
  gutter: number;
}

export function layoutFor(width: number, height: number, railWidth = 0): LayoutInfo {
  const rail = width >= RAIL_MIN_WIDTH;
  const usable = width - (rail ? railWidth : 0);
  return {
    width,
    height,
    isTablet: Math.min(width, height) >= TABLET_MIN_SIDE,
    rail,
    gutter: Math.max(0, Math.floor((usable - MAX_CONTENT_WIDTH) / 2)),
  };
}

/** Responsive layout facts for phones, tablets and iPads. */
export function useLayout(railWidth = 0): LayoutInfo {
  const { width, height } = useWindowDimensions();
  return layoutFor(width, height, railWidth);
}
