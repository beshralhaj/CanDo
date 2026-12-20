import { Ionicons } from '@expo/vector-icons';
import { format, startOfDay } from 'date-fns';
import * as Haptics from 'expo-haptics';
import { router, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { ListItem } from '@/components/ui/ListItem';
import { ProgressRing } from '@/components/ui/ProgressRing';
import { SectionHeader } from '@/components/ui/SectionHeader';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { Sheet } from '@/components/ui/Sheet';
import { Slider } from '@/components/ui/Slider';
import { getPreference } from '@/db/preferences';
import { useDbQuery } from '@/hooks/useDbQuery';
import { AMBIENT_SOUNDS, useAmbientStore } from '@/features/focus/ambientStore';
import { getFocusSummary, getRecentSessions, type FocusMode } from '@/features/focus/focusRepository';
import { elapsedMs, PHASE_LABELS, phaseDurationMs, useFocusStore } from '@/features/focus/focusStore';
import { queryTaskItems } from '@/features/tasks/taskRepository';
import { borderWidth, radius, size, spacing, typography } from '@/theme/tokens';
import { useTheme } from '@/theme/useTheme';

const MODES = [
  { value: 'pomodoro', label: 'Pomodoro' },
  { value: 'stopwatch', label: 'Stopwatch' },
] as const;

function clock(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const mm = String(m).padStart(2, '0');
  const ss = String(s).padStart(2, '0');
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

export default function FocusScreen() {
  const theme = useTheme();
  const c = theme.colors;
  const db = useSQLiteContext();
  const focus = useFocusStore();
  const [now, setNow] = useState(() => Date.now());
  const [picking, setPicking] = useState(false);
  const [mixer, setMixer] = useState(false);
  const ambientPlaying = useAmbientStore((s) => s.playing);

  // cando://focus?start=pomodoro|stopwatch (home-screen widget, app-icon shortcut) starts a timer right away.
  const { start: startParam } = useLocalSearchParams<{ start?: string }>();
  useEffect(() => {
    if (startParam !== 'pomodoro' && startParam !== 'stopwatch') return;
    const store = useFocusStore.getState();
    if (store.status === 'idle') {
      store.setMode(startParam);
      useFocusStore.getState().start();
    }
    router.setParams({ start: undefined });
  }, [startParam]);

  useEffect(() => {
    if (focus.status !== 'running') return;
    const id = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(id);
  }, [focus.status]);

  const todayKey = format(new Date(), 'yyyy-MM-dd');
  const { data } = useDbQuery(
    async (d) => {
      const start = startOfDay(new Date()).getTime();
      return { summary: await getFocusSummary(d, start, start + 86400000), recent: await getRecentSessions(d, 8) };
    },
    [todayKey],
  );

  const elapsed = elapsedMs(focus, Math.max(now, focus.runStartedAt ?? 0));
  const isPomodoro = focus.mode === 'pomodoro';
  const total = phaseDurationMs(focus.phase);
  const shown = isPomodoro ? total - elapsed : elapsed;
  const progress = isPomodoro ? elapsed / total : (elapsed % 3600000) / 3600000;
  const ringColor = focus.phase === 'work' ? undefined : c.success;
  const longEvery = getPreference('focus').longEvery;

  const primary = () => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    if (focus.status === 'running') focus.pause();
    else focus.start();
  };

  return (
    <View style={styles.flex}>
      <ScrollView contentContainerStyle={styles.content}>
        <SegmentedControl segments={MODES} value={focus.mode} onChange={(m: FocusMode) => focus.setMode(m)} />
        {focus.status !== 'idle' ? <Text style={[typography.caption, styles.center, { color: c.textFaint }]}>Stop the timer to switch modes.</Text> : null}

        <View style={styles.ringWrap}>
          <ProgressRing
            progress={progress}
            size={260}
            stroke={14}
            color={ringColor}
            accessibilityLabel={`${PHASE_LABELS[focus.phase]}, ${clock(shown)} ${isPomodoro ? 'remaining' : 'elapsed'}`}
          >
            <Text style={[typography.overline, { color: focus.phase === 'work' ? c.primary : c.success }]}>
              {isPomodoro ? PHASE_LABELS[focus.phase] : 'Stopwatch'}
            </Text>
            <Text style={[styles.time, { color: c.text }]} accessibilityElementsHidden>
              {clock(shown)}
            </Text>
            {isPomodoro ? (
              <View style={styles.cycle}>
                {Array.from({ length: longEvery }, (_, i) => (
                  <View key={i} style={[styles.cycleDot, { backgroundColor: i < focus.cycleCount ? c.primary : c.fill }]} />
                ))}
              </View>
            ) : null}
          </ProgressRing>
        </View>

        <Pressable
          onPress={() => setPicking(true)}
          style={[styles.taskPick, { backgroundColor: c.surface, borderColor: c.border }]}
          accessibilityRole="button"
          accessibilityHint="Choose a task to focus on"
        >
          <Ionicons name={focus.taskId ? 'checkbox-outline' : 'add-circle-outline'} size={20} color={c.primary} />
          <Text style={[typography.body, styles.flex, { color: focus.taskId ? c.text : c.textMuted }]} numberOfLines={1}>
            {focus.taskTitle ?? 'Link a task (optional)'}
          </Text>
          {focus.taskId ? (
            <Pressable onPress={() => focus.setTask(null, null)} hitSlop={10} accessibilityLabel="Unlink task">
              <Ionicons name="close-circle" size={18} color={c.textFaint} />
            </Pressable>
          ) : (
            <Ionicons name="chevron-forward" size={16} color={c.textFaint} />
          )}
        </Pressable>

        <View style={styles.controls}>
          <RoundButton icon="stop" label="Stop" disabled={focus.status === 'idle'} onPress={() => void focus.stop(db)} />
          <Pressable
            onPress={primary}
            style={({ pressed }) => [styles.play, { backgroundColor: c.primary, shadowColor: c.primary }, pressed && styles.pressed]}
            accessibilityRole="button"
            accessibilityLabel={focus.status === 'running' ? 'Pause' : focus.status === 'paused' ? 'Resume' : 'Start'}
          >
            <Ionicons name={focus.status === 'running' ? 'pause' : 'play'} size={34} color={c.primaryText} />
          </Pressable>
          {isPomodoro ? (
            <RoundButton icon="play-skip-forward" label="Skip" onPress={() => void focus.skip(db)} />
          ) : (
            <RoundButton
              icon={ambientPlaying ? 'volume-high' : 'musical-notes-outline'}
              label="Sounds"
              active={ambientPlaying}
              onPress={() => setMixer(true)}
            />
          )}
        </View>

        {isPomodoro ? (
          <Pressable onPress={() => setMixer(true)} style={styles.soundLink} accessibilityRole="button">
            <Ionicons name={ambientPlaying ? 'volume-high' : 'musical-notes-outline'} size={18} color={c.primary} />
            <Text style={[typography.callout, { color: c.primary }]}>{ambientPlaying ? 'Ambient sound playing' : 'Ambient sounds'}</Text>
          </Pressable>
        ) : null}

        <View style={styles.stats}>
          <Stat label="Focused today" value={`${Math.round((data?.summary.focusSec ?? 0) / 60)}m`} />
          <Stat label="Pomodoros" value={String(data?.summary.pomodoros ?? 0)} />
          <Stat label="Sessions" value={String(data?.summary.sessions ?? 0)} />
        </View>

        {data && data.recent.length > 0 ? (
          <>
            <SectionHeader title="Recent sessions" />
            <Card>
              {data.recent.map((s, i) => (
                <ListItem
                  key={s.id}
                  title={s.taskTitle ?? (s.mode === 'pomodoro' ? 'Pomodoro' : 'Stopwatch')}
                  subtitle={format(s.startedAt, 'EEE HH:mm')}
                  icon={s.mode === 'pomodoro' ? 'timer-outline' : 'stopwatch-outline'}
                  value={`${Math.round(s.durationSec / 60)}m${s.completed || s.mode === 'stopwatch' ? '' : ' ·  partial'}`}
                  last={i === data.recent.length - 1}
                />
              ))}
            </Card>
          </>
        ) : null}
        <Text style={[typography.caption, styles.center, { color: c.textFaint }]}>
          The timer keeps counting while CanDo is in the background; a notification tells you when a phase ends.
        </Text>
      </ScrollView>

      <TaskPicker visible={picking} onClose={() => setPicking(false)} onPick={(id, title) => focus.setTask(id, title)} />
      <AmbientMixer visible={mixer} onClose={() => setMixer(false)} />
    </View>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  const theme = useTheme();
  return (
    <View style={[styles.stat, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border }]}>
      <Text style={[typography.title, { color: theme.colors.text }]}>{value}</Text>
      <Text style={[typography.caption, { color: theme.colors.textMuted }]}>{label}</Text>
    </View>
  );
}

function RoundButton({
  icon,
  label,
  onPress,
  disabled,
  active,
}: {
  icon: 'stop' | 'play-skip-forward' | 'volume-high' | 'musical-notes-outline';
  label: string;
  onPress: () => void;
  disabled?: boolean;
  active?: boolean;
}) {
  const theme = useTheme();
  const c = theme.colors;
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [styles.round, { backgroundColor: active ? c.primarySoft : c.fill }, (pressed || disabled) && styles.pressed]}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
    >
      <Ionicons name={icon} size={22} color={disabled ? c.textFaint : active ? c.primary : c.text} />
    </Pressable>
  );
}

function TaskPicker({ visible, onClose, onPick }: { visible: boolean; onClose: () => void; onPick: (id: string, title: string) => void }) {
  const theme = useTheme();
  const c = theme.colors;
  const [query, setQuery] = useState('');
  const { data } = useDbQuery(
    (db) =>
      visible
        ? queryTaskItems(
            db,
            "t.status = 0 AND t.deleted_at IS NULL AND t.title LIKE ? ESCAPE '\\'",
            [`%${query.replace(/[\\%_]/g, (m) => `\\${m}`)}%`],
            't.due_at IS NULL, t.due_at, t.priority DESC',
            40,
          )
        : Promise.resolve([]),
    [visible, query],
  );
  return (
    <Sheet visible={visible} title="Focus on…" onClose={onClose}>
      <View style={styles.pickerSearch}>
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder="Search open tasks"
          placeholderTextColor={c.textFaint}
          style={[typography.body, styles.searchInput, { color: c.text, backgroundColor: c.fill }]}
          accessibilityLabel="Search open tasks"
        />
      </View>
      <ScrollView style={styles.pickerList} keyboardShouldPersistTaps="handled">
        {(data ?? []).map((t, i, arr) => (
          <ListItem
            key={t.id}
            title={t.title}
            subtitle={t.listName}
            dot={theme.priority[t.priority]}
            last={i === arr.length - 1}
            onPress={() => {
              onPick(t.id, t.title);
              onClose();
            }}
          />
        ))}
        {data && data.length === 0 ? <Text style={[typography.callout, styles.center, styles.pad, { color: c.textMuted }]}>No open tasks match.</Text> : null}
      </ScrollView>
    </Sheet>
  );
}

function AmbientMixer({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const theme = useTheme();
  const c = theme.colors;
  const { playing, volumes, master, setVolume, setMaster, toggle, stopAll } = useAmbientStore();
  const anyOn = Object.values(volumes).some((v) => v > 0);
  return (
    <Sheet visible={visible} title="Ambient mixer" onClose={onClose} scroll>
      <View style={styles.mixer}>
        <Text style={[typography.callout, { color: c.textMuted }]}>
          Blend sounds to mask distractions. Drag a slider to add a layer, or press Play for rain.
        </Text>
        {AMBIENT_SOUNDS.map((s) => (
          <View key={s.id} style={styles.mixRow}>
            <View style={[styles.mixIcon, { backgroundColor: volumes[s.id] > 0 ? c.primarySoft : c.fill }]}>
              <Ionicons name={s.icon} size={18} color={volumes[s.id] > 0 ? c.primary : c.textMuted} />
            </View>
            <Text style={[typography.callout, styles.mixLabel, { color: c.text }]}>{s.label}</Text>
            <View style={styles.flex}>
              <Slider value={volumes[s.id]} onChange={(v) => setVolume(s.id, v)} accessibilityLabel={`${s.label} volume`} />
            </View>
          </View>
        ))}
        <View style={[styles.mixRow, styles.masterRow, { borderTopColor: c.border }]}>
          <Ionicons name="volume-medium-outline" size={20} color={c.text} />
          <Text style={[typography.bodyStrong, styles.mixLabel, { color: c.text }]}>Master</Text>
          <View style={styles.flex}>
            <Slider value={master} onChange={setMaster} accessibilityLabel="Master volume" />
          </View>
        </View>
        <View style={styles.mixButtons}>
          <Button label="Stop all" variant="outline" small onPress={stopAll} disabled={!anyOn && !playing} />
          <View style={styles.flex} />
          <Button label={playing ? 'Pause' : 'Play'} icon={playing ? 'pause' : 'play'} onPress={toggle} />
        </View>
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  center: { textAlign: 'center' },
  pad: { padding: spacing.lg },
  content: { padding: spacing.lg, gap: spacing.lg, paddingBottom: spacing.xxxl },
  ringWrap: { alignItems: 'center', marginVertical: spacing.sm },
  time: typography.timer,
  cycle: { flexDirection: 'row', gap: spacing.xs + spacing.xxs, marginTop: spacing.xs },
  cycleDot: { width: spacing.sm, height: spacing.sm, borderRadius: radius.pill },
  taskPick: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    minHeight: size.row,
    borderRadius: radius.lg,
    borderWidth: borderWidth.card,
  },
  controls: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.xxl },
  play: {
    width: size.play,
    height: size.play,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 5,
    shadowOpacity: 0.22,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
  },
  round: { width: size.fab, height: size.fab, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  pressed: { opacity: 0.6 },
  soundLink: { flexDirection: 'row', alignSelf: 'center', alignItems: 'center', gap: spacing.xs, padding: spacing.sm },
  stats: { flexDirection: 'row', gap: spacing.sm },
  stat: { flex: 1, borderRadius: radius.lg, borderWidth: borderWidth.card, padding: spacing.md, alignItems: 'center' },
  pickerSearch: { paddingHorizontal: spacing.lg, paddingBottom: spacing.sm },
  searchInput: { borderRadius: radius.md, paddingHorizontal: spacing.md, minHeight: size.tap },
  pickerList: { maxHeight: 420 },
  mixer: { paddingHorizontal: spacing.xl, gap: spacing.md, paddingBottom: spacing.lg },
  mixRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: size.tap },
  mixIcon: { width: size.tile, height: size.tile, borderRadius: radius.sm, alignItems: 'center', justifyContent: 'center' },
  mixLabel: { width: 92 },
  masterRow: { borderTopWidth: borderWidth.hairline, paddingTop: spacing.md },
  mixButtons: { flexDirection: 'row', alignItems: 'center' },
});
