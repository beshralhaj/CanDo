import * as QuickActions from 'expo-quick-actions';
import { Platform } from 'react-native';

/**
 * Long-press app-icon shortcuts. expo-quick-actions is a no-op when its native module is missing
 * (Expo Go), so this is always safe to call; the shortcuts appear in the installed APK.
 * Android icons come from the `androidIcons` entries of the expo-quick-actions plugin (app.json).
 */
const ITEMS: QuickActions.Action[] = [
  {
    id: 'new-task',
    title: 'New task',
    icon: Platform.OS === 'ios' ? 'symbol:plus.circle' : 'shortcut_add',
    params: { href: '/add' },
  },
  {
    id: 'today',
    title: 'Today',
    icon: Platform.OS === 'ios' ? 'symbol:sun.max' : 'shortcut_today',
    params: { href: '/' },
  },
  {
    id: 'focus',
    title: 'Start focus',
    icon: Platform.OS === 'ios' ? 'symbol:timer' : 'shortcut_focus',
    params: { href: '/focus?start=pomodoro' },
  },
  {
    id: 'kova',
    title: 'Ask Kova',
    icon: Platform.OS === 'ios' ? 'symbol:sparkles' : 'shortcut_kova',
    params: { href: '/kova' },
  },
];

export async function setupQuickActions(): Promise<void> {
  try {
    if (!(await QuickActions.isSupported())) return;
    await QuickActions.setItems(ITEMS);
  } catch {
    // Launcher without shortcut support.
  }
}
