import { format } from 'date-fns';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Chip } from '@/components/Chip';
import { Button } from '@/components/ui/Button';
import { useDateTimePicker } from '@/components/ui/DateTimePicker';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { Sheet } from '@/components/ui/Sheet';
import { buildRRule, describeRRule, nextOccurrence, parseRRule, type Frequency, type Weekday } from '@/features/tasks/recurrence';
import { radius, spacing, typography } from '@/theme/tokens';
import { useTheme } from '@/theme/useTheme';

const FREQS: readonly { value: Frequency; label: string }[] = [
  { value: 'DAILY', label: 'Day' },
  { value: 'WEEKLY', label: 'Week' },
  { value: 'MONTHLY', label: 'Month' },
  { value: 'YEARLY', label: 'Year' },
];
const DAYS: readonly { day: Weekday; label: string }[] = [
  { day: 'MO', label: 'M' },
  { day: 'TU', label: 'T' },
  { day: 'WE', label: 'W' },
  { day: 'TH', label: 'T' },
  { day: 'FR', label: 'F' },
  { day: 'SA', label: 'S' },
  { day: 'SU', label: 'S' },
];
type EndKind = 'never' | 'until' | 'count';
const ENDS: readonly { value: EndKind; label: string }[] = [
  { value: 'never', label: 'Never' },
  { value: 'until', label: 'On date' },
  { value: 'count', label: 'After N' },
];

interface Props {
  visible: boolean;
  rrule: string | null;
  /** Anchor for the "next dates" preview (task due date or today). */
  anchor: number;
  onClose: () => void;
  onSave: (rrule: string) => void;
}

/** Custom repeat rule: every N days/weeks/months/years, weekdays, and an end (date or count). */
export function RepeatEditor({ visible, rrule, anchor, onClose, onSave }: Props) {
  const theme = useTheme();
  const c = theme.colors;
  const picker = useDateTimePicker();
  const initial = rrule ? parseRRule(rrule) : null;
  const [freq, setFreq] = useState<Frequency>(initial?.freq ?? 'WEEKLY');
  const [interval, setInterval] = useState(initial?.interval ?? 1);
  const [byDay, setByDay] = useState<Weekday[]>(initial?.byDay ?? []);
  const [end, setEnd] = useState<EndKind>(initial?.count ? 'count' : initial?.until ? 'until' : 'never');
  const [until, setUntil] = useState<Date>(initial?.until ?? new Date(anchor + 90 * 86400000));
  const [count, setCount] = useState(initial?.count ?? 10);

  const rule = buildRRule({
    freq,
    interval,
    byDay: freq === 'WEEKLY' ? byDay : [],
    count: end === 'count' ? count : null,
    until: end === 'until' ? until : null,
  });

  // Preview the next few dates (COUNT shown as a cap).
  const preview: number[] = [];
  let cursor = new Date(anchor);
  for (let i = 0; i < (end === 'count' ? Math.min(count, 4) : 4) - 1; i += 1) {
    const next = nextOccurrence(rule, cursor);
    if (!next) break;
    preview.push(next.getTime());
    cursor = next;
  }

  const toggleDay = (d: Weekday) => setByDay((cur) => (cur.includes(d) ? cur.filter((x) => x !== d) : [...cur, d]));
  const unit = { DAILY: 'day', WEEKLY: 'week', MONTHLY: 'month', YEARLY: 'year' }[freq];

  return (
    <Sheet visible={visible} title="Custom repeat" onClose={onClose} scroll>
      <View style={styles.body}>
        <Text style={[typography.overline, { color: c.textMuted }]}>Repeat every</Text>
        <View style={styles.row}>
          <Stepper value={interval} onChange={setInterval} min={1} max={99} />
          <Text style={[typography.body, { color: c.text }]}>{interval === 1 ? unit : `${unit}s`}</Text>
        </View>
        <SegmentedControl segments={FREQS} value={freq} onChange={setFreq} />

        {freq === 'WEEKLY' ? (
          <>
            <Text style={[typography.overline, { color: c.textMuted }]}>On (none = same weekday as the due date)</Text>
            <View style={styles.row}>
              {DAYS.map((d) => {
                const on = byDay.includes(d.day);
                return (
                  <Pressable
                    key={d.day}
                    onPress={() => toggleDay(d.day)}
                    style={[styles.day, { backgroundColor: on ? c.primary : c.fill }]}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: on }}
                    accessibilityLabel={d.day}
                  >
                    <Text style={[typography.bodyStrong, { color: on ? c.primaryText : c.textMuted }]}>{d.label}</Text>
                  </Pressable>
                );
              })}
            </View>
          </>
        ) : null}

        <Text style={[typography.overline, { color: c.textMuted }]}>Ends</Text>
        <SegmentedControl segments={ENDS} value={end} onChange={setEnd} />
        {end === 'until' ? (
          <Chip
            label={format(until, 'EEE, MMM d, yyyy')}
            icon="calendar-outline"
            onPress={() => picker.open({ value: until, mode: 'date', title: 'Repeat until', minimumDate: new Date(anchor), onPick: (d) => setUntil(d) })}
          />
        ) : null}
        {end === 'count' ? (
          <View style={styles.row}>
            <Stepper value={count} onChange={setCount} min={1} max={999} />
            <Text style={[typography.body, { color: c.text }]}>{count === 1 ? 'time' : 'times'} in total</Text>
          </View>
        ) : null}

        <View style={[styles.summary, { backgroundColor: c.primarySoft }]}>
          <Text style={[typography.bodyStrong, { color: c.text }]}>{describeRRule(rule)}</Text>
          <Text style={[typography.caption, { color: c.textMuted }]}>Next: {[anchor, ...preview].map((t) => format(t, 'EEE MMM d')).join(' · ')}</Text>
        </View>
        <Button label="Save repeat" icon="checkmark" onPress={() => onSave(rule)} />
      </View>
      {picker.element}
    </Sheet>
  );
}

function Stepper({ value, onChange, min, max }: { value: number; onChange: (n: number) => void; min: number; max: number }) {
  const theme = useTheme();
  const c = theme.colors;
  return (
    <View style={[styles.stepper, { backgroundColor: c.fill }]}>
      <Pressable onPress={() => onChange(Math.max(min, value - 1))} hitSlop={8} style={styles.stepBtn} accessibilityLabel="Decrease">
        <Text style={[typography.headline, { color: c.primary }]}>−</Text>
      </Pressable>
      <Text style={[typography.headline, styles.stepValue, { color: c.text }]}>{value}</Text>
      <Pressable onPress={() => onChange(Math.min(max, value + 1))} hitSlop={8} style={styles.stepBtn} accessibilityLabel="Increase">
        <Text style={[typography.headline, { color: c.primary }]}>+</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  body: { paddingHorizontal: spacing.lg, gap: spacing.md, paddingBottom: spacing.lg },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, flexWrap: 'wrap' },
  day: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  summary: { borderRadius: radius.md, padding: spacing.md, gap: spacing.xs },
  stepper: { flexDirection: 'row', alignItems: 'center', borderRadius: radius.pill, paddingHorizontal: spacing.sm },
  stepBtn: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
  stepValue: { minWidth: 34, textAlign: 'center' },
});
