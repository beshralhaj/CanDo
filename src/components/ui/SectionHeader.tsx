import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { spacing, typography } from '@/theme/tokens';
import { useTheme } from '@/theme/useTheme';

interface SectionHeaderProps {
  title: string;
  /** Short text action on the right ("See all", "Edit"). */
  actionLabel?: string;
  onAction?: () => void;
  /** Custom right-hand content (icons). Ignored when actionLabel is set. */
  right?: ReactNode;
}

export function SectionHeader({ title, actionLabel, onAction, right }: SectionHeaderProps) {
  const theme = useTheme();
  return (
    <View style={styles.row}>
      <Text style={[typography.overline, { color: theme.colors.textMuted }]} accessibilityRole="header">
        {title}
      </Text>
      {actionLabel && onAction ? (
        <Pressable onPress={onAction} hitSlop={12} accessibilityRole="button">
          <Text style={[typography.callout, { color: theme.colors.primary }]}>{actionLabel}</Text>
        </Pressable>
      ) : (
        right
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.xs,
    marginTop: spacing.sm,
    marginBottom: spacing.sm,
    minHeight: spacing.xl,
  },
});
