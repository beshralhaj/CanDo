import { Ionicons } from '@expo/vector-icons';
import { addDays, format, startOfWeek, subWeeks } from 'date-fns';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { EmptyState } from '@/components/EmptyState';
import { statusColor } from '@/components/habits/statusColor';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { IconButton } from '@/components/ui/IconButton';
import { SectionHeader } from '@/components/ui/SectionHeader';
import { useDbQuery } from '@/hooks/useDbQuery';
import { useMutation } from '@/hooks/useMutation';
import {
  cycleHabitDay,
  dayKey,
  deleteHabit,
  getHabitDetail,
  isScheduled,
  setHabitArchived,
  setHabitLog,
  type HabitStatus,
} from '@/features/habits/habitRepository';
import { radius, spacing, typography } from '@/theme/tokens';
import { useTheme } from '@/theme/useTheme';

const WEEKS = 26;
const CELL = 13;
const GAP = 3;

export default function HabitDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const theme = useTheme();
  const c = theme.colors;
  const mutate = useMutation();
  const { data, loading } = useDbQuery((db) => getHabitDetail(db, id), [id]);

  if (!data) return loading ? null : <EmptyState icon="leaf-outline" title="Habit not found" />;
  const { summary: habit, logs } = data;
  const tint = habit.color ?? c.primary;
  const byDay = new Map(logs.map((l) => [l.day, l]));
  const today = new Date();
  const todayKey = dayKey(today);
  const gridStart = startOfWeek(subWeeks(today, WEEKS - 1), { weekStartsOn: 1 });
  const weeks = Array.from({ length: WEEKS }, (_, w) => Array.from({ length: 7 }, (_, d) => addDays(gridStart, w * 7 + d)));
  const totalDone = logs.filter((l) => l.status === 'done').length;
  const todayLog = byDay.get(todayKey) ?? null;

  const setToday = (status: HabitStatus | null) => void mutate((db) => setHabitLog(db, habit.id, todayKey, status, status === 'done' ? habit.goalPerDay : 1));

  const menu = () =>
    Alert.alert(habit.name, undefined, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete habit',
        style: 'destructive',
        onPress: () =>
          Alert.alert('Delete habit?', 'Its whole history is removed. Archive instead to keep your stats.', [
            { text: 'Cancel', style: 'cancel' },
            {
              text: 'Delete',
              style: 'destructive',
              onPress: () =>
                void mutate((db) => deleteHabit(db, habit.id)).then(() => {
                  if (router.canGoBack()) router.back();
                }),
            },
          ]),
      },
      { text: habit.archivedAt ? 'Unarchive' : 'Archive', onPress: () => void mutate((db) => setHabitArchived(db, habit.id, habit.archivedAt === null)) },
      { text: 'Edit', onPress: () => router.push({ pathname: '/habit-form', params: { id: habit.id } }) },
    ]);

  return (
    <>
      <Stack.Screen
        options={{
          title: habit.name,
          headerRight: () => <IconButton icon="ellipsis-horizontal-circle-outline" accessibilityLabel="Habit options" onPress={menu} />,
        }}
      />
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.stats}>
          <Stat label="Current streak" value={`🔥 ${habit.currentStreak}`} />
          <Stat label="Best streak" value={String(habit.bestStreak)} />
          <Stat label="30-day rate" value={`${Math.round(habit.rate30 * 100)}%`} />
          <Stat label="Total" value={String(totalDone)} />
        </View>

        {habit.todayScheduled && habit.archivedAt === null ? (
          <Card padded>
            <Text style={[typography.overline, { color: c.textMuted }]}>Today</Text>
            <View style={styles.todayRow}>
              <Button
                label={todayLog?.status === 'done' ? 'Done ✓' : 'Done'}
                variant={todayLog?.status === 'done' ? 'primary' : 'soft'}
                small
                onPress={() => setToday(todayLog?.status === 'done' ? null : 'done')}
              />
              <Button
                label="Skip"
                variant={todayLog?.status === 'skipped' ? 'primary' : 'outline'}
                small
                onPress={() => setToday(todayLog?.status === 'skipped' ? null : 'skipped')}
              />
              <Button
                label="Missed"
                variant={todayLog?.status === 'missed' ? 'danger' : 'outline'}
                small
                onPress={() => setToday(todayLog?.status === 'missed' ? null : 'missed')}
              />
            </View>
            <Text style={[typography.caption, { color: c.textFaint }]}>Skipped days don’t break your streak (rest days, travel, sickness).</Text>
          </Card>
        ) : null}

        <SectionHeader title="Last 6 months" />
        <Card padded>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentOffset={{ x: 10000, y: 0 }}>
            <View>
              <View style={styles.months}>
                {weeks.map((w, i) => (
                  <Text key={i} style={[styles.month, { color: c.textFaint }]}>
                    {w[0].getDate() <= 7 ? format(w[0], 'MMM') : ''}
                  </Text>
                ))}
              </View>
              <View style={styles.heatmap}>
                {weeks.map((w, wi) => (
                  <View key={wi} style={styles.heatCol}>
                    {w.map((d) => {
                      const k = dayKey(d);
                      const future = k > todayKey;
                      const scheduled = isScheduled(habit, k);
                      const log = byDay.get(k) ?? null;
                      return (
                        <Pressable
                          key={k}
                          disabled={future}
                          onPress={() => void mutate((db) => cycleHabitDay(db, habit.id, k, log?.status ?? null, habit.goalPerDay))}
                          style={[
                            styles.cell,
                            { backgroundColor: future ? 'transparent' : statusColor(log?.status ?? null, tint, c), opacity: scheduled || log ? 1 : 0.35 },
                            k === todayKey && { borderWidth: 1.5, borderColor: c.text },
                          ]}
                          accessibilityLabel={`${format(d, 'MMM d')}: ${log?.status ?? 'no entry'}`}
                          accessibilityHint="Tap to cycle done, skipped, missed"
                        />
                      );
                    })}
                  </View>
                ))}
              </View>
            </View>
          </ScrollView>
          <View style={styles.legend}>
            {(['done', 'partial', 'skipped', 'missed'] as const).map((s) => (
              <View key={s} style={styles.legendItem}>
                <View style={[styles.legendDot, { backgroundColor: statusColor(s, tint, c) }]} />
                <Text style={[typography.caption, { color: c.textMuted }]}>{s}</Text>
              </View>
            ))}
          </View>
          <Text style={[typography.caption, { color: c.textFaint }]}>Tap any past day to correct it.</Text>
        </Card>

        <Card padded>
          <View style={styles.infoRow}>
            <Ionicons name="repeat" size={16} color={c.textMuted} />
            <Text style={[typography.callout, { color: c.text }]}>
              {habit.rrule === 'FREQ=DAILY' ? 'Every day' : habit.rrule.replace('FREQ=WEEKLY;BYDAY=', 'Weekly on ').replace(/,/g, ', ')}
            </Text>
          </View>
          <View style={styles.infoRow}>
            <Ionicons name="flag-outline" size={16} color={c.textMuted} />
            <Text style={[typography.callout, { color: c.text }]}>
              Goal: {habit.goalPerDay} {habit.unit ?? (habit.goalPerDay === 1 ? 'time' : 'times')} a day
            </Text>
          </View>
          <View style={styles.infoRow}>
            <Ionicons name="notifications-outline" size={16} color={c.textMuted} />
            <Text style={[typography.callout, { color: c.text }]}>{habit.reminderTime ? `Reminder at ${habit.reminderTime}` : 'No reminder'}</Text>
          </View>
          <View style={styles.infoRow}>
            <Ionicons name="calendar-outline" size={16} color={c.textMuted} />
            <Text style={[typography.callout, { color: c.text }]}>Since {format(new Date(`${habit.startDate}T12:00:00`), 'MMM d, yyyy')}</Text>
          </View>
        </Card>
      </ScrollView>
    </>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  const theme = useTheme();
  return (
    <View style={[styles.stat, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border }]}>
      <Text style={[typography.headline, { color: theme.colors.text }]}>{value}</Text>
      <Text style={[typography.caption, styles.center, { color: theme.colors.textMuted }]}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  center: { textAlign: 'center' },
  content: { padding: spacing.lg, gap: spacing.md, paddingBottom: spacing.xxxl },
  stats: { flexDirection: 'row', gap: spacing.sm },
  stat: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: spacing.md,
    paddingHorizontal: 4,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth * 2,
  },
  todayRow: { flexDirection: 'row', gap: spacing.sm, marginVertical: spacing.sm },
  months: { flexDirection: 'row', gap: GAP, marginBottom: 4 },
  month: { ...typography.nano, width: CELL, overflow: 'visible' },
  heatmap: { flexDirection: 'row', gap: GAP },
  heatCol: { gap: GAP },
  cell: { width: CELL, height: CELL, borderRadius: 3 },
  legend: { flexDirection: 'row', gap: spacing.md, marginTop: spacing.md, marginBottom: spacing.xs },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  legendDot: { width: 10, height: 10, borderRadius: 3 },
  infoRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 32 },
});
