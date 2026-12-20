import { addDays, format, isSameDay, startOfMonth, startOfWeek } from 'date-fns';
import { memo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { alpha } from '@/theme/color';
import { radius, spacing, typography } from '@/theme/tokens';
import { useTheme } from '@/theme/useTheme';

interface YearGridProps {
  year: number;
  /** yyyy-MM-dd → number of items that day. */
  counts: Map<string, number>;
  weekStartsOn: 0 | 1;
  onSelectDay: (day: Date) => void;
  onSelectMonth: (month: Date) => void;
}

/** Twelve mini months; each day is shaded by how much is planned on it. */
export function YearGrid({ year, counts, weekStartsOn, onSelectDay, onSelectMonth }: YearGridProps) {
  const max = Math.max(1, ...counts.values());
  return (
    <View style={styles.grid}>
      {Array.from({ length: 12 }, (_, m) => (
        <MiniMonth
          key={m}
          month={new Date(year, m, 1)}
          counts={counts}
          max={max}
          weekStartsOn={weekStartsOn}
          onSelectDay={onSelectDay}
          onSelectMonth={onSelectMonth}
        />
      ))}
    </View>
  );
}

const MiniMonth = memo(function MiniMonth({
  month,
  counts,
  max,
  weekStartsOn,
  onSelectDay,
  onSelectMonth,
}: {
  month: Date;
  counts: Map<string, number>;
  max: number;
  weekStartsOn: 0 | 1;
  onSelectDay: (day: Date) => void;
  onSelectMonth: (month: Date) => void;
}) {
  const theme = useTheme();
  const c = theme.colors;
  const from = startOfWeek(startOfMonth(month), { weekStartsOn });
  const today = new Date();
  const total = [...counts.entries()].filter(([k]) => k.startsWith(format(month, 'yyyy-MM'))).reduce((n, [, v]) => n + v, 0);
  return (
    <View style={[styles.month, { backgroundColor: c.surface, borderColor: c.border }]}>
      <Pressable
        onPress={() => onSelectMonth(month)}
        accessibilityRole="button"
        accessibilityLabel={`${format(month, 'MMMM')}, ${total} items`}
        style={styles.head}
      >
        <Text style={[styles.title, { color: c.text }]}>{format(month, 'MMM')}</Text>
        {total > 0 ? <Text style={[styles.total, { color: c.textMuted }]}>{total}</Text> : null}
      </Pressable>
      {Array.from({ length: 6 }, (_, row) => (
        <View key={row} style={styles.row}>
          {Array.from({ length: 7 }, (_, col) => {
            const d = addDays(from, row * 7 + col);
            if (d.getMonth() !== month.getMonth()) return <View key={col} style={styles.cell} />;
            const n = counts.get(format(d, 'yyyy-MM-dd')) ?? 0;
            const isToday = isSameDay(d, today);
            return (
              <Pressable
                key={col}
                onPress={() => onSelectDay(d)}
                style={[
                  styles.cell,
                  n > 0 && { backgroundColor: alpha(c.primary, 0.18 + 0.62 * (n / max)) },
                  isToday && { borderColor: c.primary, borderWidth: 1.5 },
                ]}
                accessibilityLabel={`${format(d, 'MMMM d')}, ${n} items`}
              >
                <Text style={[styles.day, { color: n / max > 0.55 ? c.primaryText : c.textMuted }]}>{d.getDate()}</Text>
              </Pressable>
            );
          })}
        </View>
      ))}
    </View>
  );
});

const styles = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, justifyContent: 'space-between' },
  month: { width: '48.5%', borderRadius: radius.md, borderWidth: StyleSheet.hairlineWidth * 2, padding: spacing.sm },
  head: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 2 },
  title: { ...typography.callout, fontWeight: '800' },
  total: { ...typography.label, fontWeight: '700' },
  row: { flexDirection: 'row' },
  cell: { flex: 1, aspectRatio: 1, alignItems: 'center', justifyContent: 'center', borderRadius: 4, margin: 0.5 },
  day: typography.nano,
});
