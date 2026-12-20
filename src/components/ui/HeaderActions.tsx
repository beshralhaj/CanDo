import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { elapsedMs, phaseDurationMs, useFocusStore } from '@/features/focus/focusStore';
import { radius, size, spacing, typography } from '@/theme/tokens';
import { useTheme } from '@/theme/useTheme';

import { IconButton } from './IconButton';

/** Timer · Search · Habits · Settings — the same header shortcuts on every tab. */
export function HeaderActions() {
  const c = useTheme().colors;
  return (
    <View style={styles.row}>
      <TimerButton />
      <IconButton icon="search" color={c.textMuted} accessibilityLabel="Search" onPress={() => router.push('/search')} />
      <IconButton icon="leaf-outline" color={c.textMuted} accessibilityLabel="Habits" onPress={() => router.push('/habits')} />
      <IconButton icon="settings-outline" color={c.textMuted} accessibilityLabel="Settings" onPress={() => router.push('/settings')} />
    </View>
  );
}

const clock = (ms: number) => {
  const total = Math.max(0, Math.round(ms / 1000));
  const m = Math.floor(total / 60);
  return `${m}:${String(total % 60).padStart(2, '0')}`;
};

/** Opens the focus timers; while one runs or is paused it shows the live time left (or elapsed, for the stopwatch). */
function TimerButton() {
  const c = useTheme().colors;
  const focus = useFocusStore();
  const active = focus.status !== 'idle';
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (focus.status !== 'running') return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [focus.status]);

  if (!active) return <IconButton icon="timer-outline" color={c.textMuted} accessibilityLabel="Focus timers" onPress={() => router.navigate('/focus')} />;

  const elapsed = elapsedMs(focus, now);
  const label = focus.mode === 'stopwatch' ? clock(elapsed) : clock(phaseDurationMs(focus.phase) - elapsed);
  const tint = focus.phase === 'work' ? c.primary : c.success;
  return (
    <Pressable
      onPress={() => router.navigate('/focus')}
      style={[styles.pill, { backgroundColor: tint }]}
      accessibilityRole="button"
      accessibilityLabel={`Timer ${focus.status === 'paused' ? 'paused' : 'running'}, ${label}. Open focus`}
    >
      <Ionicons name={focus.status === 'paused' ? 'pause' : 'timer-outline'} size={size.icon.xs} color={c.primaryText} />
      <Text style={[styles.pillText, { color: c.primaryText }]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', marginRight: spacing.xs },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    paddingHorizontal: spacing.md,
    height: size.pill,
    borderRadius: radius.pill,
    marginRight: spacing.xxs,
  },
  pillText: { ...typography.subhead, fontVariant: ['tabular-nums'] },
});
