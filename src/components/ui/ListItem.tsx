import { Ionicons } from '@expo/vector-icons';
import type { ComponentProps, ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { alpha } from '@/theme/color';
import { borderWidth, radius, size, spacing, TAP, typography } from '@/theme/tokens';
import { useTheme } from '@/theme/useTheme';

export type IconName = ComponentProps<typeof Ionicons>['name'];

interface ListItemProps {
  title: string;
  subtitle?: string;
  icon?: IconName;
  /** Icon tile colour; defaults to the theme primary. */
  tint?: string;
  /** Plain coloured dot instead of an icon tile (lists, calendars). */
  dot?: string;
  value?: string;
  right?: ReactNode;
  chevron?: boolean;
  destructive?: boolean;
  /** Indents the row (lists inside a folder). */
  inset?: boolean;
  /** Hides the separator under the row (last row in a card). */
  last?: boolean;
  onPress?: () => void;
  onLongPress?: () => void;
  accessibilityHint?: string;
}

/** Standard row used in settings, the Tasks tab, pickers and search results. */
export function ListItem({
  title,
  subtitle,
  icon,
  tint,
  dot,
  value,
  right,
  chevron = false,
  destructive = false,
  inset = false,
  last = false,
  onPress,
  onLongPress,
  accessibilityHint,
}: ListItemProps) {
  const theme = useTheme();
  const c = theme.colors;
  const color = destructive ? c.danger : (tint ?? c.primary);
  return (
    <Pressable
      onPress={onPress}
      onLongPress={onLongPress}
      disabled={!onPress && !onLongPress}
      accessibilityRole={onPress ? 'button' : undefined}
      accessibilityHint={accessibilityHint}
      style={({ pressed }) => [styles.row, inset && styles.inset, pressed && { backgroundColor: c.fill }]}
    >
      {icon ? (
        <View style={[styles.tile, { backgroundColor: alpha(color, theme.dark ? 0.2 : 0.12) }]}>
          <Ionicons name={icon} size={18} color={color} />
        </View>
      ) : dot ? (
        <View style={styles.dotWrap}>
          <View style={[styles.dot, { backgroundColor: dot }]} />
        </View>
      ) : null}
      <View style={[styles.body, !last && { borderBottomColor: c.border, borderBottomWidth: borderWidth.hairline }]}>
        <View style={styles.texts}>
          <Text style={[typography.body, { color: destructive ? c.danger : c.text }]} numberOfLines={1}>
            {title}
          </Text>
          {subtitle ? (
            <Text style={[typography.caption, { color: c.textMuted }]} numberOfLines={2}>
              {subtitle}
            </Text>
          ) : null}
        </View>
        {value ? (
          <Text style={[typography.callout, { color: c.textFaint }]} numberOfLines={1}>
            {value}
          </Text>
        ) : null}
        {right}
        {chevron ? <Ionicons name="chevron-forward" size={18} color={c.textFaint} /> : null}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', paddingLeft: spacing.lg, minHeight: TAP + 8 },
  inset: { paddingLeft: spacing.lg + 28 },
  tile: { width: size.tile, height: size.tile, borderRadius: radius.sm, alignItems: 'center', justifyContent: 'center', marginRight: spacing.md },
  dotWrap: { width: size.tile, alignItems: 'center', marginRight: spacing.md },
  dot: { width: spacing.md, height: spacing.md, borderRadius: radius.pill },
  body: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingRight: spacing.lg,
    paddingVertical: spacing.md,
    minHeight: TAP + 8,
  },
  texts: { flex: 1, gap: spacing.xxs },
});
