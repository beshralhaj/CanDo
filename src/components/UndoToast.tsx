import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { getPreference } from '@/db/preferences';
import { invalidateData } from '@/stores/dataStore';
import { useUndoStore } from '@/stores/undoStore';
import { fontSize, radius, spacing } from '@/theme/tokens';
import { useTheme } from '@/theme/useTheme';

/** Bottom snackbar offering to revert the last destructive action. Mounted once in the root layout. */
export function UndoToast() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const current = useUndoStore((s) => s.current);
  const dismiss = useUndoStore((s) => s.dismiss);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!current) return;
    const timer = setTimeout(() => dismiss(current.id), getPreference('undoSeconds') * 1000);
    return () => clearTimeout(timer);
  }, [current, dismiss]);

  if (!current) return null;

  const onUndo = async () => {
    if (busy) return;
    setBusy(true);
    dismiss(current.id);
    try {
      await current.undo();
    } finally {
      invalidateData();
      setBusy(false);
    }
  };

  return (
    <View pointerEvents="box-none" style={[styles.wrap, { bottom: insets.bottom + 84 }]}>
      <View style={[styles.toast, { backgroundColor: theme.colors.toast, shadowColor: theme.colors.shadow }]} accessibilityLiveRegion="polite">
        <Text style={[styles.message, { color: theme.colors.toastText }]} numberOfLines={2}>
          {current.message}
        </Text>
        <Pressable onPress={onUndo} hitSlop={12} accessibilityRole="button" accessibilityLabel="Undo">
          <Text style={[styles.action, { color: theme.dark ? theme.colors.toastText : theme.colors.accent }]}>UNDO</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  // Centred and capped so it stays a toast on wide windows instead of a full-width bar over the side rail.
  wrap: { position: 'absolute', left: spacing.lg, right: spacing.lg, alignItems: 'center' },
  toast: {
    width: '100%',
    maxWidth: 560,
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: radius.lg,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    gap: spacing.lg,
    elevation: 6,
    shadowOpacity: 0.2,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
  },
  message: { flex: 1, fontSize: fontSize.md },
  action: { fontSize: fontSize.md, fontWeight: '800', letterSpacing: 0.5 },
});
