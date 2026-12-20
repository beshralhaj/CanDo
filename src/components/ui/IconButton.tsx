import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet, View } from 'react-native';

import { borderWidth, radius, size, spacing } from '@/theme/tokens';
import { useTheme } from '@/theme/useTheme';

import type { IconName } from './ListItem';

interface IconButtonProps {
  icon: IconName;
  onPress: () => void;
  onLongPress?: () => void;
  accessibilityLabel: string;
  color?: string;
  size?: number;
  /** Filled circular background. */
  filled?: boolean;
  badge?: boolean;
  disabled?: boolean;
}

/** 40×40 circular icon target (44 with hit slop). */
export function IconButton({
  icon,
  onPress,
  onLongPress,
  accessibilityLabel,
  color,
  size: iconSize = size.icon.md + 2,
  filled = false,
  badge = false,
  disabled = false,
}: IconButtonProps) {
  const theme = useTheme();
  return (
    <Pressable
      onPress={onPress}
      onLongPress={onLongPress}
      disabled={disabled}
      hitSlop={4}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      style={({ pressed }) => [
        styles.button,
        filled && { backgroundColor: theme.colors.fill },
        pressed && { backgroundColor: theme.colors.fill, opacity: 0.8 },
        disabled && styles.disabled,
      ]}
    >
      <Ionicons name={icon} size={iconSize} color={color ?? theme.colors.text} />
      {badge ? <View style={[styles.badge, { backgroundColor: theme.colors.danger, borderColor: theme.colors.background }]} /> : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: { width: size.tap - 4, height: size.tap - 4, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  disabled: { opacity: 0.4 },
  badge: { position: 'absolute', top: spacing.sm, right: spacing.sm, width: 9, height: 9, borderRadius: radius.pill, borderWidth: borderWidth.strong },
});
