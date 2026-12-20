import { Ionicons } from '@expo/vector-icons';
import { format } from 'date-fns';
import { router, Stack } from 'expo-router';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { EmptyState } from '@/components/EmptyState';
import { Button } from '@/components/ui/Button';
import { IconButton } from '@/components/ui/IconButton';
import { useDbQuery } from '@/hooks/useDbQuery';
import { useMutation } from '@/hooks/useMutation';
import { useNow } from '@/hooks/useNow';
import { getCountdowns, nextTarget, remaining, setCountdownPinned, type Countdown } from '@/features/countdowns/countdownRepository';
import { alpha } from '@/theme/color';
import { radius, spacing, typography } from '@/theme/tokens';
import { useTheme } from '@/theme/useTheme';

export default function CountdownsScreen() {
  const theme = useTheme();
  const c = theme.colors;
  const { data } = useDbQuery((db) => getCountdowns(db), []);
  const now = useNow(60000);
  const items = (data ?? [])
    .map((cd) => ({ cd, target: nextTarget(cd, now) }))
    .sort((a, b) => {
      const pa = a.target < now ? 1 : 0;
      const pb = b.target < now ? 1 : 0;
      return pa - pb || (pa ? b.target - a.target : a.target - b.target);
    });

  return (
    <>
      <Stack.Screen
        options={{
          headerRight: () => (
            <IconButton icon="add" size={26} color={c.primary} accessibilityLabel="New countdown" onPress={() => router.push('/countdown-form')} />
          ),
        }}
      />
      <ScrollView contentContainerStyle={styles.content}>
        {items.length === 0 ? (
          <>
            <EmptyState icon="hourglass-outline" title="Count down to what matters" message="Exams, trips, launches, birthdays. Pin one to see it on Today." />
            <Button label="Add a countdown" icon="add" onPress={() => router.push('/countdown-form')} style={styles.cta} />
          </>
        ) : null}
        {items.map(({ cd, target }) => (
          <CountdownCard key={cd.id} countdown={cd} target={target} now={now} />
        ))}
      </ScrollView>
    </>
  );
}

function CountdownCard({ countdown, target, now }: { countdown: Countdown; target: number; now: number }) {
  const theme = useTheme();
  const c = theme.colors;
  const mutate = useMutation();
  const tint = countdown.color ?? c.primary;
  const left = remaining(target, countdown.isAllDay, now);
  return (
    <Pressable
      onPress={() => router.push({ pathname: '/countdown-form', params: { id: countdown.id } })}
      style={({ pressed }) => [
        styles.card,
        { backgroundColor: alpha(tint, theme.dark ? 0.18 : 0.08), borderColor: alpha(tint, 0.3) },
        pressed && styles.pressed,
        left.past && styles.past,
      ]}
      accessibilityRole="button"
      accessibilityLabel={`${countdown.title}, ${left.label}`}
    >
      <View style={styles.numBox}>
        <Text style={[styles.num, { color: tint }]}>{left.past ? '✓' : left.days}</Text>
        <Text style={[typography.caption, { color: c.textMuted }]}>{left.past ? 'passed' : left.days === 1 ? 'day' : 'days'}</Text>
      </View>
      <View style={styles.flex}>
        <Text style={[typography.headline, { color: c.text }]} numberOfLines={2}>
          {countdown.title}
        </Text>
        <Text style={[typography.caption, { color: c.textMuted }]}>
          {format(target, countdown.isAllDay ? 'EEE, MMM d, yyyy' : 'EEE, MMM d, yyyy · HH:mm')}
          {countdown.rrule ? ' · yearly' : ''}
        </Text>
        {!left.past && left.days < 2 ? (
          <Text style={[typography.caption, { color: tint, fontWeight: '700' }]}>
            {left.label}
            {!countdown.isAllDay && left.days === 0 ? ` · ${left.hours}h ${left.minutes}m` : ''}
          </Text>
        ) : null}
      </View>
      <Pressable
        onPress={() => void mutate((db) => setCountdownPinned(db, countdown.id, !countdown.pinned))}
        hitSlop={10}
        accessibilityRole="button"
        accessibilityLabel={countdown.pinned ? 'Unpin from Today' : 'Pin to Today'}
      >
        <Ionicons name={countdown.pinned ? 'pin' : 'pin-outline'} size={20} color={countdown.pinned ? tint : c.textFaint} />
      </Pressable>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { padding: spacing.lg, gap: spacing.md, paddingBottom: spacing.xxxl },
  cta: { alignSelf: 'center' },
  card: { flexDirection: 'row', alignItems: 'center', gap: spacing.lg, padding: spacing.lg, borderRadius: radius.xl, borderWidth: 1 },
  pressed: { opacity: 0.85 },
  past: { opacity: 0.6 },
  numBox: { width: 72, alignItems: 'center' },
  num: typography.hero,
});
