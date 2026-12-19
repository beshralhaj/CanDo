import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { radius, spacing, typography } from '@/theme/tokens';
import { useTheme } from '@/theme/useTheme';

interface Segment<T extends string> {
  value: T;
  label: string;
}

interface SegmentedControlProps<T extends string> {
  segments: readonly Segment<T>[];
  value: T;
  onChange: (value: T) => void;
  /** Scroll horizontally instead of stretching (many segments). */
  scrollable?: boolean;
}

export function SegmentedControl<T extends string>({ segments, value, onChange, scrollable = false }: SegmentedControlProps<T>) {
  const theme = useTheme();
  const c = theme.colors;
  const items = segments.map((s) => {
    const active = s.value === value;
    return (
      <Pressable
        key={s.value}
        onPress={() => onChange(s.value)}
        accessibilityRole="tab"
        accessibilityState={{ selected: active }}
        style={[styles.segment, !scrollable && styles.stretch, active && [styles.active, { backgroundColor: c.surface, shadowColor: c.shadow }]]}
      >
        <Text
          style={[typography.callout, { color: active ? c.text : c.textMuted, fontWeight: active ? '700' : '500' }]}
          numberOfLines={1}
          adjustsFontSizeToFit={!scrollable}
          minimumFontScale={0.75}
        >
          {s.label}
        </Text>
      </Pressable>
    );
  });
  if (scrollable) {
    return (
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={[styles.track, { backgroundColor: c.fill }]}>
        {items}
      </ScrollView>
    );
  }
  return (
    <View style={[styles.track, { backgroundColor: c.fill }]} accessibilityRole="tablist">
      {items}
    </View>
  );
}

const styles = StyleSheet.create({
  track: { flexDirection: 'row', padding: 3, borderRadius: radius.md, gap: 2 },
  segment: { paddingVertical: 8, paddingHorizontal: spacing.md, borderRadius: radius.sm + 1, alignItems: 'center', justifyContent: 'center', minHeight: 36 },
  stretch: { flex: 1, paddingHorizontal: 2 },
  active: { shadowOpacity: 0.12, shadowRadius: 4, shadowOffset: { width: 0, height: 1 }, elevation: 1 },
});
