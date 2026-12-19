import Constants from 'expo-constants';
import { Platform } from 'react-native';

import { getPreference, setPreference } from '@/db/preferences';

/**
 * Sign in with Google, used for Google Calendar and for syncing through the user's own Google Drive
 * (the hidden app folder, which only CanDo can see). No CanDo server is involved: the phone talks to
 * Google directly with a short-lived access token from the system's Google account.
 *
 * The OAuth client ID is public (not a secret) and is set in app.json → expo.extra.googleWebClientId.
 * Until it's set, the Google screen explains how to create one instead of offering a broken button.
 */
export const GOOGLE_SCOPES = ['https://www.googleapis.com/auth/calendar.readonly', 'https://www.googleapis.com/auth/drive.appdata'];

export function googleWebClientId(): string | null {
  const id = (Constants.expoConfig?.extra as { googleWebClientId?: unknown } | undefined)?.googleWebClientId;
  return typeof id === 'string' && id.endsWith('.apps.googleusercontent.com') ? id : null;
}

/** Whether this build can sign in with Google at all. */
export function googleAvailable(): boolean {
  return Platform.OS === 'android' && googleWebClientId() !== null;
}

type SigninModule = typeof import('@react-native-google-signin/google-signin');
let loaded: Promise<SigninModule> | null = null;
let configured = false;

/** Loads the native module on first use, so screens that never touch Google never load it. */
async function signin(): Promise<SigninModule> {
  const clientId = googleWebClientId();
  if (!clientId) throw new Error('Google sign-in is not set up in this build.');
  loaded ??= import('@react-native-google-signin/google-signin');
  const mod = await loaded;
  if (!configured) {
    mod.GoogleSignin.configure({ webClientId: clientId, scopes: GOOGLE_SCOPES });
    configured = true;
  }
  return mod;
}

/** Shows Google's account picker. Returns the signed-in email, or null if the user backed out. */
export async function signInWithGoogle(): Promise<string | null> {
  const { GoogleSignin, isSuccessResponse } = await signin();
  await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
  const res = await GoogleSignin.signIn();
  if (!isSuccessResponse(res)) return null;
  const missing = GOOGLE_SCOPES.filter((s) => !res.data.scopes.includes(s));
  if (missing.length > 0) {
    const more = await GoogleSignin.addScopes({ scopes: missing });
    if (!more || !isSuccessResponse(more)) throw new Error('CanDo needs both permissions (Calendar and its Drive app folder) to work with Google.');
  }
  setPreference('googleAccount', res.data.user.email);
  return res.data.user.email;
}

export async function signOutOfGoogle(): Promise<void> {
  setPreference('googleAccount', null);
  try {
    const { GoogleSignin } = await signin();
    await GoogleSignin.signOut();
  } catch {
    // Already signed out, or Google isn't available: the local state above is what matters.
  }
}

export const googleAccount = (): string | null => getPreference('googleAccount');

/** A fresh access token, restoring the session silently if needed. */
async function accessToken(): Promise<string> {
  const { GoogleSignin } = await signin();
  if (!GoogleSignin.getCurrentUser()) {
    const res = await GoogleSignin.signInSilently();
    if (res.type !== 'success') {
      setPreference('googleAccount', null);
      throw new Error('Your Google sign-in expired. Sign in again in Settings → Google.');
    }
  }
  return (await GoogleSignin.getTokens()).accessToken;
}

/** fetch() against a Google API with the user's token; retries once with a fresh token after a 401. */
export async function googleFetch(url: string, init: RequestInit = {}): Promise<Response> {
  if (!googleAccount()) throw new Error('Not signed in to Google.');
  let token = await accessToken();
  const send = () => fetch(url, { ...init, headers: { ...(init.headers as Record<string, string> | undefined), Authorization: `Bearer ${token}` } });
  let res = await send();
  if (res.status === 401) {
    const { GoogleSignin } = await signin();
    await GoogleSignin.clearCachedAccessToken(token);
    token = await accessToken();
    res = await send();
  }
  if (!res.ok) {
    let detail = '';
    try {
      detail = ((await res.json()) as { error?: { message?: string } }).error?.message ?? '';
    } catch {
      // not JSON
    }
    throw new Error(`Google answered ${res.status}${detail ? `: ${detail}` : ''}`);
  }
  return res;
}
