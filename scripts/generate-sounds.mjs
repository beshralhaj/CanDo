// Generates the seamless ambient loops used by the Focus mixer (assets/sounds/*.wav).
// Pure synthesis, no samples: everything is original and licence-free. Run: node scripts/generate-sounds.mjs
import { writeFileSync } from 'node:fs';

const RATE = 22050;

function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296 * 2 - 1;
  };
}

function normalise(buf, peak = 0.85) {
  let max = 0;
  for (const v of buf) max = Math.max(max, Math.abs(v));
  const k = max > 0 ? peak / max : 1;
  for (let i = 0; i < buf.length; i += 1) buf[i] *= k;
  return buf;
}

/** Crossfade the tail into the head so the loop has no click. */
function makeLoop(buf, fadeSec = 0.6) {
  const n = Math.floor(fadeSec * RATE);
  const out = buf.slice(0, buf.length - n);
  for (let i = 0; i < n; i += 1) {
    const t = i / n;
    out[i] = buf[i] * t + buf[buf.length - n + i] * (1 - t);
  }
  return out;
}

function white(seconds, seed) {
  const r = rng(seed);
  return Float32Array.from({ length: seconds * RATE }, () => r());
}

function pink(seconds, seed) {
  const r = rng(seed);
  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
  return Float32Array.from({ length: seconds * RATE }, () => {
    const w = r();
    b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759; b2 = 0.969 * b2 + w * 0.153852;
    b3 = 0.8665 * b3 + w * 0.3104856; b4 = 0.55 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.016898;
    const v = b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362; b6 = w * 0.115926;
    return v;
  });
}

function brown(seconds, seed) {
  const r = rng(seed);
  let last = 0;
  return Float32Array.from({ length: seconds * RATE }, () => {
    last = (last + 0.02 * r()) / 1.02;
    return last;
  });
}

function lowpass(buf, alpha) {
  let y = 0;
  return buf.map((x) => (y += alpha * (x - y)));
}

function rain(seconds, seed) {
  const base = normalise(lowpass(pink(seconds, seed), 0.35), 0.5);
  const r = rng(seed + 7);
  for (let i = 0; i < base.length; i += 1) {
    if (r() > 0.9993) { // droplets: short decaying high clicks
      const amp = 0.25 + Math.abs(r()) * 0.35;
      for (let k = 0; k < 220 && i + k < base.length; k += 1) base[i + k] += amp * Math.exp(-k / 35) * r();
    }
  }
  return base;
}

function waves(seconds, seed) {
  const b = normalise(brown(seconds, seed));
  const period = seconds / 2; // two swells per loop, so the loop is seamless
  return b.map((v, i) => v * (0.25 + 0.75 * Math.pow(Math.sin((Math.PI * i) / (period * RATE)), 2)));
}

function fan(seconds, seed) {
  const n = lowpass(white(seconds, seed), 0.08);
  return n.map((v, i) => v + 0.04 * Math.sin((2 * Math.PI * 120 * i) / RATE));
}

function writeWav(path, samples) {
  const data = Buffer.alloc(samples.length * 2);
  samples.forEach((v, i) => data.writeInt16LE(Math.max(-1, Math.min(1, v)) * 32767, i * 2));
  const header = Buffer.alloc(44);
  header.write('RIFF', 0); header.writeUInt32LE(36 + data.length, 4); header.write('WAVE', 8);
  header.write('fmt ', 12); header.writeUInt32LE(16, 16); header.writeUInt16LE(1, 20); header.writeUInt16LE(1, 22);
  header.writeUInt32LE(RATE, 24); header.writeUInt32LE(RATE * 2, 28); header.writeUInt16LE(2, 32); header.writeUInt16LE(16, 34);
  header.write('data', 36); header.writeUInt32LE(data.length, 40);
  writeFileSync(path, Buffer.concat([header, data]));
}

const sounds = {
  white: () => normalise(white(8, 1), 0.5),
  pink: () => normalise(pink(8, 2), 0.7),
  brown: () => normalise(brown(8, 3)),
  rain: () => normalise(rain(10, 4)),
  waves: () => normalise(waves(12, 5)),
  fan: () => normalise(fan(8, 6), 0.7),
};

for (const [name, make] of Object.entries(sounds)) {
  writeWav(new URL(`../assets/sounds/${name}.wav`, import.meta.url), makeLoop(make()));
  console.log(`assets/sounds/${name}.wav`);
}
