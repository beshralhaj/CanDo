import { format, startOfDay } from 'date-fns';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Chip } from '@/components/Chip';
import { Button } from '@/components/ui/Button';
import { ListItem } from '@/components/ui/ListItem';
import { Card } from '@/components/ui/Card';
import { TextField } from '@/components/ui/TextField';
import { ThemedSwitch } from '@/components/ui/ThemedSwitch';
import { useDbQuery } from '@/hooks/useDbQuery';
import { useMutation } from '@/hooks/useMutation';
import { deleteCountdown, getCountdown, remaining, saveCountdown, type Countdown } from '@/features/countdowns/countdownRepository';
import { useDateTimePicker } from '@/components/ui/DateTimePicker';
import { parseWhen } from '@/features/ai/actions';
import { spacing, SWATCHES, typography } from '@/theme/tokens';
import { useTheme } from '@/theme/useTheme';

const QUICK = ['tomorrow', 'next friday', 'in 2 weeks', 'next month', 'dec 25'];

export default function CountdownFormScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { data, loading } = useDbQuery((db) => (id ? getCountdown(db, id) : Promise.resolve(null)), [id ?? null]);
  if (id && (loading || !data)) return null;
  return <CountdownForm key={id ?? 'new'} existing={data ?? null} />;
}

function CountdownForm({ existing }: { existing: Countdown | null }) {
  const theme = useTheme();
  const c = theme.colors;
  const mutate = useMutation();
  const picker = useDateTimePicker();
  const [title, setTitle] = useState(existing?.title ?? '');
  const [when, setWhen] = useState(existing ? format(existing.targetAt, existing.isAllDay ? 'yyyy-MM-dd' : "yyyy-MM-dd'T'HH:mm") : '');
  const [yearly, setYearly] = useState(existing?.rrule === 'FREQ=YEARLY');
  const [pinned, setPinned] = useState(existing?.pinned ?? true);
  const [color, setColor] = useState<string>(existing?.color ?? SWATCHES[0]);
  const parsed = parseWhen(when.trim() || null);
  const preview = parsed ? remaining(parsed.allDay ? startOfDay(parsed.at).getTime() : parsed.at, parsed.allDay) : null;

  const save = async () => {
    if (!parsed) return;
    const ok = await mutate(async (db) => {
      await saveCountdown(db, existing?.id ?? null, { title: title.trim(), targetAt: parsed.at, isAllDay: parsed.allDay, yearly, color, pinned });
      return true;
    });
    if (ok && router.canGoBack()) router.back();
  };

  const remove = () =>
    Alert.alert('Delete countdown?', existing?.title, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () =>
          void mutate((db) => deleteCountdown(db, existing?.id ?? '')).then(() => {
            if (router.canGoBack()) router.back();
          }),
      },
    ]);

  return (
    <>
      <Stack.Screen options={{ title: existing ? 'Edit countdown' : 'New countdown' }} />
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <TextField label="Title" value={title} onChangeText={setTitle} placeholder="e.g. Final exams, Trip to Lisbon" autoFocus={!existing} maxLength={60} />
        <TextField
          label="Date"
          value={when}
          onChangeText={setWhen}
          placeholder="e.g. 2027-06-14, next friday 6pm, dec 25"
          autoCapitalize="none"
          error={when.trim() && !parsed ? 'Couldn’t read that date — try “2027-06-14” or “june 14”.' : null}
          hint={
            parsed
              ? `${format(parsed.at, parsed.allDay ? 'EEEE, MMMM d, yyyy' : 'EEEE, MMMM d, yyyy · HH:mm')} — ${preview?.label ?? ''}`
              : 'Type a date in plain words or YYYY-MM-DD.'
          }
        />
        <View style={styles.wrap}>
          <Chip
            label="Pick date"
            icon="calendar-outline"
            small
            onPress={() =>
              picker.open({
                value: parsed ? new Date(parsed.at) : new Date(),
                mode: 'date',
                title: 'Countdown date',
                onPick: (d) => setWhen(format(d, 'yyyy-MM-dd')),
              })
            }
          />
          <Chip
            label="With time"
            icon="time-outline"
            small
            onPress={() =>
              picker.open({
                value: parsed ? new Date(parsed.at) : new Date(),
                mode: 'datetime',
                title: 'Countdown date & time',
                onPick: (d) => setWhen(format(d, "yyyy-MM-dd'T'HH:mm")),
              })
            }
          />
          {QUICK.map((q) => (
            <Chip key={q} label={q} small onPress={() => setWhen(q)} />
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
        <Card>
          <ListItem
            title="Repeat every year"
            subtitle="Birthdays and anniversaries"
            icon="repeat"
            right={<ThemedSwitch value={yearly} onValueChange={setYearly} accessibilityLabel="Repeat every year" />}
          />
          <ListItem
            title="Pin to Today"
            icon="pin-outline"
            last
            right={<ThemedSwitch value={pinned} onValueChange={setPinned} accessibilityLabel="Pin to Today" />}
          />
        </Card>
        <Button label={existing ? 'Save changes' : 'Create countdown'} icon="checkmark" onPress={() => void save()} disabled={!title.trim() || !parsed} />
        {existing ? <Button label="Delete" variant="ghost" onPress={remove} /> : null}
      </ScrollView>
      {picker.element}
    </>
  );
}

const styles = StyleSheet.create({
  content: { padding: spacing.lg, gap: spacing.md, paddingBottom: spacing.xxxl },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  swatch: { width: 34, height: 34, borderRadius: 17, borderWidth: 3 },
});
