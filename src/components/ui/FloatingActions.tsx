import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';

import { KovaAvatar } from '@/features/ai/KovaAvatar';
import { borderWidth, radius, size, spacing } from '@/theme/tokens';
import { useTheme } from '@/theme/useTheme';

import { haptic } from './haptics';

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
          <KovaAvatar size={size.icon.lg + 4} />
        </Pressable>
      ) : null}
      <Pressable
        onPress={() => {
          haptic.tap();
          const params: Record<string, string> = {};
          if (quickAdd?.due !== undefined) params.due = String(quickAdd.due);
          if (quickAdd?.allDay !== undefined) params.allDay = quickAdd.allDay ? '1' : '0';
          if (quickAdd?.listId) params.listId = quickAdd.listId;
          router.push({ pathname: '/add', params });
        }}
        accessibilityRole="button"
        accessibilityLabel="Add a task"
        style={({ pressed }) => [styles.fab, { backgroundColor: theme.colors.primary, shadowColor: theme.colors.shadow }, pressed && styles.pressed]}
      >
        <Ionicons name="add" size={size.icon.lg + 4} color={theme.colors.primaryText} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', right: spacing.lg, bottom: spacing.lg, alignItems: 'center', gap: spacing.md },
  fab: {
    width: size.fab,
    height: size.fab,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    shadowOpacity: 0.22,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 5,
  },
  kova: {
    width: size.fabSmall,
    height: size.fabSmall,
    borderRadius: radius.pill,
    borderWidth: borderWidth.card,
    alignItems: 'center',
    justifyContent: 'center',
    shadowOpacity: 0.12,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
    elevation: 2,
  },
  pressed: { transform: [{ scale: 0.94 }] },
});
