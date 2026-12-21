/**
 * Secrets on desktop and web, same API as expo-secure-store.
 * In the desktop app they go to the OS keychain (macOS Keychain, Windows Credential Manager, Linux Secret Service)
 * through the shell's `secret_*` commands. In a plain browser they are kept in memory for this session only:
 * never written to disk, localStorage or SQLite.
 */
type Invoke = (cmd: string, args?: Record<string, unknown>) => Promise<unknown>;

const tauriInvoke = (): Invoke | undefined => (globalThis as { __TAURI__?: { core?: { invoke?: Invoke } } }).__TAURI__?.core?.invoke;
const memory = new Map<string, string>();

/** Accepted for API compatibility; the OS keychain decides when items are readable. */
export const WHEN_UNLOCKED_THIS_DEVICE_ONLY = 0;
type Options = { keychainAccessible?: number };

export async function getItemAsync(key: string, _options?: Options): Promise<string | null> {
  const invoke = tauriInvoke();
  if (!invoke) return memory.get(key) ?? null;
  return ((await invoke('secret_get', { key })) as string | null) ?? null;
}

export async function setItemAsync(key: string, value: string, _options?: Options): Promise<void> {
  const invoke = tauriInvoke();
  if (!invoke) {
    memory.set(key, value);
    return;
  }
  await invoke('secret_set', { key, value });
}

export async function deleteItemAsync(key: string, _options?: Options): Promise<void> {
  const invoke = tauriInvoke();
  if (!invoke) {
    memory.delete(key);
    return;
  }
  await invoke('secret_delete', { key });
}
