import { Ionicons } from '@expo/vector-icons';
import { ActivityIndicator, Pressable, StyleSheet, Text, type StyleProp, type ViewStyle } from 'react-native';

import { radius, spacing, TAP, typography } from '@/theme/tokens';
import { useTheme } from '@/theme/useTheme';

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

export function Button({ label, onPress, variant = 'primary', icon, loading = false, disabled = false, small = false, style, accessibilityLabel }: ButtonProps) {
  const theme = useTheme();
  const c = theme.colors;
  const palette: Record<Variant, { bg: string; fg: string; border: string }> = {
    primary: { bg: c.primary, fg: c.primaryText, border: c.primary },
    soft: { bg: c.primarySoft, fg: c.primary, border: c.primarySoft },
    ghost: { bg: 'transparent', fg: c.primary, border: 'transparent' },
    danger: { bg: c.danger, fg: '#FFFFFF', border: c.danger },
    outline: { bg: 'transparent', fg: c.text, border: c.borderStrong },
  };
  const p = palette[variant];
  const inactive = disabled || loading;
  return (
    <Pressable
      onPress={onPress}
      disabled={inactive}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled: inactive, busy: loading }}
      style={({ pressed }) => [
        styles.button,
        small && styles.small,
        { backgroundColor: p.bg, borderColor: p.border, opacity: inactive ? 0.5 : pressed ? 0.85 : 1 },
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={p.fg} size="small" />
      ) : icon ? (
        <Ionicons name={icon} size={small ? 16 : 18} color={p.fg} />
      ) : null}
      <Text style={[small ? typography.callout : typography.bodyStrong, { color: p.fg }]} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    minHeight: TAP + 4,
    paddingHorizontal: spacing.xl,
    borderRadius: radius.md,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
  },
  small: { minHeight: 36, paddingHorizontal: spacing.md, borderRadius: radius.sm + 2 },
});
