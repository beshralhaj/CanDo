import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { router, Stack } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { EmptyState } from '@/components/EmptyState';
import { Button } from '@/components/ui/Button';
import { IconButton } from '@/components/ui/IconButton';
import { SectionHeader } from '@/components/ui/SectionHeader';
import { useDbQuery } from '@/hooks/useDbQuery';
import { useMutation } from '@/hooks/useMutation';
import { statusColor } from '@/components/habits/statusColor';
import { getHabitSummaries, tapHabitToday, type HabitSummary } from '@/features/habits/habitRepository';
import { alpha, readableOn } from '@/theme/color';
import { radius, spacing, typography } from '@/theme/tokens';
import { useTheme } from '@/theme/useTheme';

export default function HabitsScreen() {
  const theme = useTheme();
  const c = theme.colors;
  const [showArchived, setShowArchived] = useState(false);
  const { data } = useDbQuery((db) => getHabitSummaries(db, { includeArchived: true }), []);
  const active = (data ?? []).filter((h) => h.archivedAt === null);
  const archived = (data ?? []).filter((h) => h.archivedAt !== null);
  const today = active.filter((h) => h.todayScheduled);
  const doneToday = today.filter((h) => h.todayLog?.status === 'done').length;

  return (
    <>
      <Stack.Screen
        options={{
          headerRight: () => <IconButton icon="add" size={26} color={c.primary} accessibilityLabel="New habit" onPress={() => router.push('/habit-form')} />,
        }}
      />
      <ScrollView contentContainerStyle={styles.content}>
        {active.length === 0 ? (
          <>
            <EmptyState
              icon="leaf-outline"
              title="Build a habit"
              message="Small daily wins compound. Track daily or weekly habits, keep streaks alive, and see your year as a heatmap."
            />
            <Button label="Create a habit" icon="add" onPress={() => router.push('/habit-form')} style={styles.cta} />
          </>
        ) : (
          <>
            <Text style={[typography.callout, { color: c.textMuted }]}>
              {today.length === 0 ? 'No habits scheduled today.' : `${doneToday} of ${today.length} done today`}
            </Text>
            {active.map((h) => (
              <HabitCard key={h.id} habit={h} />
            ))}
          </>
        )}
        {archived.length > 0 ? (
          <>
            <SectionHeader title={`Archived · ${archived.length}`} actionLabel={showArchived ? 'Hide' : 'Show'} onAction={() => setShowArchived((v) => !v)} />
            {showArchived ? archived.map((h) => <HabitCard key={h.id} habit={h} />) : null}
          </>
        ) : null}
      </ScrollView>
    </>
  );
}

function HabitCard({ habit }: { habit: HabitSummary }) {
  const theme = useTheme();
  const c = theme.colors;
  const mutate = useMutation();
  const tint = habit.color ?? c.primary;
  const done = habit.todayLog?.status === 'done';
  const count = habit.todayLog?.count ?? 0;
  return (
    <Pressable
      onPress={() => router.push({ pathname: '/habits/[id]', params: { id: habit.id } })}
      style={({ pressed }) => [
        styles.card,
        { backgroundColor: pressed ? c.fill : c.surface, borderColor: c.border },
        habit.archivedAt !== null && styles.archived,
      ]}
      accessibilityRole="button"
      accessibilityLabel={`${habit.name}. Streak ${habit.currentStreak} days.`}
    >
      <View style={styles.top}>
        <View style={[styles.icon, { backgroundColor: alpha(tint, 0.14) }]}>
          <Ionicons name={(habit.icon ?? 'leaf-outline') as 'leaf-outline'} size={20} color={tint} />
        </View>
        <View style={styles.flex}>
          <Text style={[typography.bodyStrong, { color: c.text }]} numberOfLines={1}>
            {habit.name}
          </Text>
          <Text style={[typography.caption, { color: c.textMuted }]}>
            🔥 {habit.currentStreak} · best {habit.bestStreak} · {Math.round(habit.rate30 * 100)}% (30d)
          </Text>
        </View>
        {habit.todayScheduled && habit.archivedAt === null ? (
          <Pressable
            onPress={() => {
              void Haptics.selectionAsync();
              void mutate((db) => tapHabitToday(db, habit));
            }}
            hitSlop={8}
            style={[styles.check, { backgroundColor: done ? tint : 'transparent', borderColor: tint }]}
            accessibilityRole="button"
            accessibilityLabel={done ? `Undo ${habit.name} today` : `Check in ${habit.name}`}
          >
            {habit.goalPerDay > 1 && !done ? (
              <Text style={[styles.count, { color: tint }]}>
                {count}/{habit.goalPerDay}
              </Text>
            ) : (
              <Ionicons name="checkmark" size={22} color={done ? readableOn(tint) : tint} />
            )}
          </Pressable>
        ) : null}
      </View>
      <View style={styles.week}>
        {habit.week.map((d) => (
          <View key={d.day} style={styles.weekCol}>
            <View
              style={[
                styles.weekDot,
                { backgroundColor: d.scheduled ? statusColor(d.status, tint, c) : 'transparent', borderColor: c.border },
                !d.scheduled && styles.unscheduled,
              ]}
            />
            <Text style={[styles.weekLabel, { color: c.textFaint }]}>{'SMTWTFS'[new Date(`${d.day}T12:00:00`).getDay()]}</Text>
          </View>
        ))}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { padding: spacing.lg, gap: spacing.md, paddingBottom: spacing.xxxl },
  cta: { alignSelf: 'center' },
  card: { borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth * 2, padding: spacing.lg, gap: spacing.md },
  archived: { opacity: 0.6 },
  top: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  icon: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  check: { width: 48, height: 48, borderRadius: 24, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  count: { ...typography.subhead, fontWeight: '800' },
  week: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: spacing.xs },
  weekCol: { alignItems: 'center', gap: 4 },
  weekDot: { width: 22, height: 22, borderRadius: 7 },
  unscheduled: { borderWidth: 1, borderStyle: 'dashed' },
  weekLabel: typography.micro,
});
