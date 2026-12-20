import * as Haptics from 'expo-haptics';

/**
 * Subtle, consistent haptics. Failures (no vibrator, web, system setting off) are ignored.
 * tap: buttons and the + button · select: tabs, segments, switches, pickers · success / warning: outcomes.
 */
export const haptic = {
  tap: () => void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined),
  select: () => void Haptics.selectionAsync().catch(() => undefined),
  success: () => void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined),
  warning: () => void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => undefined),
};
