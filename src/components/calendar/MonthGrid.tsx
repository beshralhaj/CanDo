import { addDays, format, isSameDay, isSameMonth, startOfMonth, startOfWeek } from 'date-fns';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { CalendarEntry } from '@/features/calendar/entries';
import { alpha } from '@/theme/color';
import { entriesForDay } from '@/features/calendar/entries';
import { radius, spacing, typography } from '@/theme/tokens';
import { useTheme } from '@/theme/useTheme';

interface MonthGridProps {
  month: Date;
  selected: Date;
  entries: CalendarEntry[];
  /** Day key → completed count; switches the grid into "completed calendar" mode. */
  completedByDay?: Map<string, number>;
  weekStartsOn: 0 | 1;
  onSelect: (day: Date) => void;
  /** Multi-week mode: show `weeks` rows starting at `from` (no out-of-month dimming). */
  span?: { from: Date; weeks: number };
}

/** Task titles shown per day cell before "+N more". */
const MAX_TITLES = 3;

export function monthGridRange(month: Date, weekStartsOn: 0 | 1): { from: Date; to: Date } {
  const from = startOfWeek(startOfMonth(month), { weekStartsOn });
  return { from, to: addDays(from, 42) };
}

export function MonthGrid({ month, selected, entries, completedByDay, weekStartsOn, onSelect, span }: MonthGridProps) {
  const theme = useTheme();
  const c = theme.colors;
  const from = span ? span.from : monthGridRange(month, weekStartsOn).from;
  const rows = span ? span.weeks : 6;
  const days = Array.from({ length: rows * 7 }, (_, i) => addDays(from, i));
  const today = new Date();
  const maxCompleted = completedByDay ? Math.max(1, ...completedByDay.values()) : 1;

  return (
    <View>
      <View style={styles.week}>
        {days.slice(0, 7).map((d) => (
          <Text key={d.getTime()} style={[styles.weekday, { color: c.textFaint }]}>
            {format(d, 'EEEEE')}
          </Text>
        ))}
      </View>
      {Array.from({ length: rows }, (_, row) => row).map((row) => (
        <View key={row} style={styles.week}>
          {days.slice(row * 7, row * 7 + 7).map((d) => {
            const inMonth = span ? true : isSameMonth(d, month);
            const firstOfMonth = span !== undefined && d.getDate() === 1;
            const isSel = isSameDay(d, selected);
            const isToday = isSameDay(d, today);
            const key = format(d, 'yyyy-MM-dd');
            const dayEntries = completedByDay ? [] : entriesForDay(entries, d.getTime());
            const done = completedByDay?.get(key) ?? 0;
            return (
              <Pressable
                key={key}
                onPress={() => onSelect(d)}
                style={[styles.cell, isSel && { backgroundColor: c.primarySoft }]}
                accessibilityRole="button"
                accessibilityState={{ selected: isSel }}
                accessibilityLabel={`${format(d, 'EEEE, MMMM d')}${completedByDay ? `, ${done} completed` : `, ${dayEntries.length} items`}`}
              >
                <View style={[styles.num, isToday && { backgroundColor: c.primary }]}>
                  <Text
                    style={[styles.numText, { color: isToday ? c.primaryText : inMonth ? c.text : c.textFaint }, isSel && !isToday && { color: c.primary }]}
                  >
                    {firstOfMonth ? format(d, 'MMM d') : format(d, 'd')}
                  </Text>
                </View>
                {completedByDay ? (
                  done > 0 ? (
                    <View style={[styles.heat, { backgroundColor: c.success, opacity: 0.25 + 0.75 * (done / maxCompleted) }]}>
                      <Text style={[styles.heatText, { color: c.onColor }]}>{done}</Text>
                    </View>
                  ) : null
                ) : (
                  <View style={styles.items}>
                    {dayEntries.slice(0, MAX_TITLES).map((e) => {
                      const tint =
                        e.kind === 'event'
                          ? (e.color ?? c.accent)
                          : e.task.status === 1
                            ? c.textFaint
                            : theme.priority[e.task.priority] === theme.priority[0]
                              ? c.primary
                              : theme.priority[e.task.priority];
                      const done = e.kind === 'task' && e.task.status === 1;
                      return (
                        <View key={e.id} style={[styles.item, { backgroundColor: alpha(tint, theme.dark ? 0.3 : 0.16), borderLeftColor: tint }]}>
                          <Text style={[styles.itemText, { color: done ? c.textFaint : c.text }, done && styles.strike]} numberOfLines={1} ellipsizeMode="clip">
                            {e.title}
                          </Text>
                        </View>
                      );
                    })}
                    {dayEntries.length > MAX_TITLES ? <Text style={[styles.more, { color: c.textMuted }]}>+{dayEntries.length - MAX_TITLES} more</Text> : null}
                  </View>
                )}
              </Pressable>
            );
          })}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  week: { flexDirection: 'row' },
  weekday: { flex: 1, textAlign: 'center', ...typography.label, fontWeight: '700', paddingVertical: spacing.xs },
  cell: { flex: 1, minHeight: 92, alignItems: 'stretch', paddingTop: 4, paddingHorizontal: 1, borderRadius: radius.md, gap: 3 },
  num: { alignSelf: 'center', minWidth: 28, paddingHorizontal: 2, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  numText: { ...typography.callout, fontWeight: '600' },
  items: { gap: 2 },
  item: { borderRadius: 3, borderLeftWidth: 2, paddingHorizontal: 2, paddingVertical: 1 },
  itemText: typography.nano,
  strike: { textDecorationLine: 'line-through' },
  more: { ...typography.nano, fontWeight: '700', textAlign: 'center' },
  heat: { alignSelf: 'center', minWidth: 20, height: 16, borderRadius: 8, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 },
  heatText: { ...typography.micro, fontWeight: '800' },
});
