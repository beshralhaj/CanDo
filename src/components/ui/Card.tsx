import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { borderWidth, radius, spacing } from '@/theme/tokens';
import { useTheme } from '@/theme/useTheme';

interface CardProps {
  children: ReactNode;
  /** Adds inner padding (rows inside a card usually bring their own). */
  padded?: boolean;
  onPress?: () => void;
  onLongPress?: () => void;
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
}

/** Elevated surface: rounded corners and a 1px border instead of a heavy shadow. */
export function Card({ children, padded = false, onPress, onLongPress, style, accessibilityLabel }: CardProps) {
  const theme = useTheme();
  const base = [styles.card, padded && styles.padded, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border }, style];
  if (!onPress && !onLongPress) return <View style={base}>{children}</View>;
  return (
    <Pressable
      onPress={onPress}
      onLongPress={onLongPress}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      style={({ pressed }) => [base, pressed && { backgroundColor: theme.colors.fill }]}
    >
      {children}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: radius.lg, borderWidth: borderWidth.card, overflow: 'hidden' },
  padded: { padding: spacing.lg },
});
