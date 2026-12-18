// Generates the CanDo brand mark (swoosh "C" + checkmark) as SVG sources in assets/brand/ and the
// shared path data in src/theme/brandMark.ts, so the app icon and <Logo/> are pixel-identical.
// Usage: node scripts/generate-brand.mjs && npm run icons
import { writeFile } from 'node:fs/promises';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const INK = '#2C3E50';
const PAPER = '#F8FAFC';

const rad = (deg) => (deg * Math.PI) / 180;
const pt = (cx, cy, r, deg) => [cx + r * Math.cos(rad(deg)), cy + r * Math.sin(rad(deg))];
const f = (n) => Number(n.toFixed(2));
const P = ([x, y]) => `${f(x)} ${f(y)}`;

/** Intersections of two circles. */
function intersect([x0, y0, r0], [x1, y1, r1]) {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const d = Math.hypot(dx, dy);
  const a = (r0 * r0 - r1 * r1 + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, r0 * r0 - a * a));
  const mx = x0 + (a * dx) / d;
  const my = y0 + (a * dy) / d;
  return [
    [mx + (h * dy) / d, my - (h * dx) / d],
    [mx - (h * dy) / d, my + (h * dx) / d],
  ];
}
const angleOf = (cx, cy, [x, y]) => (Math.atan2(y - cy, x - cx) * 180) / Math.PI;

// Everything is laid out on a 512 canvas around the C's centre.
// Measured from the reference logo (C centre ≈ (855, 348) px), scaled ×0.96 and centred.
const SHIFT = [16, -6];
const C = [250 + SHIFT[0], 262 + SHIFT[1]];

/**
 * Outer swoosh: a crescent tapering to points at both ends — the area inside circle A
 * (the C's outer edge) and outside circle B (offset toward the opening on the right).
 */
function outerSwoosh() {
  // Thickness ≈ (rA − rB) − o·u: zero at the tips (≈ −52° and 102°), ≈ 50 on the left.
  const A = [C[0], C[1], 196];
  const B = [C[0] + 35.6, C[1] + 15.9, 185.2];
  const [p, q] = intersect(A, B);
  // Order the tips: start at the upper-right tip, sweep counter-clockwise (screen) around the left.
  const [top, bottom] = angleOf(C[0], C[1], p) < angleOf(C[0], C[1], q) ? [p, q] : [q, p];
  return `M${P(top)} A${A[2]} ${A[2]} 0 1 0 ${P(bottom)} A${B[2]} ${B[2]} 0 1 1 ${P(top)} Z`;
}

/**
 * Inner swoosh: starts as a hairline at the top, thickens around the left and bottom,
 * and ends in a flat diagonal cut at the lower right (the C's terminal).
 */
function innerSwoosh() {
  const ro = 136; // leaves a clear gap inside the outer swoosh
  const A = [C[0], C[1], ro];
  const B = [C[0] + 6, C[1] - 20, ro - 22]; // inner edge, shifted up → hairline at the top, ≈ 42 at the bottom
  const [p, q] = intersect(A, B);
  const tip = p[1] < q[1] ? p : q; // the upper intersection is the hairline tip
  const endDeg = 38;
  const outerEnd = pt(A[0], A[1], A[2], endDeg);
  const innerEnd = pt(B[0], B[1], B[2], endDeg + 4);
  // Outer edge: tip → counter-clockwise around the left → outerEnd (large arc).
  // Flat cut to innerEnd, then the inner edge back to the tip (clockwise, large arc).
  return `M${P(tip)} A${A[2]} ${A[2]} 0 1 0 ${P(outerEnd)} L${P(innerEnd)} A${B[2]} ${B[2]} 0 1 1 ${P(tip)} Z`;
}

/** Checkmark as a solid polygon: short arm inside the C, long arm sweeping past the top-right. */
const CHECK_POINTS = [
  [173.2, 254.3],
  [203.9, 220.7],
  [250, 268.7],
  [391.1, 124.7],
  [424.7, 158.1],
  [250, 340.7],
];
const CHECK = { d: `M${CHECK_POINTS.map(([x, y]) => P([x + SHIFT[0], y + SHIFT[1]])).join(' L')} Z` };

const OUTER = outerSwoosh();
const INNER = innerSwoosh();

/** The mark scaled about the canvas centre (adaptive icons need padding for the safe zone). */
const markGroup = (fill, scale = 1) => {
  const t = scale === 1 ? '' : ` transform="translate(${f(256 - 256 * scale)} ${f(256 - 256 * scale)}) scale(${scale})"`;
  return `<g${t}>
    <path d="${OUTER}" fill="${fill}"/>
    <path d="${INNER}" fill="${fill}"/>
    <path d="${CHECK.d}" fill="${fill}"/>
  </g>`;
};

const svg = (body, size = 512) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 512 512">\n  ${body}\n</svg>\n`;

const files = {
  // App icon / splash: mark on paper, comfortably inset.
  'logo.svg': svg(`<rect width="512" height="512" fill="${PAPER}"/>\n  ${markGroup(INK, 0.8)}`),
  // Small header mark: same geometry, rounded paper tile.
  'logo-small.svg': svg(`<rect width="512" height="512" rx="112" fill="${PAPER}"/>\n  ${markGroup(INK, 0.78)}`, 24),
  // Android adaptive icon: content must stay inside the central 66% safe zone (338 of 512).
  'adaptive-foreground.svg': svg(markGroup(INK, 0.56)),
  // Splash marks are transparent: app.json supplies the light (#F8FAFC) / dark (#0E1621) background.
  'splash.svg': svg(markGroup(INK, 0.9)),
  'splash-dark.svg': svg(markGroup('#E2E8F0', 0.9)),
  'adaptive-background.svg': svg(`<rect width="512" height="512" fill="${PAPER}"/>`),
  'adaptive-monochrome.svg': svg(markGroup('#000000', 0.56)),
};

// App-shortcut glyphs (long-press the icon): ink glyph centred in the adaptive safe zone.
const glyph = (body) => svg(`<g fill="none" stroke="${INK}" stroke-width="34" stroke-linecap="round" stroke-linejoin="round">${body}</g>`);
files['shortcut-add.svg'] = glyph('<path d="M256 176 V336 M176 256 H336"/>');
files['shortcut-today.svg'] = glyph(
  '<rect x="166" y="178" width="180" height="168" rx="26"/><path d="M166 230 H346 M212 154 V196 M300 154 V196"/><path d="M216 284 L246 312 L298 260"/>',
);
files['shortcut-kova.svg'] = svg(
  `<path fill="${INK}" d="M250 156 C258 222 282 246 348 254 C282 262 258 286 250 352 C242 286 218 262 152 254 C218 246 242 222 250 156 Z"/><path fill="${INK}" fill-opacity="0.7" d="M330 150 C333 172 341 180 363 183 C341 186 333 194 330 216 C327 194 319 186 297 183 C319 180 327 172 330 150 Z"/>`,
);

// Widget picker preview (what the "Today" widget looks like on the home screen).
const row = (y, w, color) =>
  `<rect x="28" y="${y}" width="464" height="54" rx="14" fill="#FFFFFF"/><rect x="28" y="${y}" width="6" height="54" rx="3" fill="${color}"/><rect x="50" y="${y + 20}" width="${w}" height="14" rx="7" fill="#CBD5E1"/>`;
files['widget-preview.svg'] = `<svg xmlns="http://www.w3.org/2000/svg" width="520" height="360" viewBox="0 0 520 360">
  <rect width="520" height="360" rx="36" fill="${PAPER}"/>
  <text x="28" y="58" font-family="sans-serif" font-size="30" font-weight="700" fill="#1E2B38">Today</text>
  <text x="28" y="88" font-family="sans-serif" font-size="18" fill="#64748B">3 to do</text>
  <circle cx="462" cy="62" r="30" fill="${INK}"/><path d="M462 48 V76 M448 62 H476" stroke="#FFFFFF" stroke-width="5" stroke-linecap="round"/>
  ${row(116, 260, '#E5484D')}${row(184, 200, '#F59E0B')}${row(252, 300, '#3B82F6')}
</svg>
`;

for (const [name, content] of Object.entries(files)) {
  await writeFile(path.join(root, 'assets', 'brand', name), content);
  console.log(`✓ assets/brand/${name}`);
}

const ts = `// Generated by scripts/generate-brand.mjs — do not edit by hand.
/** CanDo mark geometry on a 512×512 canvas (shared by the app icon SVGs and <Logo/>). */
export const BRAND_MARK = {
  ink: '${INK}',
  paper: '${PAPER}',
  outer: '${OUTER}',
  inner: '${INNER}',
  check: '${CHECK.d}',
} as const;
`;
await writeFile(path.join(root, 'src', 'theme', 'brandMark.ts'), ts);
console.log('✓ src/theme/brandMark.ts');
