import { Ionicons } from '@expo/vector-icons';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Chip } from '@/components/Chip';
import { Button } from '@/components/ui/Button';
import { TextField } from '@/components/ui/TextField';
import { useDbQuery } from '@/hooks/useDbQuery';
import { useMutation } from '@/hooks/useMutation';
import { createHabit, getHabitDetail, habitDays, updateHabit, type HabitInput, type HabitSummary } from '@/features/habits/habitRepository';
import { requestNotificationPermission } from '@/features/reminders/notifications';
import type { Weekday } from '@/features/tasks/recurrence';
import { alpha, readableOn } from '@/theme/color';
import { radius, spacing, SWATCHES, typography } from '@/theme/tokens';
import { useTheme } from '@/theme/useTheme';

const ICONS = [
  'leaf-outline',
  'water-outline',
  'barbell-outline',
  'walk-outline',
  'book-outline',
  'bed-outline',
  'nutrition-outline',
  'heart-outline',
  'musical-notes-outline',
  'code-slash-outline',
  'language-outline',
  'cash-outline',
  'happy-outline',
  'flower-outline',
  'bicycle-outline',
  'cafe-outline',
] as const;
const DAYS: { key: Weekday; label: string }[] = [
  { key: 'MO', label: 'M' },
  { key: 'TU', label: 'T' },
  { key: 'WE', label: 'W' },
  { key: 'TH', label: 'T' },
  { key: 'FR', label: 'F' },
  { key: 'SA', label: 'S' },
  { key: 'SU', label: 'S' },
];
const TIME_RE = /^([01]?\d|2[0-3]):([0-5]\d)$/;

export default function HabitFormScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { data, loading } = useDbQuery((db) => (id ? getHabitDetail(db, id) : Promise.resolve(null)), [id ?? null]);
  if (id && (loading || !data)) return null;
  return <HabitForm key={id ?? 'new'} existing={data?.summary ?? null} />;
}

function HabitForm({ existing }: { existing: HabitSummary | null }) {
  const theme = useTheme();
  const c = theme.colors;
  const mutate = useMutation();
  const [name, setName] = useState(existing?.name ?? '');
  const [icon, setIcon] = useState<string>(existing?.icon ?? ICONS[0]);
  const [color, setColor] = useState<string>(existing?.color ?? SWATCHES[0]);
  const [days, setDays] = useState<Weekday[]>(existing ? habitDays(existing.rrule) : []);
  const [goal, setGoal] = useState(existing?.goalPerDay ?? 1);
  const [unit, setUnit] = useState(existing?.unit ?? '');
  const [reminder, setReminder] = useState(existing?.reminderTime ?? '');
  const reminderValid = reminder.trim() === '' || TIME_RE.test(reminder.trim());

  const toggleDay = (d: Weekday) =>
    setDays((cur) => {
      const base = cur.length === 0 ? DAYS.map((x) => x.key) : cur;
      const next = base.includes(d) ? base.filter((x) => x !== d) : [...base, d];
      if (next.length === 0) return cur; // keep at least one day
      return next.length === 7 ? [] : next;
    });

  const save = async () => {
    const time = reminder.trim();
    const normalised = TIME_RE.test(time) ? time.replace(/^(\d):/, '0$1:') : null;
    const input: HabitInput = { name: name.trim(), icon, color, days, goalPerDay: goal, unit: unit.trim() || null, reminderTime: normalised };
    if (normalised) await requestNotificationPermission();
    const ok = await mutate(async (db) => {
      if (existing) await updateHabit(db, existing.id, input);
      else await createHabit(db, input);
      return true;
    });
    if (ok && router.canGoBack()) router.back();
  };

  return (
    <>
      <Stack.Screen options={{ title: existing ? 'Edit habit' : 'New habit' }} />
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <TextField label="Name" value={name} onChangeText={setName} placeholder="e.g. Drink water, Read 20 pages" autoFocus={!existing} maxLength={60} />

        <Text style={[typography.overline, { color: c.textMuted }]}>Icon</Text>
        <View style={styles.wrap}>
          {ICONS.map((i) => (
            <Pressable
              key={i}
              onPress={() => setIcon(i)}
              style={[styles.iconCell, { backgroundColor: icon === i ? alpha(color, 0.18) : c.fill, borderColor: icon === i ? color : 'transparent' }]}
              accessibilityLabel={i.replace('-outline', '')}
              accessibilityState={{ selected: icon === i }}
            >
              <Ionicons name={i} size={22} color={icon === i ? color : c.textMuted} />
            </Pressable>
          ))}
        </View>

        <Text style={[typography.overline, { color: c.textMuted }]}>Colour</Text>
        <View style={styles.wrap}>
          {SWATCHES.map((s) => (
            <Pressable
              key={s}
              onPress={() => setColor(s)}
              style={[styles.swatch, { backgroundColor: s, borderColor: color === s ? c.text : 'transparent' }]}
              accessibilityLabel={`Colour ${s}`}
              accessibilityState={{ selected: color === s }}
            />
          ))}
        </View>

        <Text style={[typography.overline, { color: c.textMuted }]}>Repeat</Text>
        <View style={styles.wrap}>
          <Chip label="Every day" selected={days.length === 0 || days.length === 7} onPress={() => setDays([])} />
          <Chip
            label="Weekdays"
            selected={days.length === 5 && !days.includes('SA') && !days.includes('SU')}
            onPress={() => setDays(['MO', 'TU', 'WE', 'TH', 'FR'])}
          />
        </View>
        <View style={styles.days}>
          {DAYS.map((d) => {
            const on = days.length === 0 || days.includes(d.key);
            return (
              <Pressable
                key={d.key}
                onPress={() => toggleDay(d.key)}
                style={[styles.day, { backgroundColor: on ? color : c.fill }]}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: on }}
                accessibilityLabel={d.key}
              >
                <Text style={[typography.bodyStrong, { color: on ? readableOn(color) : c.textMuted }]}>{d.label}</Text>
              </Pressable>
            );
          })}
        </View>

        <Text style={[typography.overline, { color: c.textMuted }]}>Daily goal</Text>
        <View style={styles.goalRow}>
          <Pressable
            onPress={() => setGoal((g) => Math.max(1, g - 1))}
            style={[styles.stepper, { backgroundColor: c.fill }]}
            accessibilityLabel="Decrease goal"
          >
            <Ionicons name="remove" size={20} color={c.text} />
          </Pressable>
          <Text style={[typography.title, styles.goal, { color: c.text }]}>{goal}</Text>
          <Pressable
            onPress={() => setGoal((g) => Math.min(50, g + 1))}
            style={[styles.stepper, { backgroundColor: c.fill }]}
            accessibilityLabel="Increase goal"
          >
            <Ionicons name="add" size={20} color={c.text} />
          </Pressable>
          <View style={styles.flex}>
            <TextField value={unit} onChangeText={setUnit} placeholder="unit (glasses, pages…)" maxLength={20} />
          </View>
        </View>

        <TextField
          label="Reminder"
          value={reminder}
          onChangeText={setReminder}
          placeholder="HH:mm, e.g. 08:30 (optional)"
          keyboardType="numbers-and-punctuation"
          error={reminderValid ? null : 'Use 24-hour time like 07:45'}
          hint="A daily notification on the days this habit is due."
          maxLength={5}
        />

        <Button label={existing ? 'Save changes' : 'Create habit'} icon="checkmark" onPress={() => void save()} disabled={!name.trim() || !reminderValid} />
      </ScrollView>
    </>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { padding: spacing.lg, gap: spacing.md, paddingBottom: spacing.xxxl },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  iconCell: { width: 46, height: 46, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center', borderWidth: 2 },
  swatch: { width: 34, height: 34, borderRadius: 17, borderWidth: 3 },
  days: { flexDirection: 'row', justifyContent: 'space-between' },
  day: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center' },
  goalRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  stepper: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  goal: { minWidth: 36, textAlign: 'center' },
});
