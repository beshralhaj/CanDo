// Generates the CanDo brand SVGs in assets/brand/ and the shared path data in src/theme/brandMark.ts
// from the traced mark (assets/brand/source/mark.json), so the app icon and <Logo/> are identical.
// Usage: npm run icons
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const INK = '#2C3E50';
const PAPER = '#F8FAFC';

const f = (n) => Number(n.toFixed(2));

/**
 * The mark (two-stroke swoosh "C" + checkmark) is traced from the reference logo by
 * scripts/trace-logo.mjs into assets/brand/source/mark.json, on a 512×512 canvas.
 */
const { paths: MARK } = JSON.parse(await readFile(path.join(root, 'assets', 'brand', 'source', 'mark.json'), 'utf8'));

/** The mark scaled about the canvas centre (adaptive icons need padding for the safe zone). */
const markGroup = (fill, scale = 1) => {
  const t = scale === 1 ? '' : ` transform="translate(${f(256 - 256 * scale)} ${f(256 - 256 * scale)}) scale(${scale})"`;
  return `<g${t}>
    ${MARK.map((d) => `<path d="${d}" fill="${fill}"/>`).join('\n    ')}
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
files['shortcut-focus.svg'] = glyph('<circle cx="256" cy="272" r="96"/><path d="M256 272 V218 M226 150 H286"/>');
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

// Previews for the Focus, Progress and Habits widgets.
const pill = (x, y, w, h, fill, label, color) =>
  `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="18" fill="${fill}"/><text x="${x + w / 2}" y="${y + h / 2 + 8}" text-anchor="middle" font-family="sans-serif" font-size="22" font-weight="700" fill="${color}">${label}</text>`;
files['widget-preview-focus.svg'] = `<svg xmlns="http://www.w3.org/2000/svg" width="520" height="260" viewBox="0 0 520 260">
  <rect width="520" height="260" rx="36" fill="${PAPER}"/>
  <text x="28" y="58" font-family="sans-serif" font-size="30" font-weight="700" fill="#1E2B38">Focus</text>
  <text x="28" y="88" font-family="sans-serif" font-size="18" fill="#64748B">1h 15m today · 3 pomodoros</text>
  ${pill(28, 120, 222, 110, INK, 'Pomodoro', '#FFFFFF')}${pill(270, 120, 222, 110, '#FFFFFF', 'Stopwatch', '#1E2B38')}
</svg>
`;
const bars = [3, 5, 2, 6, 4, 7, 5]
  .map((v, i) => `<rect x="${44 + i * 66}" y="${330 - v * 18}" width="28" height="${v * 18}" rx="8" fill="${i === 6 ? INK : '#94A3B8'}"/>`)
  .join('');
files['widget-preview-progress.svg'] = `<svg xmlns="http://www.w3.org/2000/svg" width="520" height="360" viewBox="0 0 520 360">
  <rect width="520" height="360" rx="36" fill="${PAPER}"/>
  <text x="28" y="58" font-family="sans-serif" font-size="30" font-weight="700" fill="#1E2B38">Progress</text>
  <rect x="28" y="78" width="464" height="10" rx="5" fill="#E2E8F0"/><rect x="28" y="78" width="300" height="10" rx="5" fill="#1F9D6B"/>
  <text x="90" y="140" text-anchor="middle" font-family="sans-serif" font-size="28" font-weight="700" fill="#1E2B38">5/8</text>
  <text x="260" y="140" text-anchor="middle" font-family="sans-serif" font-size="28" font-weight="700" fill="#1E2B38">1h 15m</text>
  <text x="430" y="140" text-anchor="middle" font-family="sans-serif" font-size="28" font-weight="700" fill="#1E2B38">12</text>
  ${bars}
</svg>
`;
const habitRow = (y, name, done) =>
  `<rect x="28" y="${y}" width="464" height="54" rx="14" fill="#FFFFFF"/><circle cx="58" cy="${y + 27}" r="13" fill="${done ? INK : '#FFFFFF'}" stroke="${INK}" stroke-width="4"/><text x="86" y="${y + 35}" font-family="sans-serif" font-size="20" fill="#1E2B38">${name}</text>`;
files['widget-preview-habits.svg'] = `<svg xmlns="http://www.w3.org/2000/svg" width="520" height="300" viewBox="0 0 520 300">
  <rect width="520" height="300" rx="36" fill="${PAPER}"/>
  <text x="28" y="58" font-family="sans-serif" font-size="30" font-weight="700" fill="#1E2B38">Habits</text>
  ${habitRow(86, 'Read 20 pages', true)}${habitRow(150, 'Drink water', false)}${habitRow(214, 'Stretch', false)}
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
  /** Traced from assets/brand/source/cando-logo-reference.png (scripts/trace-logo.mjs). */
  paths: ${JSON.stringify(MARK)},
} as const;
`;
await writeFile(path.join(root, 'src', 'theme', 'brandMark.ts'), ts);
console.log('✓ src/theme/brandMark.ts');
