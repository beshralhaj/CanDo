import { Ionicons } from '@expo/vector-icons';
import { addDays, addMonths, addWeeks, addYears, format, isSameDay, startOfDay, startOfWeek, startOfYear } from 'date-fns';
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { EmptyState } from '@/components/EmptyState';
import { Chip } from '@/components/Chip';
import { MonthGrid, monthGridRange } from '@/components/calendar/MonthGrid';
import { TimeGrid } from '@/components/calendar/TimeGrid';
import { YearGrid } from '@/components/calendar/YearGrid';
import { TimelineView } from '@/components/TimelineView';
import { FloatingActions } from '@/components/ui/FloatingActions';
import { IconButton } from '@/components/ui/IconButton';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { getPreference } from '@/db/preferences';
import { useDbQuery } from '@/hooks/useDbQuery';
import { buildEntries, entriesForDay, type CalendarEntry } from '@/features/calendar/entries';
import { getCompletedInRange, getDayCounts, getEventsInRange, getTasksInRange, getUnscheduledTasks } from '@/features/calendar/calendarRepository';
import { alpha } from '@/theme/color';
import { borderWidth, radius, size, spacing, typography } from '@/theme/tokens';
import { useTheme } from '@/theme/useTheme';

type CalView = 'agenda' | 'day' | '3day' | 'week' | 'weeks' | 'month' | 'year' | 'timeline';
type Primary = 'agenda' | 'day' | 'week' | 'month' | 'timeline';
const PRIMARY: Record<CalView, Primary> = {
  agenda: 'agenda',
  day: 'day',
  '3day': 'day',
  week: 'week',
  weeks: 'week',
  month: 'month',
  year: 'month',
  timeline: 'timeline',
};
/** Variants under each primary view (Day → 3 days, Week → multi-week, Month → year). */
const VARIANTS: Partial<Record<Primary, readonly { view: CalView; label: string }[]>> = {
  day: [
    { view: 'day', label: '1 day' },
    { view: '3day', label: '3 days' },
  ],
  week: [
    { view: 'week', label: '1 week' },
    { view: 'weeks', label: 'Multi-week' },
  ],
  month: [
    { view: 'month', label: 'Month' },
    { view: 'year', label: 'Year' },
  ],
};
const MULTI_WEEK_OPTIONS = [2, 3, 4, 6] as const;
const VIEWS = [
  { value: 'agenda', label: 'Agenda' },
  { value: 'day', label: 'Day' },
  { value: 'week', label: 'Week' },
  { value: 'month', label: 'Month' },
  { value: 'timeline', label: 'Timeline' },
] as const;

function rangeFor(view: CalView, anchor: Date, weekStartsOn: 0 | 1, weeks: number): { from: Date; to: Date } {
  switch (view) {
    case 'day':
      return { from: startOfDay(anchor), to: addDays(startOfDay(anchor), 1) };
    case '3day':
      return { from: startOfDay(anchor), to: addDays(startOfDay(anchor), 3) };
    case 'weeks': {
      const from = startOfWeek(anchor, { weekStartsOn });
      return { from, to: addDays(from, 7 * weeks) };
    }
    case 'year':
      return { from: startOfYear(anchor), to: addYears(startOfYear(anchor), 1) };
    case 'week': {
      const from = startOfWeek(anchor, { weekStartsOn });
      return { from, to: addDays(from, 7) };
    }
    case 'month':
      return monthGridRange(anchor, weekStartsOn);
    case 'agenda':
      return { from: startOfDay(anchor), to: addDays(startOfDay(anchor), 30) };
    case 'timeline':
      return { from: addDays(startOfDay(anchor), -60), to: addDays(startOfDay(anchor), 120) };
  }
}

export default function CalendarScreen() {
  const theme = useTheme();
  const c = theme.colors;
  const weekStartsOn = getPreference('weekStartsOn');
  const [view, setView] = useState<CalView>('agenda');
  const [anchor, setAnchor] = useState(() => startOfDay(new Date()));
  const [completedMode, setCompletedMode] = useState(false);
  const [weeks, setWeeks] = useState<number>(4);
  const { from, to } = rangeFor(view, anchor, weekStartsOn, weeks);
  const primary = PRIMARY[view];

  const { data } = useDbQuery(
    async (db) => {
      if (completedMode) {
        const done = await getCompletedInRange(db, from.getTime(), to.getTime());
        return { entries: [] as CalendarEntry[], completed: done, timeline: [], unscheduled: [], dayCounts: null };
      }
      if (view === 'year') {
        return {
          entries: [] as CalendarEntry[],
          completed: [],
          timeline: [],
          unscheduled: [],
          dayCounts: await getDayCounts(db, from.getTime(), to.getTime()),
        };
      }
      const [tasks, events] = await Promise.all([getTasksInRange(db, from.getTime(), to.getTime(), true), getEventsInRange(db, from.getTime(), to.getTime())]);
      return {
        entries: buildEntries(tasks, events),
        completed: [],
        timeline: view === 'timeline' ? tasks : [],
        unscheduled: view === 'agenda' ? await getUnscheduledTasks(db, 20) : [],
        dayCounts: null,
      };
    },
    [from.getTime(), to.getTime(), completedMode, view],
  );

  const entries = data?.entries ?? [];
  const step = (dir: 1 | -1) =>
    setAnchor((a) => {
      if (completedMode) return addMonths(a, dir);
      switch (view) {
        case 'month':
          return addMonths(a, dir);
        case 'year':
          return addYears(a, dir);
        case 'week':
          return addWeeks(a, dir);
        case 'weeks':
          return addWeeks(a, dir * weeks);
        case 'day':
          return addDays(a, dir);
        case '3day':
          return addDays(a, dir * 3);
        default:
          return addWeeks(a, dir * 2);
      }
    });

  const title = completedMode
    ? format(anchor, 'MMMM yyyy')
    : view === 'month'
      ? format(anchor, 'MMMM yyyy')
      : view === 'year'
        ? format(anchor, 'yyyy')
        : view === 'week' || view === 'weeks' || view === '3day'
          ? `${format(from, 'MMM d')} – ${format(addDays(to, -1), 'MMM d')}`
          : view === 'day'
            ? format(anchor, 'EEEE, MMM d')
            : format(anchor, 'MMMM yyyy');

  const countsByDay = data?.dayCounts ?? new Map<string, number>();

  const addAt = (at: number, allDay: boolean) => router.push({ pathname: '/add', params: { due: String(at), allDay: allDay ? '1' : '0' } });

  const completedByDay = new Map<string, number>();
  for (const t of data?.completed ?? []) {
    if (t.completedAt === null) continue;
    const k = format(t.completedAt, 'yyyy-MM-dd');
    completedByDay.set(k, (completedByDay.get(k) ?? 0) + 1);
  }

  return (
    <View style={styles.flex}>
      <View style={styles.top}>
        <SegmentedControl
          segments={VIEWS}
          value={completedMode ? 'month' : primary}
          onChange={(v) => {
            setCompletedMode(false);
            // Keep the chosen variant when re-selecting the same primary view.
            setView((cur) => (PRIMARY[cur] === v ? cur : v));
          }}
        />
        {!completedMode && VARIANTS[primary] ? (
          <View style={styles.variants}>
            {VARIANTS[primary].map((o) => (
              <Chip key={o.view} label={o.label} small selected={view === o.view} onPress={() => setView(o.view)} />
            ))}
            {view === 'weeks'
              ? MULTI_WEEK_OPTIONS.map((n) => <Chip key={n} label={`${n} wk`} small selected={weeks === n} onPress={() => setWeeks(n)} />)
              : null}
          </View>
        ) : null}
        <View style={styles.toolbar}>
          <IconButton icon="chevron-back" accessibilityLabel="Previous" onPress={() => step(-1)} />
          <Pressable onPress={() => setAnchor(startOfDay(new Date()))} style={styles.flex} accessibilityRole="button" accessibilityHint="Jump to today">
            <Text style={[typography.headline, styles.center, { color: c.text }]}>{title}</Text>
          </Pressable>
          <IconButton icon="chevron-forward" accessibilityLabel="Next" onPress={() => step(1)} />
          <IconButton
            icon={completedMode ? 'checkmark-done-circle' : 'checkmark-done-circle-outline'}
            color={completedMode ? c.success : c.textMuted}
            accessibilityLabel={completedMode ? 'Show schedule' : 'Show completed tasks calendar'}
            onPress={() => {
              setCompletedMode((m) => !m);
              setView('month');
            }}
          />
        </View>
      </View>

      {completedMode ? (
        <CompletedCalendar anchor={anchor} weekStartsOn={weekStartsOn} completedByDay={completedByDay} completed={data?.completed ?? []} onSelect={setAnchor} />
      ) : view === 'month' ? (
        <ScrollView contentContainerStyle={styles.monthContent}>
          <MonthGrid month={anchor} selected={anchor} entries={entries} weekStartsOn={weekStartsOn} onSelect={setAnchor} />
          <Text style={[typography.overline, styles.dayTitle, { color: c.textMuted }]}>{format(anchor, 'EEEE, MMMM d')}</Text>
          <DayList entries={entriesForDay(entries, anchor.getTime())} onAdd={() => addAt(anchor.getTime(), true)} />
        </ScrollView>
      ) : view === 'weeks' ? (
        <ScrollView contentContainerStyle={styles.monthContent}>
          <MonthGrid month={anchor} selected={anchor} entries={entries} weekStartsOn={weekStartsOn} onSelect={setAnchor} span={{ from, weeks }} />
          <Text style={[typography.overline, styles.dayTitle, { color: c.textMuted }]}>{format(anchor, 'EEEE, MMMM d')}</Text>
          <DayList entries={entriesForDay(entries, anchor.getTime())} onAdd={() => addAt(anchor.getTime(), true)} />
        </ScrollView>
      ) : view === 'year' ? (
        <ScrollView contentContainerStyle={styles.monthContent}>
          <YearGrid
            year={anchor.getFullYear()}
            counts={countsByDay}
            weekStartsOn={weekStartsOn}
            onSelectDay={(d) => {
              setAnchor(d);
              setView('day');
            }}
            onSelectMonth={(m) => {
              setAnchor(m);
              setView('month');
            }}
          />
        </ScrollView>
      ) : view === 'day' || view === '3day' || view === 'week' ? (
        <TimeGrid
          days={Array.from({ length: view === 'day' ? 1 : view === '3day' ? 3 : 7 }, (_, i) => addDays(from, i))}
          entries={entries}
          onSlotPress={(at) => addAt(at, false)}
        />
      ) : view === 'timeline' ? (
        <View style={styles.flex}>
          <View style={[styles.explain, { backgroundColor: c.surface, borderColor: c.border }]}>
            <Ionicons name="information-circle-outline" size={16} color={c.textMuted} />
            <Text style={[typography.caption, styles.flex, { color: c.textMuted }]}>
              Timeline (also called a Gantt chart): every dated task is a bar across the days it runs, so you can see how long things take and where they
              overlap. Give a task a start date as well as a due date to stretch its bar.
            </Text>
          </View>
          <TimelineView tasks={data?.timeline ?? []} showUnscheduled={false} />
        </View>
      ) : (
        <Agenda from={from} entries={entries} unscheduledCount={data?.unscheduled.length ?? 0} onAddDay={(d) => addAt(d.getTime(), true)} />
      )}
      <FloatingActions quickAdd={{ due: anchor.getTime(), allDay: true }} />
    </View>
  );
}

function EntryRow({ entry }: { entry: CalendarEntry }) {
  const theme = useTheme();
  const c = theme.colors;
  const tint = entry.color ?? (entry.kind === 'task' ? c.primary : c.accent);
  const done = entry.kind === 'task' && entry.task.status === 1;
  const time = entry.allDay ? 'All day' : `${format(entry.start, 'HH:mm')}${entry.end - entry.start > 60000 ? ` – ${format(entry.end, 'HH:mm')}` : ''}`;
  return (
    <Pressable
      onPress={entry.kind === 'task' ? () => router.push({ pathname: '/task/[id]', params: { id: entry.id } }) : undefined}
      style={({ pressed }) => [styles.entry, { backgroundColor: pressed && entry.kind === 'task' ? c.fill : c.surface, borderColor: c.border }]}
      accessibilityRole={entry.kind === 'task' ? 'button' : 'text'}
    >
      <View style={[styles.entryBar, { backgroundColor: tint }]} />
      <View style={styles.flex}>
        <Text style={[typography.body, { color: done ? c.textFaint : c.text }, done && styles.strike]} numberOfLines={2}>
          {entry.title}
        </Text>
        <Text style={[typography.caption, { color: c.textMuted }]} numberOfLines={1}>
          {time}
          {entry.kind === 'event'
            ? ` · ${entry.event.calendarName}${entry.event.location ? ` · ${entry.event.location}` : ''}`
            : entry.task.listName
              ? ` · ${entry.task.listName}`
              : ''}
        </Text>
      </View>
      <Ionicons
        name={entry.kind === 'event' ? 'calendar-outline' : done ? 'checkmark-circle' : 'ellipse-outline'}
        size={18}
        color={entry.kind === 'event' ? c.textFaint : done ? c.success : theme.priority[entry.task.priority]}
      />
    </Pressable>
  );
}

function DayList({ entries, onAdd }: { entries: CalendarEntry[]; onAdd: () => void }) {
  const theme = useTheme();
  if (entries.length === 0) {
    return (
      <Pressable onPress={onAdd} style={[styles.emptyDay, { borderColor: theme.colors.border }]} accessibilityRole="button">
        <Text style={[typography.callout, { color: theme.colors.textMuted }]}>Nothing planned · tap to add</Text>
      </Pressable>
    );
  }
  return (
    <View style={styles.dayList}>
      {entries.map((e) => (
        <EntryRow key={e.id} entry={e} />
      ))}
    </View>
  );
}

function Agenda({
  from,
  entries,
  unscheduledCount,
  onAddDay,
}: {
  from: Date;
  entries: CalendarEntry[];
  unscheduledCount: number;
  onAddDay: (d: Date) => void;
}) {
  const theme = useTheme();
  const c = theme.colors;
  const days = Array.from({ length: 30 }, (_, i) => addDays(from, i))
    .map((d) => ({ d, items: entriesForDay(entries, d.getTime()) }))
    .filter((x, i) => x.items.length > 0 || i === 0);
  const today = new Date();
  return (
    <ScrollView contentContainerStyle={styles.agenda}>
      {days.length === 1 && days[0].items.length === 0 ? (
        <EmptyState
          icon="calendar-clear-outline"
          title="Nothing scheduled"
          message="Tasks with dates and events from subscribed calendars appear here for the next 30 days."
        />
      ) : null}
      {days.map(({ d, items }) => (
        <View key={d.getTime()} style={styles.agendaDay}>
          <Pressable onPress={() => onAddDay(d)} style={styles.agendaHead} accessibilityRole="button" accessibilityHint="Add a task on this day">
            <View style={[styles.dateBadge, { backgroundColor: isSameDay(d, today) ? c.primary : alpha(c.primary, 0.1) }]}>
              <Text style={[styles.badgeDay, { color: isSameDay(d, today) ? c.primaryText : c.primary }]}>{format(d, 'd')}</Text>
              <Text style={[styles.badgeMon, { color: isSameDay(d, today) ? c.primaryText : c.primary }]}>{format(d, 'EEE')}</Text>
            </View>
            <Text style={[typography.bodyStrong, styles.flex, { color: c.text }]}>
              {isSameDay(d, today) ? 'Today' : isSameDay(d, addDays(today, 1)) ? 'Tomorrow' : format(d, 'EEEE, MMM d')}
            </Text>
            <Ionicons name="add" size={18} color={c.textFaint} />
          </Pressable>
          {items.length > 0 ? (
            <DayList entries={items} onAdd={() => onAddDay(d)} />
          ) : (
            <Text style={[typography.caption, styles.free, { color: c.textFaint }]}>Free day</Text>
          )}
        </View>
      ))}
      {unscheduledCount > 0 ? (
        <Pressable onPress={() => router.push('/kova')} style={[styles.kovaHint, { backgroundColor: c.primarySoft }]} accessibilityRole="button">
          <Ionicons name="sparkles" size={18} color={c.primary} />
          <Text style={[typography.callout, styles.flex, { color: c.text }]}>
            {unscheduledCount}+ tasks have no date. Ask Kova to auto-schedule them into your free time.
          </Text>
        </Pressable>
      ) : null}
      <Pressable onPress={() => router.push('/settings/calendars')} style={styles.subLink} accessibilityRole="button">
        <Ionicons name="link-outline" size={16} color={c.primary} />
        <Text style={[typography.callout, { color: c.primary }]}>Subscribe to a calendar (.ics)</Text>
      </Pressable>
    </ScrollView>
  );
}

function CompletedCalendar({
  anchor,
  weekStartsOn,
  completedByDay,
  completed,
  onSelect,
}: {
  anchor: Date;
  weekStartsOn: 0 | 1;
  completedByDay: Map<string, number>;
  completed: { id: string; title: string; completedAt: number | null; listName: string }[];
  onSelect: (d: Date) => void;
}) {
  const theme = useTheme();
  const c = theme.colors;
  const dayItems = completed.filter((t) => t.completedAt !== null && isSameDay(t.completedAt, anchor));
  const monthTotal = completed.filter((t) => t.completedAt !== null && format(t.completedAt, 'yyyy-MM') === format(anchor, 'yyyy-MM')).length;
  return (
    <ScrollView contentContainerStyle={styles.monthContent}>
      <Text style={[typography.callout, styles.center, { color: c.textMuted }]}>{monthTotal} tasks completed this month</Text>
      <MonthGrid month={anchor} selected={anchor} entries={[]} completedByDay={completedByDay} weekStartsOn={weekStartsOn} onSelect={onSelect} />
      <Text style={[typography.overline, styles.dayTitle, { color: c.textMuted }]}>Completed {format(anchor, 'EEE, MMM d')}</Text>
      {dayItems.length === 0 ? <Text style={[typography.callout, { color: c.textFaint }]}>Nothing completed on this day.</Text> : null}
      {dayItems.map((t) => (
        <Pressable
          key={t.id}
          onPress={() => router.push({ pathname: '/task/[id]', params: { id: t.id } })}
          style={[styles.entry, { backgroundColor: c.surface, borderColor: c.border }]}
          accessibilityRole="button"
        >
          <Ionicons name="checkmark-circle" size={20} color={c.success} />
          <View style={styles.flex}>
            <Text style={[typography.body, { color: c.text }]}>{t.title}</Text>
            <Text style={[typography.caption, { color: c.textMuted }]}>
              {t.completedAt !== null ? format(t.completedAt, 'HH:mm') : ''} · {t.listName}
            </Text>
          </View>
        </Pressable>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  explain: {
    flexDirection: 'row',
    gap: spacing.xs,
    marginHorizontal: spacing.lg,
    marginBottom: spacing.sm,
    padding: spacing.sm,
    borderRadius: radius.md,
    borderWidth: borderWidth.hairline,
  },
  flex: { flex: 1 },
  center: { textAlign: 'center' },
  top: { paddingHorizontal: spacing.lg, paddingTop: spacing.sm, gap: spacing.xs },
  toolbar: { flexDirection: 'row', alignItems: 'center' },
  variants: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  monthContent: { padding: spacing.lg, paddingTop: spacing.sm, gap: spacing.sm, paddingBottom: size.fabClearance },
  dayTitle: { marginTop: spacing.md },
  dayList: { gap: spacing.sm },
  entry: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    padding: spacing.md,
    borderRadius: radius.md,
    borderWidth: borderWidth.card,
    minHeight: size.fab,
  },
  entryBar: { width: spacing.xs, alignSelf: 'stretch', borderRadius: radius.pill },
  strike: { textDecorationLine: 'line-through' },
  emptyDay: { borderWidth: borderWidth.card, borderStyle: 'dashed', borderRadius: radius.md, padding: spacing.lg, alignItems: 'center' },
  agenda: { padding: spacing.lg, paddingTop: spacing.sm, gap: spacing.lg, paddingBottom: size.fabClearance },
  agendaDay: { gap: spacing.sm },
  agendaHead: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: size.tap },
  dateBadge: { width: size.tap, height: size.tap, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
  badgeDay: { ...typography.headline, fontWeight: '800', lineHeight: 20 },
  badgeMon: { ...typography.micro, fontWeight: '700', textTransform: 'uppercase' },
  free: { marginLeft: size.tap + spacing.md },
  kovaHint: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, padding: spacing.lg, borderRadius: radius.lg },
  subLink: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, alignSelf: 'center', padding: spacing.md },
});
