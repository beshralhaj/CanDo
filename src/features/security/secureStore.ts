/**
 * Secrets (API keys, the account session and data key, the app-lock PIN hash).
 * Phones: the system keystore through expo-secure-store. Desktop: see secureStore.web.ts.
 */
export { deleteItemAsync, getItemAsync, setItemAsync, WHEN_UNLOCKED_THIS_DEVICE_ONLY } from 'expo-secure-store';
