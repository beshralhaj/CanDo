import { xchacha20poly1305 } from '@noble/ciphers/chacha.js';
import { hkdf } from '@noble/hashes/hkdf.js';
import { pbkdf2Async } from '@noble/hashes/pbkdf2.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, hexToBytes, utf8ToBytes } from '@noble/hashes/utils.js';
import { gunzipSync, gzipSync, strFromU8, strToU8 } from 'fflate';

/**
 * End-to-end encryption for account sync. The password never leaves the phone:
 *
 *   master  = PBKDF2-SHA256(password, "cando:" + email, 200k rounds)
 *   auth    = HKDF(master, "cando-auth")    → hex, sent to the server as the account password
 *   kek     = HKDF(master, "cando-encrypt") → never leaves the phone
 *
 * A random 32-byte data key encrypts the sync files (XChaCha20-Poly1305); the server keeps it only
 * wrapped with `kek`. So the server (and whoever runs it) stores scrambled data and can't read tasks.
 * Pure TypeScript, no Expo imports, so the Node checks can test it.
 */
export const KDF_ROUNDS = 200_000;
const FILE_PREFIX = 'cando-e1:';

type Random = (n: number) => Uint8Array;
let random: Random = (n) => globalThis.crypto.getRandomValues(new Uint8Array(n));

/** The app plugs in expo-crypto here (Hermes has no global crypto). */
export function setRandomSource(fn: Random): void {
  random = fn;
}

export function randomKey(): Uint8Array {
  return random(32);
}

export interface DerivedKeys {
  /** Sent to the server as the account password (it can't be turned back into the real password). */
  authSecret: string;
  /** Wraps the data key. Stays on the phone. */
  kek: Uint8Array;
}

export const normalizeEmail = (email: string) => email.trim().toLowerCase();

export async function deriveKeys(email: string, password: string, rounds = KDF_ROUNDS): Promise<DerivedKeys> {
  const master = await pbkdf2Async(sha256, utf8ToBytes(password), utf8ToBytes(`cando:${normalizeEmail(email)}`), { c: rounds, dkLen: 32, asyncTick: 25 });
  const authSecret = bytesToHex(hkdf(sha256, master, undefined, utf8ToBytes('cando-auth'), 32));
  const kek = hkdf(sha256, master, undefined, utf8ToBytes('cando-encrypt'), 32);
  return { authSecret, kek };
}

function toBase64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

function fromBase64(text: string): Uint8Array {
  const s = atob(text);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

function seal(key: Uint8Array, plain: Uint8Array, aad: string): string {
  const nonce = random(24);
  const ct = xchacha20poly1305(key, nonce, utf8ToBytes(aad)).encrypt(plain);
  const out = new Uint8Array(nonce.length + ct.length);
  out.set(nonce);
  out.set(ct, nonce.length);
  return toBase64(out);
}

function open(key: Uint8Array, sealed: string, aad: string): Uint8Array {
  const raw = fromBase64(sealed);
  return xchacha20poly1305(key, raw.subarray(0, 24), utf8ToBytes(aad)).decrypt(raw.subarray(24));
}

export function wrapKey(kek: Uint8Array, dataKey: Uint8Array, keyId: string): string {
  return seal(kek, dataKey, `cando-key:${keyId}`);
}

/** Throws when the password is wrong (or the key was replaced after a password reset). */
export function unwrapKey(kek: Uint8Array, wrapped: string, keyId: string): Uint8Array {
  return open(kek, wrapped, `cando-key:${keyId}`);
}

/** Compress + encrypt a device's sync snapshot. `aad` binds it to its owner and device. */
export function sealText(dataKey: Uint8Array, text: string, aad: string): string {
  return FILE_PREFIX + seal(dataKey, gzipSync(strToU8(text)), aad);
}

export function openText(dataKey: Uint8Array, sealed: string, aad: string): string {
  if (!sealed.startsWith(FILE_PREFIX)) throw new Error('Unknown sync file format.');
  return strFromU8(gunzipSync(open(dataKey, sealed.slice(FILE_PREFIX.length), aad)));
}

export { bytesToHex, hexToBytes };
