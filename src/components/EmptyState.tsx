import { Ionicons } from '@expo/vector-icons';
import type { ComponentProps } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { radius, spacing, typography } from '@/theme/tokens';
import { useTheme } from '@/theme/useTheme';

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
      <View style={[styles.iconWrap, { backgroundColor: c.primarySoft }]}>
        <Ionicons name={icon} size={34} color={c.primary} />
      </View>
      <Text style={[typography.headline, styles.title, { color: c.text }]}>{title}</Text>
      {message ? <Text style={[typography.callout, styles.message, { color: c.textMuted }]}>{message}</Text> : null}
      {action ? (
        <Pressable onPress={action.onPress} style={({ pressed }) => [styles.action, { backgroundColor: c.primary }, pressed && styles.pressed]} accessibilityRole="button">
          <Text style={[typography.bodyStrong, { color: c.primaryText }]}>{action.label}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignItems: 'center', paddingVertical: spacing.xxl * 1.5, paddingHorizontal: spacing.xl },
  iconWrap: { width: 76, height: 76, borderRadius: 38, alignItems: 'center', justifyContent: 'center' },
  title: { marginTop: spacing.lg, textAlign: 'center' },
  message: { textAlign: 'center', marginTop: spacing.sm, lineHeight: 21, maxWidth: 320 },
  action: { marginTop: spacing.lg, borderRadius: radius.pill, paddingHorizontal: spacing.xl, minHeight: 44, justifyContent: 'center' },
  pressed: { opacity: 0.8 },
});
