/**
 * The desktop app runs in a web view, so the API treats requests as coming from a browser.
 * This header opts in to CORS for the user's own key, which is stored only on this computer.
 */
export const ANTHROPIC_BROWSER_HEADERS: Record<string, string> = { 'anthropic-dangerous-direct-browser-access': 'true' };
