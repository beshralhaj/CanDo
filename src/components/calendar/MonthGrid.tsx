import { addDays, format, isSameDay, isSameMonth, startOfMonth, startOfWeek } from 'date-fns';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { CalendarEntry } from '@/features/calendar/entries';
import { entriesForDay } from '@/features/calendar/entries';
import { radius, spacing } from '@/theme/tokens';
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
                      <Text style={styles.heatText}>{done}</Text>
                    </View>
                  ) : null
                ) : (
                  <View style={styles.dots}>
                    {dayEntries.slice(0, 3).map((e) => (
                      <View
                        key={e.id}
                        style={[
                          styles.dot,
                          {
                            backgroundColor:
                              e.kind === 'event'
                                ? (e.color ?? c.accent)
                                : e.task.status === 1
                                  ? c.textFaint
                                  : theme.priority[e.task.priority] === theme.priority[0]
                                    ? c.primary
                                    : theme.priority[e.task.priority],
                          },
                        ]}
                      />
                    ))}
                    {dayEntries.length > 3 ? <Text style={[styles.more, { color: c.textFaint }]}>+</Text> : null}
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
  weekday: { flex: 1, textAlign: 'center', fontSize: 11, fontWeight: '700', paddingVertical: spacing.xs },
  cell: { flex: 1, height: 52, alignItems: 'center', paddingTop: 4, borderRadius: radius.md, gap: 3 },
  num: { minWidth: 28, paddingHorizontal: 2, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  numText: { fontSize: 14, fontWeight: '600' },
  dots: { flexDirection: 'row', gap: 3, alignItems: 'center', height: 8 },
  dot: { width: 5, height: 5, borderRadius: 3 },
  more: { fontSize: 9, fontWeight: '800', lineHeight: 9 },
  heat: { minWidth: 20, height: 16, borderRadius: 8, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 },
  heatText: { color: '#FFFFFF', fontSize: 10, fontWeight: '800' },
});
