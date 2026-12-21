import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet, Text, type StyleProp, type ViewStyle } from 'react-native';

import type { IconName } from '@/components/ui/ListItem';

import { borderWidth, fontSize, radius, size, spacing } from '@/theme/tokens';
import { alpha, readableOn } from '@/theme/color';
import { useTheme } from '@/theme/useTheme';

interface ChipProps {
  label: string;
  color?: string;
  selected?: boolean;
  onPress?: () => void;
  onLongPress?: () => void;
  small?: boolean;
  /** Leading line icon, drawn in the label colour. */
  icon?: IconName;
  style?: StyleProp<ViewStyle>;
}

export function Chip({ label, color, selected = false, onPress, onLongPress, small = false, icon, style }: ChipProps) {
  const theme = useTheme();
  const tint = color ?? theme.colors.primary;
  const fg = selected ? readableOn(tint) : tint;
  return (
    <Pressable
      onPress={onPress}
      onLongPress={onLongPress}
      disabled={!onPress && !onLongPress}
      accessibilityRole={onPress ? 'button' : 'text'}
      accessibilityState={{ selected }}
      style={[
        styles.chip,
        small && styles.small,
        {
          backgroundColor: selected ? tint : alpha(tint, 0.12),
          borderColor: selected ? tint : 'transparent',
        },
        style,
      ]}
    >
      {icon ? <Ionicons name={icon} size={small ? size.icon.xs - 2 : size.icon.xs} color={fg} /> : null}
      <Text numberOfLines={1} style={[styles.label, small && styles.smallLabel, { color: fg }]}>
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs + spacing.xxs,
    borderRadius: radius.pill,
    borderWidth: borderWidth.card,
    marginRight: spacing.sm,
    marginBottom: spacing.sm,
    maxWidth: 220,
  },
  small: { paddingHorizontal: spacing.sm - 1, paddingVertical: 1, marginBottom: 0, marginRight: spacing.xs, gap: spacing.xxs + 1 },
  label: { fontSize: fontSize.sm, fontWeight: '600' },
  smallLabel: { fontSize: fontSize.xs },
});
