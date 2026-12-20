import { Pressable, StyleSheet, Text, type StyleProp, type ViewStyle } from 'react-native';

import { fontSize, radius, spacing } from '@/theme/tokens';
import { alpha } from '@/theme/color';
import { useTheme } from '@/theme/useTheme';

interface ChipProps {
  label: string;
  color?: string;
  selected?: boolean;
  onPress?: () => void;
  onLongPress?: () => void;
  small?: boolean;
  style?: StyleProp<ViewStyle>;
}

export function Chip({ label, color, selected = false, onPress, onLongPress, small = false, style }: ChipProps) {
  const theme = useTheme();
  const tint = color ?? theme.colors.primary;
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
      <Text numberOfLines={1} style={[styles.label, small && styles.smallLabel, { color: selected ? theme.colors.onColor : tint }]}>
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  chip: {
    paddingHorizontal: spacing.md,
    paddingVertical: 6,
    borderRadius: radius.pill,
    borderWidth: 1,
    marginRight: spacing.sm,
    marginBottom: spacing.sm,
    maxWidth: 220,
  },
  small: { paddingHorizontal: 7, paddingVertical: 1, marginBottom: 0, marginRight: 4 },
  label: { fontSize: fontSize.sm, fontWeight: '600' },
  smallLabel: { fontSize: fontSize.xs },
});
