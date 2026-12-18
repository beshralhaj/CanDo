import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';

import { KovaAvatar } from '@/features/ai/KovaAvatar';
import { spacing } from '@/theme/tokens';
import { useTheme } from '@/theme/useTheme';

interface FloatingActionsProps {
  /** Defaults for the quick-add modal (e.g. the selected calendar day, or the open list). */
  quickAdd?: { due?: number; allDay?: boolean; listId?: string };
  /** Hide the small Kova button (e.g. on the Kova tab itself). */
  showKova?: boolean;
}

/** Quick-add "+" (always one tap away) with a small Kova button stacked above it. */
export function FloatingActions({ quickAdd, showKova = true }: FloatingActionsProps) {
  const theme = useTheme();
  return (
    <View style={styles.wrap} pointerEvents="box-none">
      {showKova ? (
        <Pressable
          onPress={() => router.push('/kova')}
          accessibilityRole="button"
          accessibilityLabel="Ask Kova"
          style={({ pressed }) => [
            styles.kova,
            { backgroundColor: theme.colors.surface, borderColor: theme.colors.border, shadowColor: theme.colors.shadow },
            pressed && styles.pressed,
          ]}
        >
          <KovaAvatar size={30} />
        </Pressable>
      ) : null}
      <Pressable
        onPress={() => {
          void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
          const params: Record<string, string> = {};
          if (quickAdd?.due !== undefined) params.due = String(quickAdd.due);
          if (quickAdd?.allDay !== undefined) params.allDay = quickAdd.allDay ? '1' : '0';
          if (quickAdd?.listId) params.listId = quickAdd.listId;
          router.push({ pathname: '/add', params });
        }}
        accessibilityRole="button"
        accessibilityLabel="Add a task"
        style={({ pressed }) => [
          styles.fab,
          { backgroundColor: theme.colors.primary, shadowColor: theme.colors.primary },
          pressed && styles.pressed,
        ]}
      >
        <Ionicons name="add" size={30} color={theme.colors.primaryText} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', right: spacing.lg, bottom: spacing.lg, alignItems: 'center', gap: spacing.md },
  fab: {
    width: 58,
    height: 58,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    shadowOpacity: 0.35,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
    elevation: 6,
  },
  kova: {
    width: 46,
    height: 46,
    borderRadius: 16,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    shadowOpacity: 0.18,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
    elevation: 3,
  },
  pressed: { transform: [{ scale: 0.95 }] },
});
