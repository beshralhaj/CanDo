import { addDays, format, isSameDay, startOfDay } from 'date-fns';
import { router } from 'expo-router';
import { useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View, type LayoutChangeEvent, type ScrollViewInstance } from 'react-native';

import { entriesForDay, layoutDay, type CalendarEntry } from '@/features/calendar/entries';
import { alpha } from '@/theme/color';
import { fontSize, radius, spacing, typography } from '@/theme/tokens';
import { useTheme } from '@/theme/useTheme';

const HOUR_H = 52;
/** The grid opens at about 7am rather than midnight. */
const START_Y = Math.max(0, 7 * HOUR_H - 20);
const GUTTER = 44;

interface TimeGridProps {
  days: Date[];
  entries: CalendarEntry[];
  onSlotPress: (at: number) => void;
}

/** Day / week view: an hour grid with overlap-aware blocks, an all-day row and a "now" line. */
export function TimeGrid({ days, entries, onSlotPress }: TimeGridProps) {
  const theme = useTheme();
  const scrollRef = useRef<ScrollViewInstance>(null);
  const scrolled = useRef(false);
  const c = theme.colors;
  const [width, setWidth] = useState(0);
  const colW = width > 0 ? (width - GUTTER) / days.length : 0;
  // Narrow columns (a 7-day week on a phone) get smaller text that wraps, so titles stay readable.
  const narrow = colW > 0 && colW < 80;
  const lineH = narrow ? 12 : 15;
  const now = new Date();
  const nowMin = now.getHours() * 60 + now.getMinutes();

  const openEntry = (e: CalendarEntry) => {
    if (e.kind === 'task') router.push({ pathname: '/task/[id]', params: { id: e.id } });
  };

  const allDay = days.map((d) => entriesForDay(entries, d.getTime()).filter((e) => e.allDay));
  const hasAllDay = allDay.some((list) => list.length > 0);

  return (
    <View style={styles.flex} onLayout={(e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width)}>
      {days.length > 1 ? (
        <View style={[styles.headRow, { borderBottomColor: c.border }]}>
          <View style={{ width: GUTTER }} />
          {days.map((d) => {
            const today = isSameDay(d, now);
            return (
              <View key={d.getTime()} style={[styles.head, { width: colW }]}>
                <Text style={[styles.headDay, { color: c.textFaint }]}>{format(d, 'EEE')}</Text>
                <View style={[styles.headNum, today && { backgroundColor: c.primary }]}>
                  <Text style={[styles.headNumText, { color: today ? c.primaryText : c.text }]}>{format(d, 'd')}</Text>
                </View>
              </View>
            );
          })}
        </View>
      ) : null}
      {hasAllDay ? (
        <View style={[styles.allDayRow, { borderBottomColor: c.border }]}>
          <Text style={[styles.gutterText, { width: GUTTER, color: c.textFaint }]}>all-day</Text>
          {allDay.map((list, i) => (
            <View key={i} style={[styles.allDayCol, { width: colW }]}>
              {list.slice(0, 3).map((e) => (
                <Pressable
                  key={e.id}
                  onPress={() => openEntry(e)}
                  style={[styles.allDayChip, { backgroundColor: alpha(e.color ?? c.primary, 0.18) }]}
                  accessibilityRole="button"
                >
                  <Text style={[styles.chipText, narrow && styles.chipTextNarrow, { color: c.text }]} numberOfLines={2}>
                    {e.title}
                  </Text>
                </Pressable>
              ))}
              {list.length > 3 ? <Text style={[styles.gutterText, { color: c.textFaint }]}>+{list.length - 3}</Text> : null}
            </View>
          ))}
        </View>
      ) : null}
      <ScrollView
        ref={scrollRef}
        // contentOffset is iOS-only, so every platform also scrolls once the grid is laid out.
        contentOffset={{ x: 0, y: START_Y }}
        onLayout={() => {
          if (scrolled.current) return;
          scrolled.current = true;
          scrollRef.current?.scrollTo({ y: START_Y, animated: false });
        }}
        contentContainerStyle={{ height: 24 * HOUR_H + spacing.xl }}
      >
        {Array.from({ length: 24 }, (_, h) => (
          <View key={h} style={[styles.hourRow, { top: h * HOUR_H, borderTopColor: c.border }]}>
            <Text style={[styles.gutterText, styles.hourLabel, { width: GUTTER, color: c.textFaint }]}>
              {h === 0 ? '' : format(new Date(2000, 0, 1, h), 'HH:mm')}
            </Text>
          </View>
        ))}
        {days.map((d, i) => {
          const dayStart = startOfDay(d).getTime();
          const placed = layoutDay(entriesForDay(entries, dayStart), dayStart);
          const left = GUTTER + i * colW;
          return (
            <View key={d.getTime()} style={[styles.dayCol, { left, width: colW, borderLeftColor: c.border }]}>
              {Array.from({ length: 24 }, (_, h) => (
                <Pressable
                  key={h}
                  onPress={() => onSlotPress(addDays(new Date(dayStart), 0).getTime() + h * 3600000)}
                  style={[styles.slot, { top: h * HOUR_H }]}
                  accessibilityLabel={`Add task ${format(d, 'EEEE')} at ${h}:00`}
                />
              ))}
              {placed.map((p) => {
                const tint = p.entry.color ?? (p.entry.kind === 'task' ? c.primary : c.accent);
                const done = p.entry.kind === 'task' && p.entry.task.status === 1;
                return (
                  <Pressable
                    key={p.entry.id}
                    onPress={() => openEntry(p.entry)}
                    style={[
                      styles.block,
                      {
                        top: (p.top / 60) * HOUR_H + 1,
                        height: (p.height / 60) * HOUR_H - 2,
                        left: (p.lane / p.lanes) * colW + 1,
                        width: colW / p.lanes - 2,
                        backgroundColor: alpha(tint, theme.dark ? 0.32 : 0.16),
                        borderLeftColor: tint,
                        opacity: done ? 0.55 : 1,
                      },
                    ]}
                    accessibilityRole="button"
                    accessibilityLabel={`${p.entry.title}, ${format(p.entry.start, 'HH:mm')}`}
                  >
                    <Text
                      style={[styles.blockText, narrow && styles.blockTextNarrow, { color: c.text, lineHeight: lineH }, done && styles.strike]}
                      numberOfLines={Math.max(1, Math.floor(((p.height / 60) * HOUR_H - 6) / lineH))}
                      textBreakStrategy="simple"
                    >
                      {p.entry.title}
                    </Text>
                    {p.height >= 40 && colW > 70 ? <Text style={[styles.blockTime, { color: c.textMuted }]}>{format(p.entry.start, 'HH:mm')}</Text> : null}
                  </Pressable>
                );
              })}
              {isSameDay(d, now) ? <View style={[styles.nowLine, { top: (nowMin / 60) * HOUR_H, backgroundColor: c.danger }]} /> : null}
            </View>
          );
        })}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  headRow: { flexDirection: 'row', borderBottomWidth: StyleSheet.hairlineWidth, paddingBottom: spacing.xs },
  head: { alignItems: 'center', gap: 2 },
  headDay: typography.label,
  headNum: { width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  headNumText: { ...typography.subhead, fontWeight: '700' },
  allDayRow: { flexDirection: 'row', borderBottomWidth: StyleSheet.hairlineWidth, paddingVertical: 4 },
  allDayCol: { gap: 2, paddingHorizontal: 1 },
  allDayChip: { borderRadius: 4, paddingHorizontal: 4, paddingVertical: 2 },
  chipText: typography.label,
  chipTextNarrow: { fontSize: fontSize.nano },
  hourRow: { position: 'absolute', left: 0, right: 0, height: HOUR_H, borderTopWidth: StyleSheet.hairlineWidth },
  hourLabel: { marginTop: -7, paddingRight: 6, textAlign: 'right' },
  gutterText: typography.micro,
  dayCol: { position: 'absolute', top: 0, height: 24 * HOUR_H, borderLeftWidth: StyleSheet.hairlineWidth },
  slot: { position: 'absolute', left: 0, right: 0, height: HOUR_H },
  block: { position: 'absolute', borderRadius: radius.sm - 2, borderLeftWidth: 3, paddingHorizontal: 3, paddingVertical: 2, overflow: 'hidden' },
  blockText: { ...typography.caption, fontWeight: '600' },
  blockTextNarrow: { fontSize: fontSize.micro },
  blockTime: { ...typography.micro, fontWeight: '500' },
  strike: { textDecorationLine: 'line-through' },
  nowLine: { position: 'absolute', left: -3, right: 0, height: 2 },
});
