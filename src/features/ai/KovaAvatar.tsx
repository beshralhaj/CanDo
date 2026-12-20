import Svg, { Defs, LinearGradient, Path, RadialGradient, Stop } from 'react-native-svg';
import { BRAND } from '@/theme/tokens';

const HEX = 'M256 44 L439.6 150 L439.6 362 L256 468 L72.4 362 L72.4 150 Z';
const SPARK = 'M246 128 C258 210 290 242 372 254 C290 266 258 298 246 380 C234 298 202 266 120 254 C202 242 234 210 246 128 Z';
const SPARK_SMALL = 'M356 118 C360 146 370 156 398 160 C370 164 360 174 356 202 C352 174 342 164 314 160 C342 156 352 146 356 118 Z';

/** Kova's avatar (same artwork as assets/brand/kova.svg). */
export function KovaAvatar({ size = 32 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 512 512" accessibilityLabel="Kova">
      <Defs>
        <LinearGradient id="kova-bg" x1="64" y1="40" x2="448" y2="472" gradientUnits="userSpaceOnUse">
          <Stop offset="0" stopColor={BRAND.ink} />
          <Stop offset="1" stopColor={BRAND.steelLight} />
        </LinearGradient>
        <RadialGradient id="kova-glow" cx="200" cy="150" r="300" gradientUnits="userSpaceOnUse">
          <Stop offset="0" stopColor={BRAND.spark} stopOpacity={0.25} />
          <Stop offset="1" stopColor={BRAND.spark} stopOpacity={0} />
        </RadialGradient>
      </Defs>
      <Path d={HEX} fill="url(#kova-bg)" stroke="url(#kova-bg)" strokeWidth={56} strokeLinejoin="round" />
      {size > 28 ? <Path d={HEX} fill="url(#kova-glow)" /> : null}
      <Path d={SPARK} fill={BRAND.spark} />
      {size > 20 ? <Path d={SPARK_SMALL} fill={BRAND.spark} fillOpacity={0.78} /> : null}
    </Svg>
  );
}

/** Single-colour spark used as the tab-bar icon. */
export function KovaGlyph({ size = 24, color }: { size?: number; color: string }) {
  return (
    <Svg width={size} height={size} viewBox="96 96 320 320">
      <Path d={SPARK} fill={color} />
      <Path d={SPARK_SMALL} fill={color} fillOpacity={0.7} />
    </Svg>
  );
}
