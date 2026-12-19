/**
 * A small Supabase client over plain fetch: email/password accounts (Supabase Auth) and the two sync
 * tables (PostgREST). No Expo imports, so the Node checks can run it against a fake server.
 * The "password" it sends is the derived auth secret from crypto.ts, never the user's real password.
 */
export interface Session {
  accessToken: string;
  refreshToken: string;
  /** Epoch ms when the access token expires. */
  expiresAt: number;
  userId: string;
  email: string;
}

export interface SessionStore {
  load(): Promise<Session | null>;
  save(session: Session | null): Promise<void>;
}

export interface SupabaseConfig {
  url: string;
  anonKey: string;
  store: SessionStore;
  fetchFn?: typeof fetch;
}

export class AccountError extends Error {
  constructor(
    message: string,
    readonly code: string | null = null,
    readonly status = 0,
  ) {
    super(message);
  }
}

const FRIENDLY: Record<string, string> = {
  invalid_credentials: 'Wrong email or password.',
  invalid_grant: 'Wrong email or password.',
  email_not_confirmed: 'Confirm your email first: open the link in the email we sent, then sign in.',
  user_already_exists: 'There’s already an account with this email. Sign in instead.',
  email_exists: 'There’s already an account with this email. Sign in instead.',
  over_email_send_rate_limit: 'Too many emails were sent. Wait a few minutes and try again.',
  over_request_rate_limit: 'Too many attempts. Wait a few minutes and try again.',
  email_address_invalid: 'That email address doesn’t look right.',
  validation_failed: 'That email address doesn’t look right.',
  signup_disabled: 'New accounts are switched off on this server.',
  refresh_token_not_found: 'You were signed out. Sign in again.',
  session_not_found: 'You were signed out. Sign in again.',
};

interface TokenResponse {
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
  user?: { id: string; email?: string };
}

export interface SupabaseClient {
  currentSession(): Promise<Session | null>;
  /** Returns null when the server wants the email confirmed first. */
  signUp(email: string, authSecret: string, redirectTo: string): Promise<Session | null>;
  signIn(email: string, authSecret: string): Promise<Session>;
  /** From the tokens in an email link (password reset or sign-up confirmation). */
  sessionFromTokens(accessToken: string, refreshToken: string, expiresIn?: number): Promise<Session>;
  requestPasswordReset(email: string, redirectTo: string): Promise<void>;
  updatePassword(authSecret: string): Promise<void>;
  signOut(): Promise<void>;
  /** Authenticated PostgREST call, e.g. rest('sync_files?select=device_id'). */
  rest<T>(path: string, init?: { method?: string; body?: unknown; prefer?: string }): Promise<T>;
}

export function createSupabaseClient({ url, anonKey, store, fetchFn = fetch }: SupabaseConfig): SupabaseClient {
  const base = url.replace(/\/+$/, '');
  let session: Session | null | undefined;

  const call = async (path: string, init: { method?: string; body?: unknown; token?: string; prefer?: string } = {}): Promise<Response> => {
    const headers: Record<string, string> = { apikey: anonKey, 'Content-Type': 'application/json' };
    // New sb_publishable_ keys aren't JWTs: they go only in `apikey`, and Authorization carries the user's token.
    if (init.token) headers.Authorization = `Bearer ${init.token}`;
    if (init.prefer) headers.Prefer = init.prefer;
    let res: Response;
    try {
      res = await fetchFn(`${base}${path}`, { method: init.method ?? 'GET', headers, body: init.body === undefined ? undefined : JSON.stringify(init.body) });
    } catch {
      throw new AccountError('Can’t reach the sync server. Check your internet connection.', 'offline');
    }
    if (!res.ok) {
      let code: string | null = null;
      let msg = `Server error (${res.status})`;
      try {
        const j = (await res.json()) as Record<string, unknown>;
        code = (j.error_code ?? j.code ?? j.error ?? null) as string | null;
        if (typeof code !== 'string') code = null;
        msg = String(j.msg ?? j.message ?? j.error_description ?? msg);
      } catch {
        // not JSON
      }
      if (res.status === 503 || res.status === 540) msg = 'The sync server is paused or unavailable. Try again later.';
      throw new AccountError((code && FRIENDLY[code]) || msg, code, res.status);
    }
    return res;
  };

  const toSession = (t: TokenResponse, fallbackEmail = ''): Session => {
    if (!t.access_token || !t.refresh_token || !t.user) throw new AccountError('Unexpected answer from the sync server.');
    return {
      accessToken: t.access_token,
      refreshToken: t.refresh_token,
      expiresAt: Date.now() + (t.expires_in ?? 3600) * 1000,
      userId: t.user.id,
      email: t.user.email ?? fallbackEmail,
    };
  };

  const setSession = async (s: Session | null) => {
    session = s;
    await store.save(s);
  };

  const load = async () => {
    if (session === undefined) session = await store.load();
    return session;
  };

  let refreshing: Promise<Session> | null = null;
  const refresh = (s: Session): Promise<Session> =>
    (refreshing ??= (async () => {
      try {
        const res = await call('/auth/v1/token?grant_type=refresh_token', { method: 'POST', body: { refresh_token: s.refreshToken } });
        const next = toSession((await res.json()) as TokenResponse, s.email);
        await setSession(next);
        return next;
      } catch (e) {
        // A revoked/expired refresh token means signed out; network errors keep the session for later.
        if (e instanceof AccountError && e.status >= 400 && e.status < 500) await setSession(null);
        throw e;
      } finally {
        refreshing = null;
      }
    })());

  const validSession = async (): Promise<Session> => {
    const s = await load();
    if (!s) throw new AccountError('Sign in first.', 'signed_out');
    return s.expiresAt - Date.now() < 60_000 ? refresh(s) : s;
  };

  return {
    currentSession: load,

    async signUp(email, authSecret, redirectTo) {
      const res = await call(`/auth/v1/signup?redirect_to=${encodeURIComponent(redirectTo)}`, { method: 'POST', body: { email, password: authSecret } });
      const j = (await res.json()) as TokenResponse & { id?: string };
      if (!j.access_token) return null;
      const s = toSession(j, email);
      await setSession(s);
      return s;
    },

    async signIn(email, authSecret) {
      const res = await call('/auth/v1/token?grant_type=password', { method: 'POST', body: { email, password: authSecret } });
      const s = toSession((await res.json()) as TokenResponse, email);
      await setSession(s);
      return s;
    },

    async sessionFromTokens(accessToken, refreshToken, expiresIn = 3600) {
      const res = await call('/auth/v1/user', { token: accessToken });
      const user = (await res.json()) as { id: string; email?: string };
      const s = toSession({ access_token: accessToken, refresh_token: refreshToken, expires_in: expiresIn, user });
      await setSession(s);
      return s;
    },

    async requestPasswordReset(email, redirectTo) {
      await call(`/auth/v1/recover?redirect_to=${encodeURIComponent(redirectTo)}`, { method: 'POST', body: { email } });
    },

    async updatePassword(authSecret) {
      const s = await validSession();
      await call('/auth/v1/user', { method: 'PUT', token: s.accessToken, body: { password: authSecret } });
    },

    async signOut() {
      const s = await load();
      await setSession(null);
      if (s) await call('/auth/v1/logout', { method: 'POST', token: s.accessToken }).catch(() => undefined);
    },

    async rest<T>(path: string, init: { method?: string; body?: unknown; prefer?: string } = {}) {
      let s = await validSession();
      const go = (token: string) => call(`/rest/v1/${path}`, { ...init, token });
      let res: Response;
      try {
        res = await go(s.accessToken);
      } catch (e) {
        if (!(e instanceof AccountError) || e.status !== 401) throw e;
        s = await refresh(s);
        res = await go(s.accessToken);
      }
      const text = await res.text();
      return (text ? JSON.parse(text) : null) as T;
    },
  };
}
