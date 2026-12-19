// Renders the SVG brand sources in assets/brand into the PNGs that app.json references.
// Usage: npm run icons   (needs the `sharp` dev dependency)
import { mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';

const root = path.resolve(import.meta.dirname, '..');
const brand = (file) => path.join(root, 'assets', 'brand', file);
const out = (file) => path.join(root, 'assets', file);

/** [source svg, output png, size px] */
const jobs = [
  ['logo.svg', 'icon.png', 1024],
  ['splash.svg', 'splash-icon.png', 1024],
  ['splash-dark.svg', 'splash-icon-dark.png', 1024],
  ['logo.svg', 'favicon.png', 48],
  ['logo.svg', 'logo-512.png', 512],
  ['adaptive-foreground.svg', 'android-icon-foreground.png', 1024],
  ['adaptive-background.svg', 'android-icon-background.png', 1024],
  ['adaptive-monochrome.svg', 'android-icon-monochrome.png', 1024],
  ['logo-small.svg', 'logo-24.png', 24],
  ['logo-small.svg', 'logo-24@3x.png', 72],
  ['shortcut-add.svg', 'shortcuts/add.png', 432],
  ['shortcut-today.svg', 'shortcuts/today.png', 432],
  ['shortcut-kova.svg', 'shortcuts/kova.png', 432],
  ['shortcut-focus.svg', 'shortcuts/focus.png', 432],
];

/** Non-square exports: [source svg, output png, width, height]. */
const wide = [
  ['widget-preview.svg', 'widget-preview.png', 520, 360],
  ['widget-preview-focus.svg', 'widget-preview-focus.png', 520, 260],
  ['widget-preview-progress.svg', 'widget-preview-progress.png', 520, 360],
  ['widget-preview-habits.svg', 'widget-preview-habits.png', 520, 300],
];

await mkdir(path.join(root, 'assets', 'shortcuts'), { recursive: true });
for (const [src, dest, size] of jobs) {
  const svg = await readFile(brand(src));
  await sharp(svg, { density: Math.ceil((72 * size) / 512) * 2 })
    .resize(size, size)
    .png()
    .toFile(out(dest));
  console.log(`✓ ${dest} (${size}×${size})`);
}

for (const [src, dest, width, height] of wide) {
  await sharp(await readFile(brand(src)), { density: 144 }).resize(width, height).png().toFile(out(dest));
  console.log(`✓ ${dest} (${width}×${height})`);
}
