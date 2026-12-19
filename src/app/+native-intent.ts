/**
 * Redirects incoming system links. Content shared into CanDo from another app (Android share sheet)
 * arrives as an expo-sharing link and opens the share screen; every other link passes through.
 */
export function redirectSystemPath({ path }: { path: string; initial: boolean }): string {
  try {
    if (new URL(path).hostname === 'expo-sharing') return '/share';
  } catch {
    // Relative paths (normal in-app links) aren't URLs: leave them alone.
  }
  return path;
}
