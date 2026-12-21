import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, useColorScheme, View } from 'react-native';

import { ProgressRing } from '@/components/ui/ProgressRing';
import { SectionHeader } from '@/components/ui/SectionHeader';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { useThemeStore } from '@/stores/themeStore';
import { getTheme, THEME_PRESETS } from '@/theme/presets';
import { readableOn } from '@/theme/color';
import { borderWidth, radius, size, spacing, type Theme, typography } from '@/theme/tokens';
import { resolveMode, useTheme } from '@/theme/useTheme';

const MODES = [
  { value: 'system', label: 'System' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
  { value: 'amoled', label: 'AMOLED' },
] as const;

export default function AppearanceScreen() {
  const theme = useTheme();
  const c = theme.colors;
  const scheme = useColorScheme();
  const { presetId, colorMode, setPreset, setColorMode } = useThemeStore();
  const mode = resolveMode(colorMode, scheme);
  const [preview, setPreview] = useState<string | null>(null);
  const shown = getTheme(preview ?? presetId, mode);

  return (
    <ScrollView contentContainerStyle={styles.content}>
      <Preview theme={shown} />
      <SegmentedControl segments={MODES} value={colorMode} onChange={setColorMode} />
      <Text style={[typography.caption, { color: c.textFaint }]}>AMOLED uses true black to save battery on OLED screens.</Text>

      <SectionHeader title={`Themes · ${THEME_PRESETS.length}`} />
      <View style={styles.grid}>
        {THEME_PRESETS.map((p) => {
          const t = getTheme(p.id, mode);
          const active = p.id === presetId;
          return (
            <Pressable
              key={p.id}
              onPress={() => {
                void Haptics.selectionAsync();
                setPreview(null);
                setPreset(p.id);
              }}
              onPressIn={() => setPreview(p.id)}
              onPressOut={() => setPreview(null)}
              style={[styles.swatch, { backgroundColor: t.colors.background, borderColor: active ? t.colors.primary : c.border }, active && styles.active]}
              accessibilityRole="radio"
              accessibilityState={{ selected: active }}
              accessibilityLabel={`${p.name} theme`}
            >
              <View style={styles.swatchTop}>
                <View style={[styles.blob, { backgroundColor: t.colors.primary }]} />
                <View style={[styles.blobSmall, { backgroundColor: t.colors.accent }]} />
                {active ? <Ionicons name="checkmark-circle" size={16} color={t.colors.primary} style={styles.check} /> : null}
              </View>
              <View style={[styles.line, { backgroundColor: t.colors.surface }]} />
              <Text style={[styles.name, { color: t.colors.text }]} numberOfLines={1}>
                {p.name}
              </Text>
            </Pressable>
          );
        })}
      </View>
      <Text style={[typography.caption, { color: c.textFaint }]}>Press and hold a theme to preview it above; tap to apply.</Text>
    </ScrollView>
  );
}

function Preview({ theme }: { theme: Theme }) {
  const c = theme.colors;
  return (
    <View style={[styles.preview, { backgroundColor: c.background, borderColor: c.border }]} accessibilityLabel={`Preview of ${theme.name}`}>
      <View style={styles.previewHead}>
        <Text style={[typography.headline, { color: c.text }]}>Today</Text>
        <View style={[styles.pill, { backgroundColor: c.primarySoft }]}>
          <Text style={[typography.caption, { color: c.primary, fontWeight: '700' }]}>{theme.name}</Text>
        </View>
      </View>
      <View style={[styles.previewCard, { backgroundColor: c.surface, borderColor: c.border }]}>
        <ProgressRing progress={0.62} size={54} stroke={6} color={c.primary}>
          <Text style={[typography.caption, { color: c.text, fontWeight: '800' }]}>5/8</Text>
        </ProgressRing>
        <View style={styles.flex}>
          {[
            { t: 'Finish the report', p: theme.priority[3], done: false },
            { t: 'Gym 6pm', p: theme.priority[2], done: false },
            { t: 'Reply to Sam', p: theme.priority[1], done: true },
          ].map((row) => (
            <View key={row.t} style={styles.previewRow}>
              <Ionicons name={row.done ? 'checkmark-circle' : 'ellipse-outline'} size={16} color={row.done ? c.success : row.p} />
              <Text style={[typography.callout, { color: row.done ? c.textFaint : c.text }, row.done && styles.strike]}>{row.t}</Text>
            </View>
          ))}
        </View>
      </View>
      <View style={styles.previewFoot}>
        <View style={[styles.btn, { backgroundColor: c.primary }]}>
          <Text style={[typography.caption, { color: c.primaryText, fontWeight: '700' }]}>Primary</Text>
        </View>
        <View style={[styles.btn, { backgroundColor: c.primarySoft }]}>
          <Text style={[typography.caption, { color: c.primary, fontWeight: '700' }]}>Soft</Text>
        </View>
        <View style={[styles.btn, { backgroundColor: c.accent }]}>
          <Text style={[typography.caption, { color: readableOn(c.accent), fontWeight: '700' }]}>Accent</Text>
        </View>
        <View style={styles.flex} />
        <View style={[styles.fab, { backgroundColor: c.primary }]}>
          <Ionicons name="add" size={20} color={c.primaryText} />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  strike: { textDecorationLine: 'line-through' },
  content: { padding: spacing.lg, gap: spacing.md, paddingBottom: spacing.xxxl },
  preview: { borderRadius: radius.xl, borderWidth: borderWidth.card, padding: spacing.lg, gap: spacing.md },
  previewHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  pill: { borderRadius: radius.pill, paddingHorizontal: spacing.md, paddingVertical: spacing.xs },
  previewCard: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, borderRadius: radius.lg, borderWidth: borderWidth.card, padding: spacing.md },
  previewRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 22 },
  previewFoot: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  btn: { borderRadius: radius.pill, paddingHorizontal: spacing.md, paddingVertical: spacing.xs + spacing.xxs },
  fab: { width: size.controlSmall, height: size.controlSmall, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  swatch: {
    width: '23%',
    flexGrow: 1,
    maxWidth: '25%',
    borderRadius: radius.md,
    borderWidth: borderWidth.strong,
    padding: spacing.sm,
    gap: spacing.xs + spacing.xxs,
  },
  active: { borderWidth: borderWidth.strong + 0.5 },
  swatchTop: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  blob: { width: 22, height: 22, borderRadius: radius.pill },
  blobSmall: { width: spacing.md, height: spacing.md, borderRadius: radius.pill },
  check: { marginLeft: 'auto' },
  line: { height: spacing.sm, borderRadius: radius.pill },
  name: { ...typography.label, fontWeight: '700' },
});
