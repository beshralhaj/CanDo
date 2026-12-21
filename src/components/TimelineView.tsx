import { addDays, differenceInCalendarDays, format, isSameDay, startOfDay, startOfWeek } from 'date-fns';
import { router } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import type { TaskListItem } from '@/features/tasks/types';
import { alpha, readableOn } from '@/theme/color';
import { radius, spacing, typography } from '@/theme/tokens';
import { useTheme } from '@/theme/useTheme';

import { useNow } from '@/hooks/useNow';

import { IconButton } from './ui/IconButton';

const DAY_W = 38;
const ROW_H = 40;
const LABEL_W = 128;
const DAYS = 42;

/** Start/end of a task bar: start date (if any) → due date; timed tasks use their duration. */
export function taskSpan(t: TaskListItem): { start: number; end: number } | null {
  if (t.dueAt === null && t.startAt === null) return null;
  const due = t.dueAt ?? t.startAt ?? 0;
  const start = t.startAt ?? due;
  const end = t.isAllDay ? addDays(startOfDay(due), 1).getTime() : due + Math.max(30, t.durationMin ?? 60) * 60000;
  return { start: Math.min(start, due), end: Math.max(end, start + 1) };
}

interface TimelineViewProps {
  tasks: TaskListItem[];
  /** Shown under the chart: tasks without dates. */
  showUnscheduled?: boolean;
  header?: ReactNode;
}

/** Gantt-style timeline: six weeks of days, one bar per dated task, a "today" line. */
export function TimelineView({ tasks, showUnscheduled = true, header }: TimelineViewProps) {
  const theme = useTheme();
  const c = theme.colors;
  const [anchor, setAnchor] = useState(() => addDays(startOfWeek(new Date(), { weekStartsOn: 1 }), -7));
  const rangeStart = anchor.getTime();
  const rangeEnd = addDays(anchor, DAYS).getTime();
  const days = Array.from({ length: DAYS }, (_, i) => addDays(anchor, i));
  const now = useNow();
  const today = new Date(now);
  const todayIndex = differenceInCalendarDays(today, anchor);

  const dated = tasks
    .map((t) => ({ t, span: taskSpan(t) }))
    .filter((x): x is { t: TaskListItem; span: { start: number; end: number } } => x.span !== null && x.span.end > rangeStart && x.span.start < rangeEnd)
    .sort((a, b) => a.span.start - b.span.start);
  const undated = tasks.filter((t) => t.dueAt === null && t.startAt === null && t.status === 0);

  const toX = (ms: number) => ((Math.max(rangeStart, Math.min(rangeEnd, ms)) - rangeStart) / 86400000) * DAY_W;

  return (
    <ScrollView contentContainerStyle={styles.content}>
      {header}
      <View style={styles.toolbar}>
        <IconButton icon="chevron-back" accessibilityLabel="Earlier" onPress={() => setAnchor((a) => addDays(a, -14))} />
        <Text style={[typography.headline, styles.flex, styles.center, { color: c.text }]}>
          {format(anchor, 'MMM d')} – {format(addDays(anchor, DAYS - 1), 'MMM d, yyyy')}
        </Text>
        <IconButton
          icon="today-outline"
          accessibilityLabel="Jump to today"
          onPress={() => setAnchor(addDays(startOfWeek(new Date(), { weekStartsOn: 1 }), -7))}
        />
        <IconButton icon="chevron-forward" accessibilityLabel="Later" onPress={() => setAnchor((a) => addDays(a, 14))} />
      </View>

      <View style={[styles.chart, { borderColor: c.border, backgroundColor: c.surface }]}>
        <View style={[styles.labels, { borderRightColor: c.border }]}>
          <View style={[styles.headerCell, { borderBottomColor: c.border }]} />
          {dated.map(({ t }) => (
            <Pressable
              key={t.id}
              onPress={() => router.push({ pathname: '/task/[id]', params: { id: t.id } })}
              style={styles.labelCell}
              accessibilityRole="button"
            >
              <Text style={[typography.caption, { color: t.status === 1 ? c.textFaint : c.text }]} numberOfLines={2}>
                {t.title}
              </Text>
            </Pressable>
          ))}
        </View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentOffset={{ x: Math.max(0, (todayIndex - 2) * DAY_W), y: 0 }}>
          <View style={{ width: DAYS * DAY_W }}>
            <View style={[styles.dayHeader, { borderBottomColor: c.border }]}>
              {days.map((d) => {
                const isToday = isSameDay(d, today);
                return (
                  <View
                    key={d.getTime()}
                    style={[styles.dayCell, d.getDay() === 1 && { borderLeftColor: c.border, borderLeftWidth: StyleSheet.hairlineWidth }]}
                  >
                    <Text style={[styles.dayLetter, { color: c.textFaint }]}>{format(d, 'EEEEE')}</Text>
                    <View style={[styles.dayNum, isToday && { backgroundColor: c.primary }]}>
                      <Text style={[styles.dayNumText, { color: isToday ? c.primaryText : c.textMuted }]}>{format(d, 'd')}</Text>
                    </View>
                  </View>
                );
              })}
            </View>
            <View>
              {days.map((d, i) =>
                d.getDay() === 0 || d.getDay() === 6 ? (
                  <View key={`we-${i}`} style={[styles.weekend, { left: i * DAY_W, height: dated.length * ROW_H, backgroundColor: c.fill }]} />
                ) : null,
              )}
              {todayIndex >= 0 && todayIndex < DAYS ? (
                <View style={[styles.todayLine, { left: toX(now), height: dated.length * ROW_H, backgroundColor: c.danger }]} />
              ) : null}
              {dated.map(({ t, span }) => {
                const left = toX(span.start);
                const w = Math.max(10, toX(span.end) - left);
                const tint = t.listColor ?? c.primary;
                return (
                  <View key={t.id} style={styles.barRow}>
                    <Pressable
                      onPress={() => router.push({ pathname: '/task/[id]', params: { id: t.id } })}
                      style={[styles.bar, { left, width: w, backgroundColor: t.status === 1 ? alpha(tint, 0.3) : tint }]}
                      accessibilityRole="button"
                      accessibilityLabel={`${t.title}, ${format(span.start, 'MMM d')} to ${format(span.end - 1, 'MMM d')}`}
                    >
                      {w > 60 ? (
                        <Text style={[styles.barText, { color: t.status === 1 ? c.text : readableOn(tint) }]} numberOfLines={1}>
                          {t.title}
                        </Text>
                      ) : null}
                    </Pressable>
                  </View>
                );
              })}
            </View>
          </View>
        </ScrollView>
      </View>
      {dated.length === 0 ? (
        <Text style={[typography.callout, styles.empty, { color: c.textMuted }]}>
          No dated tasks in this range. Give tasks a start or due date to see them here.
        </Text>
      ) : null}

      {showUnscheduled && undated.length > 0 ? (
        <View style={styles.undated}>
          <Text style={[typography.overline, { color: c.textMuted }]}>Unscheduled · {undated.length}</Text>
          {undated.slice(0, 30).map((t) => (
            <Pressable
              key={t.id}
              onPress={() => router.push({ pathname: '/task/[id]', params: { id: t.id } })}
              style={[styles.undatedRow, { borderColor: c.border }]}
              accessibilityRole="button"
            >
              <Text style={[typography.body, { color: c.text }]} numberOfLines={1}>
                {t.title}
              </Text>
            </Pressable>
          ))}
        </View>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  center: { textAlign: 'center' },
  content: { padding: spacing.lg, paddingBottom: 140, gap: spacing.md },
  toolbar: { flexDirection: 'row', alignItems: 'center' },
  chart: { flexDirection: 'row', borderWidth: StyleSheet.hairlineWidth * 2, borderRadius: radius.lg, overflow: 'hidden' },
  labels: { width: LABEL_W, borderRightWidth: StyleSheet.hairlineWidth },
  headerCell: { height: 48, borderBottomWidth: StyleSheet.hairlineWidth },
  labelCell: { height: ROW_H, justifyContent: 'center', paddingHorizontal: spacing.sm },
  dayHeader: { flexDirection: 'row', height: 48, borderBottomWidth: StyleSheet.hairlineWidth },
  dayCell: { width: DAY_W, alignItems: 'center', justifyContent: 'center', gap: 2 },
  dayLetter: typography.micro,
  dayNum: { width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  dayNumText: { ...typography.caption, fontWeight: '700' },
  weekend: { position: 'absolute', top: 0, width: DAY_W },
  todayLine: { position: 'absolute', top: 0, width: 2 },
  barRow: { height: ROW_H, justifyContent: 'center' },
  bar: { position: 'absolute', height: 24, borderRadius: 7, justifyContent: 'center', paddingHorizontal: 6 },
  barText: { ...typography.label, fontWeight: '700' },
  empty: { textAlign: 'center', padding: spacing.lg },
  undated: { gap: spacing.xs },
  undatedRow: { paddingVertical: spacing.md, borderBottomWidth: StyleSheet.hairlineWidth },
});
