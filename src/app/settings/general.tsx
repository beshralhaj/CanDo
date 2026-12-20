import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import { Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { ListPickerModal } from '@/components/ListPickerModal';
import { Card } from '@/components/ui/Card';
import { ListItem } from '@/components/ui/ListItem';
import { SectionHeader } from '@/components/ui/SectionHeader';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { TextField } from '@/components/ui/TextField';
import { ThemedSwitch } from '@/components/ui/ThemedSwitch';
import { useDbQuery } from '@/hooks/useDbQuery';
import { usePreference } from '@/hooks/usePreference';
import { getLists } from '@/features/lists/listRepository';
import { hasNotificationPermission, isExpoGo, requestNotificationPermission } from '@/features/reminders/notifications';
import { invalidateData } from '@/stores/dataStore';
import { borderWidth, radius, size, spacing, typography } from '@/theme/tokens';
import { useTheme } from '@/theme/useTheme';

const TIME_RE = /^([01]?\d|2[0-3]):([0-5]\d)$/;
const REMINDER_OPTIONS = [
  { value: 'off', label: 'Off' },
  { value: '0', label: 'At time' },
  { value: '10', label: '10 min' },
  { value: '30', label: '30 min' },
  { value: '60', label: '1 hour' },
] as const;

function Stepper({
  label,
  value,
  unit,
  min,
  max,
  onChange,
}: {
  label: string;
  value: number;
  unit: string;
  min: number;
  max: number;
  onChange: (v: number) => void;
}) {
  const theme = useTheme();
  const c = theme.colors;
  return (
    <View style={[styles.stepRow, { borderBottomColor: c.border }]}>
      <Text style={[typography.body, styles.flex, { color: c.text }]}>{label}</Text>
      <Pressable
        onPress={() => onChange(Math.max(min, value - 1))}
        style={[styles.stepBtn, { backgroundColor: c.fill }]}
        accessibilityLabel={`Decrease ${label}`}
      >
        <Ionicons name="remove" size={18} color={c.text} />
      </Pressable>
      <Text style={[typography.bodyStrong, styles.stepValue, { color: c.text }]}>
        {value} {unit}
      </Text>
      <Pressable
        onPress={() => onChange(Math.min(max, value + 1))}
        style={[styles.stepBtn, { backgroundColor: c.fill }]}
        accessibilityLabel={`Increase ${label}`}
      >
        <Ionicons name="add" size={18} color={c.text} />
      </Pressable>
    </View>
  );
}

export default function GeneralSettingsScreen() {
  const theme = useTheme();
  const c = theme.colors;
  const [defaultListId, setDefaultListId] = usePreference('defaultListId');
  const [weekStartsOn, setWeekStartsOn] = usePreference('weekStartsOn');
  const [showCompleted, setShowCompleted] = usePreference('showCompleted');
  const [undoSeconds, setUndoSeconds] = usePreference('undoSeconds');
  const [focus, setFocus] = usePreference('focus');
  const [workHours, setWorkHours] = usePreference('workHours');
  const [defaultReminder, setDefaultReminder] = usePreference('defaultReminderMin');
  const [hoursDraft, setHoursDraft] = useState(workHours);
  const [picking, setPicking] = useState(false);
  const { data: lists } = useDbQuery((db) => getLists(db), []);
  const { data: permitted, refetch } = useDbQuery(() => hasNotificationPermission(), []);
  const defaultList = lists?.find((l) => l.id === defaultListId);

  const commitHours = (next: typeof hoursDraft) => {
    setHoursDraft(next);
    if (TIME_RE.test(next.start) && TIME_RE.test(next.end) && next.start < next.end) setWorkHours(next);
  };

  return (
    <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <SectionHeader title="Tasks" />
      <Card>
        <ListItem
          title="Default list"
          subtitle="Where quick-added tasks go"
          icon="file-tray-outline"
          value={defaultList?.name ?? 'Inbox'}
          chevron
          onPress={() => setPicking(true)}
        />
        <ListItem
          title="Show completed tasks"
          icon="checkmark-done-outline"
          right={
            <ThemedSwitch
              value={showCompleted}
              onValueChange={(v) => {
                setShowCompleted(v);
                invalidateData();
              }}
              accessibilityLabel="Show completed tasks"
            />
          }
        />
        <View style={styles.inner}>
          <Stepper label="Undo window" value={undoSeconds} unit="s" min={2} max={15} onChange={setUndoSeconds} />
        </View>
        <View style={styles.segmentRow}>
          <Text style={[typography.body, { color: c.text }]}>Week starts on</Text>
          <View style={styles.segment}>
            <SegmentedControl
              segments={[
                { value: '1', label: 'Monday' },
                { value: '0', label: 'Sunday' },
              ]}
              value={String(weekStartsOn) as '0' | '1'}
              onChange={(v) => setWeekStartsOn(v === '0' ? 0 : 1)}
            />
          </View>
        </View>
      </Card>

      <SectionHeader title="Reminders" />
      <Card>
        <ListItem
          title="Notifications"
          subtitle={permitted ? 'Allowed' : 'Not allowed yet — tap to enable'}
          icon="notifications-outline"
          tint={permitted ? c.success : c.warning}
          onPress={() =>
            void requestNotificationPermission().then((ok) => {
              if (!ok) void Linking.openSettings();
              refetch();
              invalidateData();
            })
          }
        />
        <View style={styles.segmentCol}>
          <Text style={[typography.body, { color: c.text }]}>Default reminder for timed tasks</Text>
          <SegmentedControl
            segments={REMINDER_OPTIONS}
            value={defaultReminder === null ? 'off' : (String(defaultReminder) as (typeof REMINDER_OPTIONS)[number]['value'])}
            onChange={(v) => {
              setDefaultReminder(v === 'off' ? null : Number(v));
              invalidateData();
            }}
          />
          <Text style={[typography.caption, { color: c.textFaint }]}>Used when a task has a time but no reminder of its own.</Text>
        </View>
      </Card>
      {isExpoGo ? (
        <View style={[styles.note, { backgroundColor: c.fill }]}>
          <Ionicons name="information-circle-outline" size={16} color={c.textMuted} />
          <Text style={[typography.caption, styles.flex, { color: c.textMuted }]}>
            In Expo Go, local reminders work but may be delayed by battery optimisation and can’t use exact alarms. Install the APK build for reliable on-time
            reminders.
          </Text>
        </View>
      ) : null}

      <SectionHeader title="Focus timer" />
      <Card>
        <View style={styles.inner}>
          <Stepper label="Focus" value={focus.work} unit="min" min={5} max={120} onChange={(v) => setFocus({ ...focus, work: v })} />
          <Stepper label="Short break" value={focus.shortBreak} unit="min" min={1} max={30} onChange={(v) => setFocus({ ...focus, shortBreak: v })} />
          <Stepper label="Long break" value={focus.longBreak} unit="min" min={5} max={60} onChange={(v) => setFocus({ ...focus, longBreak: v })} />
          <Stepper label="Long break every" value={focus.longEvery} unit="" min={2} max={8} onChange={(v) => setFocus({ ...focus, longEvery: v })} />
        </View>
        <ListItem
          title="Auto-start breaks"
          icon="play-forward-outline"
          last
          right={
            <ThemedSwitch
              value={focus.autoStartBreaks}
              onValueChange={(v) => setFocus({ ...focus, autoStartBreaks: v })}
              accessibilityLabel="Auto-start breaks"
            />
          }
        />
      </Card>

      <SectionHeader title="Working hours (Kova scheduling)" />
      <View style={styles.hours}>
        <View style={styles.flex}>
          <TextField
            label="Start"
            value={hoursDraft.start}
            onChangeText={(t) => commitHours({ ...hoursDraft, start: t })}
            placeholder="09:00"
            maxLength={5}
            keyboardType="numbers-and-punctuation"
            error={TIME_RE.test(hoursDraft.start) ? null : 'HH:mm'}
          />
        </View>
        <View style={styles.flex}>
          <TextField
            label="End"
            value={hoursDraft.end}
            onChangeText={(t) => commitHours({ ...hoursDraft, end: t })}
            placeholder="18:00"
            maxLength={5}
            keyboardType="numbers-and-punctuation"
            error={!TIME_RE.test(hoursDraft.end) ? 'HH:mm' : hoursDraft.start >= hoursDraft.end && TIME_RE.test(hoursDraft.start) ? 'After start' : null}
          />
        </View>
      </View>

      <ListPickerModal
        visible={picking}
        lists={lists ?? []}
        selectedId={defaultListId}
        title="Default list"
        onClose={() => setPicking(false)}
        onSelect={(l) => {
          setDefaultListId(l.id);
          setPicking(false);
        }}
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { padding: spacing.lg, gap: spacing.md, paddingBottom: spacing.xxxl },
  inner: { paddingHorizontal: spacing.lg },
  stepRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: size.fab, borderBottomWidth: borderWidth.hairline },
  stepBtn: { width: size.controlSmall, height: size.controlSmall, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  stepValue: { minWidth: 64, textAlign: 'center' },
  segmentRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: spacing.lg, gap: spacing.md },
  segment: { width: 190 },
  segmentCol: { padding: spacing.lg, gap: spacing.sm },
  note: { flexDirection: 'row', gap: spacing.sm, padding: spacing.md, borderRadius: radius.md },
  hours: { flexDirection: 'row', gap: spacing.md },
});
