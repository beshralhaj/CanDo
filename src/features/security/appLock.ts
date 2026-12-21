import { CryptoDigestAlgorithm, digestStringAsync, getRandomBytes } from 'expo-crypto';
import * as LocalAuthentication from 'expo-local-authentication';
import * as SecureStore from '@/features/security/secureStore';
import { create } from 'zustand';

import { getPreference, setPreference } from '@/db/preferences';

/**
 * App lock. The PIN is never stored: only a salted SHA-256 hash, in the OS secure store
 * (Android Keystore / iOS Keychain). Biometrics are optional and fall back to the PIN.
 */
const PIN_KEY = 'cando.applock.pin';

interface StoredPin {
  salt: string;
  hash: string;
}

const toHex = (bytes: Uint8Array) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');

async function hashPin(pin: string, salt: string): Promise<string> {
  return digestStringAsync(CryptoDigestAlgorithm.SHA256, `${salt}:${pin}`);
}

export const PIN_LENGTH = 4;

export async function hasPin(): Promise<boolean> {
  try {
    return (await SecureStore.getItemAsync(PIN_KEY)) !== null;
  } catch {
    return false;
  }
}

export async function setPin(pin: string): Promise<void> {
  if (!/^\d{4,8}$/.test(pin)) throw new Error('Use 4 to 8 digits.');
  const salt = toHex(getRandomBytes(16));
  const value: StoredPin = { salt, hash: await hashPin(pin, salt) };
  await SecureStore.setItemAsync(PIN_KEY, JSON.stringify(value));
}

export async function verifyPin(pin: string): Promise<boolean> {
  try {
    const raw = await SecureStore.getItemAsync(PIN_KEY);
    if (!raw) return false;
    const stored = JSON.parse(raw) as StoredPin;
    return (await hashPin(pin, stored.salt)) === stored.hash;
  } catch {
    return false;
  }
}

export async function clearPin(): Promise<void> {
  try {
    await SecureStore.deleteItemAsync(PIN_KEY);
  } catch {
    // nothing stored
  }
}

export interface BiometricSupport {
  available: boolean;
  label: string;
}

/** Whether biometrics can be used right now (hardware present + enrolled). */
export async function getBiometricSupport(): Promise<BiometricSupport> {
  try {
    const [hardware, enrolled, types] = await Promise.all([
      LocalAuthentication.hasHardwareAsync(),
      LocalAuthentication.isEnrolledAsync(),
      LocalAuthentication.supportedAuthenticationTypesAsync(),
    ]);
    const face = types.includes(LocalAuthentication.AuthenticationType.FACIAL_RECOGNITION);
    return { available: hardware && enrolled, label: face ? 'Face unlock' : 'Fingerprint' };
  } catch {
    return { available: false, label: 'Biometrics' };
  }
}

export async function authenticateWithBiometrics(): Promise<boolean> {
  try {
    const result = await LocalAuthentication.authenticateAsync({
      promptMessage: 'Unlock CanDo',
      cancelLabel: 'Use PIN',
      disableDeviceFallback: true,
    });
    return result.success;
  } catch {
    return false;
  }
}

interface LockState {
  locked: boolean;
  backgroundedAt: number | null;
  lock: () => void;
  unlock: () => void;
  markBackground: () => void;
  /** Re-locks when returning after the grace period. */
  markForeground: () => void;
}

export const useLockStore = create<LockState>((set, get) => ({
  locked: getPreference('appLock').enabled,
  backgroundedAt: null,
  lock: () => set({ locked: true }),
  unlock: () => set({ locked: false, backgroundedAt: null }),
  markBackground: () => {
    if (get().backgroundedAt === null) set({ backgroundedAt: Date.now() });
  },
  markForeground: () => {
    const { backgroundedAt } = get();
    const settings = getPreference('appLock');
    if (settings.enabled && backgroundedAt !== null && Date.now() - backgroundedAt >= settings.graceSeconds * 1000) set({ locked: true });
    set({ backgroundedAt: null });
  },
}));

export async function enableAppLock(pin: string, biometrics: boolean): Promise<void> {
  await setPin(pin);
  setPreference('appLock', { ...getPreference('appLock'), enabled: true, biometrics });
}

export async function disableAppLock(): Promise<void> {
  await clearPin();
  setPreference('appLock', { ...getPreference('appLock'), enabled: false });
  useLockStore.getState().unlock();
}
