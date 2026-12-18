// Traces the reference logo (assets/brand/source/cando-logo-reference.png) into vector paths on the
// 512×512 brand canvas: assets/brand/source/mark.json, which scripts/generate-brand.mjs turns into
// every icon SVG and the in-app <Logo/>. Needs `potrace` (brew install potrace). Re-run only when the
// reference image changes: node scripts/trace-logo.mjs && npm run icons
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import sharp from 'sharp';

const root = path.resolve(import.meta.dirname, '..');
const SRC = path.join(root, 'assets', 'brand', 'source', 'cando-logo-reference.png');
const OUT = path.join(root, 'assets', 'brand', 'source', 'mark.json');
const UPSCALE = 8;
/** The mark's larger side on the 512 canvas (matches the old geometry, so icon insets stay valid). */
const EXTENT = 430;

// 1. Find the mark: dark pixels above the "CanDo" wordmark.
const { data, info } = await sharp(SRC).greyscale().raw().toBuffer({ resolveWithObject: true });
const rows = [];
for (let y = 0; y < info.height; y += 1) {
  let dark = false;
  for (let x = 0; x < info.width && !dark; x += 1) dark = data[y * info.width + x] < 140;
  rows.push(dark);
}
// The mark is the first band of dark rows; the wordmark starts after a blank gap.
const top = rows.indexOf(true);
let bottom = top;
while (bottom + 1 < rows.length && rows.slice(bottom + 1, bottom + 13).some(Boolean)) bottom += 1;
let left = info.width;
let right = 0;
for (let y = top; y <= bottom; y += 1)
  for (let x = 0; x < info.width; x += 1)
    if (data[y * info.width + x] < 140) {
      left = Math.min(left, x);
      right = Math.max(right, x);
    }
const pad = 6;
const crop = { left: left - pad, top: top - pad, width: right - left + 1 + 2 * pad, height: bottom - top + 1 + 2 * pad };

// 2. Upscale, smooth the JPEG-ish edges, threshold → PGM for potrace.
const W = crop.width * UPSCALE;
const H = crop.height * UPSCALE;
const bw = await sharp(SRC).extract(crop).greyscale().resize(W, H, { kernel: 'lanczos3' }).blur(UPSCALE * 0.45).threshold(150).raw().toBuffer();
const dir = await mkdtemp(path.join(tmpdir(), 'cando-trace-'));
const pgm = path.join(dir, 'mark.pgm');
await writeFile(pgm, Buffer.concat([Buffer.from(`P5\n${W} ${H}\n255\n`), bw]));
const svgFile = path.join(dir, 'mark.svg');
execFileSync('potrace', [pgm, '-s', '-o', svgFile, '--turdsize', '400', '--alphamax', '1.1', '--opttolerance', '1.2', '-u', '1']);
const svg = await readFile(svgFile, 'utf8');

// 3. potrace writes y-up coordinates under `translate(0,H) scale(1,-1)`; bake that plus fit-to-canvas
//    into the numbers. Its paths use absolute M and relative c / l only.
const k = EXTENT / Math.max(W, H);
const ox = 256 - (W * k) / 2;
const oy = 256 - (H * k) / 2;
const r = (n) => Math.round(n * 10) / 10;
const paths = [...svg.matchAll(/<path d="([^"]+)"/g)].map(([, d]) => {
  const tokens = d.replace(/([a-zA-Z])/g, ' $1 ').trim().split(/[\s,]+/);
  let out = '';
  let cmd = '';
  let nums = [];
  const flush = () => {
    if (!cmd) return;
    if (cmd === 'M') {
      for (let i = 0; i < nums.length; i += 2) out += `${i === 0 ? 'M' : 'L'}${r(ox + nums[i] * k)} ${r(oy + (H - nums[i + 1]) * k)}`;
    } else if (cmd === 'z' || cmd === 'Z') out += 'Z';
    else out += cmd + nums.map((n, i) => r(i % 2 === 0 ? n * k : -n * k)).join(' ');
    nums = [];
  };
  for (const t of tokens) {
    if (/^[a-zA-Z]$/.test(t)) {
      flush();
      cmd = t;
    } else nums.push(Number(t));
  }
  flush();
  return out.replace(/ -/g, '-');
});
if (paths.length === 0) throw new Error('potrace produced no paths');
await writeFile(OUT, `${JSON.stringify({ source: 'cando-logo-reference.png', canvas: 512, paths }, null, 2)}\n`);
console.log(`✓ ${path.relative(root, OUT)}: ${paths.length} paths, ${paths.join('').length} chars (crop ${crop.width}×${crop.height})`);
