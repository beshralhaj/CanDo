/**
 * Redirects incoming system links:
 * - content shared into CanDo from another app (Android share sheet) arrives as an expo-sharing link → share screen;
 * - account email links (sign-up confirmation, password reset) arrive as cando://account#access_token=…&type=… →
 *   Settings → Account & sync, with the link's values as route params.
 * Every other link passes through.
 */
const ACCOUNT_PARAMS = ['access_token', 'refresh_token', 'type', 'error_description'];

export function redirectSystemPath({ path }: { path: string; initial: boolean }): string {
  // Parsed by hand: custom-scheme URLs (cando://…) are handled inconsistently by URL implementations.
  if (/^[a-z][\w+.-]*:\/\/expo-sharing(?:[/?#]|$)/i.test(path)) return '/share';
  const account = /^cando:\/\/account\/?([?#].*)?$/i.exec(path);
  if (account) {
    const found = new URLSearchParams((account[1] ?? '').replace(/^[?#]/, '').replace('#', '&'));
    const out = new URLSearchParams();
    for (const k of ACCOUNT_PARAMS) {
      const v = found.get(k);
      if (v) out.set(k, v);
    }
    const q = out.toString();
    return q ? `/settings/account?${q}` : '/settings/account';
  }
  return path;
}
