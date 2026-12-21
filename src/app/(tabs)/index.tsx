import { Ionicons } from '@expo/vector-icons';
import { addDays, format, startOfDay } from 'date-fns';
import { router } from 'expo-router';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { TaskListView } from '@/components/TaskListView';
import { Card } from '@/components/ui/Card';
import { FloatingActions } from '@/components/ui/FloatingActions';
import { haptic } from '@/components/ui/haptics';
import { ProgressRing } from '@/components/ui/ProgressRing';
import { SectionHeader } from '@/components/ui/SectionHeader';
import { useDbQuery } from '@/hooks/useDbQuery';
import { useMutation } from '@/hooks/useMutation';
import { getCountdowns, nextTarget, remaining, type Countdown } from '@/features/countdowns/countdownRepository';
import { getFocusSummary } from '@/features/focus/focusRepository';
import { getHabitSummaries, tapHabitToday, type HabitSummary } from '@/features/habits/habitRepository';
import { getSmartListTasks, queryTaskItems } from '@/features/tasks/taskRepository';
import { alpha, readableOn } from '@/theme/color';
import { borderWidth, radius, size, spacing, typography } from '@/theme/tokens';
import { useTheme } from '@/theme/useTheme';

function greeting(hour: number): string {
  if (hour < 5) return 'Working late';
  if (hour < 12) return 'Good morning';
  if (hour < 18) return 'Good afternoon';
  return 'Good evening';
}

export default function TodayScreen() {
  const theme = useTheme();
  const c = theme.colors;
  const mutate = useMutation();
  const todayKey = format(new Date(), 'yyyy-MM-dd'); // re-query after midnight
  const { data } = useDbQuery(
    async (db) => {
      const start = startOfDay(new Date()).getTime();
      const end = addDays(new Date(start), 1).getTime();
      const [open, doneToday, habits, countdowns, focus] = await Promise.all([
        getSmartListTasks(db, 'today'),
        queryTaskItems(db, 't.status = 1 AND t.deleted_at IS NULL AND t.completed_at >= ?', [start], 't.completed_at DESC'),
        getHabitSummaries(db),
        getCountdowns(db, { pinnedOnly: true }),
        getFocusSummary(db, start, end),
      ]);
      return { open, doneToday, habits: habits.filter((h) => h.todayScheduled), countdowns, focus };
    },
    [todayKey],
  );

  const open = data?.open ?? [];
  const done = data?.doneToday ?? [];
  const overdue = open.filter((t) => t.dueAt !== null && t.dueAt < startOfDay(new Date()).getTime()).length;
  const total = open.length + done.length;
  const progress = total === 0 ? 0 : done.length / total;
  const now = new Date();

  const header = (
    <View style={styles.header}>
      <Card padded style={styles.hero}>
        <View style={styles.heroText}>
          <Text style={[typography.overline, { color: c.textFaint }]}>{format(now, 'EEEE, MMMM d')}</Text>
          <Text style={[typography.title, { color: c.text }]}>{greeting(now.getHours())}</Text>
          <Text style={[typography.callout, { color: c.textMuted }]}>
            {total === 0
              ? 'Nothing due today. Plan something, or enjoy the space.'
              : open.length === 0
                ? 'Everything for today is done. 🎉'
                : `${open.length} to go${overdue > 0 ? ` · ${overdue} overdue` : ''}`}
          </Text>
          {data?.focus && data.focus.focusSec > 0 ? (
            <View style={styles.inline}>
              <Ionicons name="timer-outline" size={size.icon.xs} color={c.primary} />
              <Text style={[typography.caption, { color: c.primary }]}>{Math.round(data.focus.focusSec / 60)} min focused today</Text>
            </View>
          ) : null}
        </View>
        <ProgressRing progress={progress} size={size.iconBadge} stroke={spacing.sm - 1} accessibilityLabel={`${done.length} of ${total} tasks done today`}>
          <Text style={[typography.headline, { color: c.text }]}>
            {done.length}/{total}
          </Text>
        </ProgressRing>
      </Card>

      {data && data.countdowns.length > 0 ? (
        <>
          <SectionHeader title="Countdowns" actionLabel="All" onAction={() => router.push('/countdowns')} />
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.hscroll}>
            {data.countdowns.map((cd) => (
              <CountdownChip key={cd.id} countdown={cd} />
            ))}
          </ScrollView>
        </>
      ) : null}

      {data && data.habits.length > 0 ? (
        <>
          <SectionHeader title="Habits" actionLabel="All" onAction={() => router.push('/habits')} />
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.hscroll}>
            {data.habits.map((h) => (
              <HabitChip
                key={h.id}
                habit={h}
                onTap={() => {
                  haptic.select();
                  void mutate((db) => tapHabitToday(db, h));
                }}
              />
            ))}
          </ScrollView>
        </>
      ) : null}

      {total > 0 ? <SectionHeader title="Tasks" actionLabel="Matrix" onAction={() => router.push('/matrix')} /> : null}
    </View>
  );

  return (
    <View style={styles.flex}>
      <TaskListView
        tasks={[...open, ...done]}
        groupCompleted
        showList
        header={header}
        empty={{ icon: 'sunny-outline', title: 'A clear day', message: 'Tap + to add a task for today, or ask Kova to plan it with you.' }}
      />
      <FloatingActions quickAdd={{ due: startOfDay(new Date()).getTime(), allDay: true }} />
    </View>
  );
}

function HabitChip({ habit, onTap }: { habit: HabitSummary; onTap: () => void }) {
  const theme = useTheme();
  const c = theme.colors;
  const tint = habit.color ?? c.primary;
  const count = habit.todayLog?.count ?? 0;
  const done = habit.todayLog?.status === 'done';
  const label = habit.goalPerDay > 1 ? `${Math.min(count, habit.goalPerDay)}/${habit.goalPerDay}` : done ? 'Done' : 'Tap';
  return (
    <Pressable
      onPress={onTap}
      onLongPress={() => router.push({ pathname: '/habits/[id]', params: { id: habit.id } })}
      accessibilityRole="button"
      accessibilityLabel={`${habit.name}, ${done ? 'done today' : 'not done yet'}`}
      accessibilityHint="Tap to check in, long press for details"
      style={({ pressed }) => [styles.chip, { backgroundColor: done ? tint : c.surface, borderColor: done ? tint : c.border }, pressed && styles.pressed]}
    >
      <View style={[styles.chipIcon, { backgroundColor: done ? alpha(readableOn(tint), 0.22) : alpha(tint, 0.14) }]}>
        <Ionicons name={done ? 'checkmark' : ((habit.icon ?? 'leaf-outline') as 'leaf-outline')} size={size.icon.sm} color={done ? readableOn(tint) : tint} />
      </View>
      <View>
        <Text style={[typography.callout, { color: done ? readableOn(tint) : c.text, fontWeight: '600' }]} numberOfLines={1}>
          {habit.name}
        </Text>
        <Text style={[typography.caption, { color: done ? alpha(readableOn(tint), 0.85) : c.textMuted }]}>
          {label}
          {habit.currentStreak > 0 ? ` · 🔥 ${habit.currentStreak}` : ''}
        </Text>
      </View>
    </Pressable>
  );
}

function CountdownChip({ countdown }: { countdown: Countdown }) {
  const theme = useTheme();
  const c = theme.colors;
  const target = nextTarget(countdown);
  const left = remaining(target, countdown.isAllDay);
  const tint = countdown.color ?? c.primary;
  return (
    <Pressable
      onPress={() => router.push({ pathname: '/countdown-form', params: { id: countdown.id } })}
      style={[styles.countdown, { backgroundColor: alpha(tint, theme.dark ? 0.22 : 0.1), borderColor: alpha(tint, 0.3) }]}
      accessibilityRole="button"
      accessibilityLabel={`${countdown.title}, ${left.label}`}
    >
      <Text style={[typography.title, { color: tint }]}>{left.past ? '—' : left.days}</Text>
      <Text style={[typography.caption, { color: c.textMuted }]}>{left.past ? 'passed' : left.days === 1 ? 'day' : 'days'}</Text>
      <Text style={[typography.callout, { color: c.text, fontWeight: '600' }]} numberOfLines={1}>
        {countdown.title}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  header: { padding: spacing.lg, paddingBottom: 0 },
  hero: { flexDirection: 'row', alignItems: 'center', gap: spacing.lg, padding: spacing.xl, marginBottom: spacing.md },
  heroText: { flex: 1, gap: spacing.xs },
  inline: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, marginTop: spacing.xxs },
  hscroll: { gap: spacing.sm, paddingBottom: spacing.sm },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.sm,
    paddingLeft: spacing.sm,
    paddingRight: spacing.lg,
    borderRadius: radius.lg,
    borderWidth: borderWidth.card,
    maxWidth: 220,
  },
  chipIcon: { width: size.pill, height: size.pill, borderRadius: radius.sm, alignItems: 'center', justifyContent: 'center' },
  pressed: { opacity: 0.8 },
  countdown: { width: 120, padding: spacing.md, borderRadius: radius.lg, borderWidth: borderWidth.card },
});
