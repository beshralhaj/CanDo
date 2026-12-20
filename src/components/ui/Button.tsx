import { Ionicons } from '@expo/vector-icons';
import { ActivityIndicator, Pressable, StyleSheet, Text, type StyleProp, type ViewStyle } from 'react-native';

import { borderWidth, radius, size, spacing, typography } from '@/theme/tokens';
import { useTheme } from '@/theme/useTheme';

import { haptic } from './haptics';
import type { IconName } from './ListItem';

type Variant = 'primary' | 'soft' | 'ghost' | 'danger' | 'outline';

interface ButtonProps {
  label: string;
  onPress: () => void;
  variant?: Variant;
  icon?: IconName;
  loading?: boolean;
  disabled?: boolean;
  small?: boolean;
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
}

export function Button({
  label,
  onPress,
  variant = 'primary',
  icon,
  loading = false,
  disabled = false,
  small = false,
  style,
  accessibilityLabel,
}: ButtonProps) {
  const theme = useTheme();
  const c = theme.colors;
  const palette: Record<Variant, { bg: string; fg: string; border: string }> = {
    primary: { bg: c.primary, fg: c.primaryText, border: c.primary },
    soft: { bg: c.primarySoft, fg: c.primary, border: c.primarySoft },
    ghost: { bg: 'transparent', fg: c.primary, border: 'transparent' },
    danger: { bg: c.danger, fg: c.onColor, border: c.danger },
    outline: { bg: 'transparent', fg: c.text, border: c.borderStrong },
  };
  const p = palette[variant];
  const inactive = disabled || loading;
  return (
    <Pressable
      onPress={() => {
        if (variant === 'primary' || variant === 'danger') haptic.tap();
        onPress();
      }}
      disabled={inactive}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled: inactive, busy: loading }}
      style={({ pressed }) => [
        styles.button,
        small && styles.small,
        { backgroundColor: p.bg, borderColor: p.border, opacity: inactive ? 0.5 : pressed ? 0.85 : 1 },
        pressed && !inactive && styles.pressed,
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={p.fg} size="small" />
      ) : icon ? (
        <Ionicons name={icon} size={small ? size.icon.sm : size.icon.md - 2} color={p.fg} />
      ) : null}
      <Text style={[small ? typography.callout : typography.bodyStrong, { color: p.fg }]} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    minHeight: size.control,
    paddingHorizontal: spacing.xl,
    borderRadius: radius.md,
    borderWidth: borderWidth.card,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
  },
  small: { minHeight: size.controlSmall, paddingHorizontal: spacing.md, borderRadius: radius.sm },
  pressed: { transform: [{ scale: 0.98 }] },
});
