import { Ionicons } from '@expo/vector-icons';
import type { ComponentProps } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { borderWidth, radius, size, spacing, typography } from '@/theme/tokens';
import { useTheme } from '@/theme/useTheme';

import { haptic } from './ui/haptics';

interface EmptyStateProps {
  icon: ComponentProps<typeof Ionicons>['name'];
  title: string;
  message?: string;
  /** Optional call to action shown under the message. */
  action?: { label: string; onPress: () => void };
}

export function EmptyState({ icon, title, message, action }: EmptyStateProps) {
  const theme = useTheme();
  const c = theme.colors;
  return (
    <View style={styles.wrap}>
      <View style={[styles.iconWrap, { backgroundColor: c.surface, borderColor: c.border }]}>
        <Ionicons name={icon} size={size.icon.xl - 4} color={c.textFaint} />
      </View>
      <Text style={[typography.headline, styles.title, { color: c.text }]}>{title}</Text>
      {message ? <Text style={[typography.callout, styles.message, { color: c.textMuted }]}>{message}</Text> : null}
      {action ? (
        <Pressable
          onPress={() => {
            haptic.tap();
            action.onPress();
          }}
          style={({ pressed }) => [styles.action, { backgroundColor: c.primary }, pressed && styles.pressed]}
          accessibilityRole="button"
        >
          <Text style={[typography.bodyStrong, { color: c.primaryText }]}>{action.label}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignItems: 'center', paddingVertical: spacing.xxxl, paddingHorizontal: spacing.xl },
  iconWrap: {
    width: size.iconBadge - 12,
    height: size.iconBadge - 12,
    borderRadius: radius.lg,
    borderWidth: borderWidth.card,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: { marginTop: spacing.lg, textAlign: 'center' },
  message: { textAlign: 'center', marginTop: spacing.xs, maxWidth: 300 },
  action: { marginTop: spacing.lg, borderRadius: radius.pill, paddingHorizontal: spacing.xl, minHeight: size.tap, justifyContent: 'center' },
  pressed: { opacity: 0.8 },
});
