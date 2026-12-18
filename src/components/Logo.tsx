import Svg, { G, Path, Rect } from 'react-native-svg';

import { BRAND_MARK } from '@/theme/brandMark';

interface LogoProps {
  size?: number;
  /** Mark colour. Defaults to the brand slate; pass a theme colour to tint it (e.g. on dark surfaces). */
  color?: string;
  /** Draw the off-white rounded tile behind the mark (app-icon look). */
  tile?: boolean;
}

/**
 * CanDo brand mark (two-stroke swoosh "C" + checkmark, traced from the reference logo), drawn natively so it is crisp at any size.
 * Geometry is shared with assets/brand/*.svg via `BRAND_MARK` (scripts/generate-brand.mjs).
 */
export function Logo({ size = 24, color = BRAND_MARK.ink, tile = false }: LogoProps) {
  const scale = tile ? 0.78 : 0.94;
  const offset = 256 - 256 * scale;
  return (
    <Svg width={size} height={size} viewBox="0 0 512 512" accessibilityLabel="CanDo">
      {tile ? <Rect width={512} height={512} rx={112} fill={BRAND_MARK.paper} /> : null}
      <G transform={`translate(${offset} ${offset}) scale(${scale})`} fill={color}>
        {BRAND_MARK.paths.map((d, i) => (
          <Path key={i} d={d} />
        ))}
      </G>
    </Svg>
  );
}
