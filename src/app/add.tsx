import { Ionicons } from '@expo/vector-icons';
import { format } from 'date-fns';
import { router, useLocalSearchParams } from 'expo-router';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Chip } from '@/components/Chip';
import { previewTokens, QuickAddBar, TokenChips } from '@/components/QuickAddBar';
import { useDateTimePicker } from '@/components/ui/DateTimePicker';
import { getPreference } from '@/db/preferences';
import { useDbQuery } from '@/hooks/useDbQuery';
import { useMutation } from '@/hooks/useMutation';
import { getList } from '@/features/lists/listRepository';
import { parseTaskInput } from '@/features/tasks/nlp/parseTaskInput';
import { createTaskFromText } from '@/features/tasks/taskRepository';
import { borderWidth, radius, spacing, typography } from '@/theme/tokens';
import { useTheme } from '@/theme/useTheme';

/** Typing shortcuts, explained in words (the symbols are optional — plain words work too). */
const SHORTCUTS: [string, string][] = [
  ['#school', 'adds the tag “school”'],
  ['~home', 'puts it in your “home” list'],
  ['!high, !med, !low', 'sets the priority'],
  ['every monday', 'makes it repeat'],
  ['for 30 min · 3 pomodoros', 'sets how long it takes'],
];

const EXAMPLES = [
  'Submit essay tomorrow at 5pm #school !high',
  'Gym every mon, wed and fri 7am #health',
  'Pay rent on the 1st every month ~home',
  'Deep work today 2pm for 90 min 3 pomodoros',
];

/**
 * Quick-add modal.
 * Deep links: cando://add · cando://add?text=Buy%20milk%20tomorrow (pre-filled, one tap to add)
 * In-app params: due (epoch ms), allDay ('1'/'0'), listId — used by the calendar and list screens.
 */
export default function QuickAddScreen() {
  const theme = useTheme();
  const c = theme.colors;
  const mutate = useMutation();
  const picker = useDateTimePicker();
  const params = useLocalSearchParams<{ text?: string; due?: string; allDay?: string; listId?: string }>();
  const due = params.due && Number.isFinite(Number(params.due)) ? Number(params.due) : null;
  const allDay = params.allDay !== '0';
  const listId = params.listId ?? getPreference('defaultListId');
  const { data: list } = useDbQuery((db) => getList(db, listId), [listId]);

  const create = async (value: string) => {
    const id = await mutate((db) => createTaskFromText(db, value, { listId, defaults: due !== null ? { dueAt: due, isAllDay: allDay } : undefined }));
    if (id) {
      if (router.canGoBack()) router.back();
      else router.replace('/');
    }
  };

  const context = [list?.name ? `In ${list.name}` : null, due !== null ? `Due ${format(due, allDay ? 'EEE, MMM d' : 'EEE, MMM d · HH:mm')}` : null].filter(
    Boolean,
  );

  return (
    <ScrollView style={{ backgroundColor: c.background }} contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
      <QuickAddBar key={params.text ?? ''} autoFocus initialText={params.text} onSubmit={create} placeholder="What do you need to do?" />
      <View style={styles.pickRow}>
        <Chip
          label="Date"
          selected={due !== null && allDay}
          onPress={() =>
            picker.open({
              value: due !== null ? new Date(due) : new Date(),
              mode: 'date',
              title: 'Due date',
              onPick: (d) => router.setParams({ due: String(d.getTime()), allDay: '1' }),
            })
          }
        />
        <Chip
          label="Date & time"
          selected={due !== null && !allDay}
          onPress={() =>
            picker.open({
              value: due !== null ? new Date(due) : new Date(),
              mode: 'datetime',
              title: 'Due date & time',
              onPick: (d) => router.setParams({ due: String(d.getTime()), allDay: '0' }),
            })
          }
        />
        {due !== null ? <Chip label="Clear date" onPress={() => router.setParams({ due: '', allDay: '1' })} /> : null}
      </View>
      {context.length > 0 ? (
        <View style={styles.contextRow}>
          <Ionicons name="information-circle-outline" size={16} color={c.textMuted} />
          <Text style={[typography.caption, { color: c.textMuted }]}>{context.join(' · ')} — words you type override these.</Text>
        </View>
      ) : null}
      <Text style={[typography.overline, { color: c.textMuted }]}>Try</Text>
      <View style={styles.examples}>
        {EXAMPLES.map((ex) => (
          <Pressable
            key={ex}
            onPress={() => router.setParams({ text: ex })}
            style={({ pressed }) => [styles.example, { backgroundColor: pressed ? c.fill : c.surface, borderColor: c.border }]}
            accessibilityRole="button"
            accessibilityHint="Fills the input with this example"
          >
            <Text style={[typography.callout, { color: c.text }]}>{parseTaskInput(ex).title}</Text>
            <View style={styles.exampleChips}>
              <TokenChips tokens={previewTokens(parseTaskInput(ex))} />
            </View>
          </Pressable>
        ))}
      </View>
      <Text style={[typography.overline, { color: c.textMuted }]}>Shortcuts you can type</Text>
      <View style={[styles.shortcuts, { backgroundColor: c.surface, borderColor: c.border }]}>
        {SHORTCUTS.map(([code, meaning]) => (
          <View key={code} style={styles.shortcutRow}>
            <Text style={[typography.callout, styles.shortcutCode, { color: c.primary }]}>{code}</Text>
            <Text style={[typography.caption, styles.shortcutMeaning, { color: c.textMuted }]}>{meaning}</Text>
          </View>
        ))}
      </View>
      {picker.element}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  pickRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  container: { padding: spacing.lg, gap: spacing.lg },
  contextRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  examples: { gap: spacing.sm },
  example: { borderWidth: borderWidth.card, borderRadius: radius.md, padding: spacing.md, gap: spacing.sm },
  exampleChips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs + spacing.xxs },
  shortcuts: { borderWidth: borderWidth.card, borderRadius: radius.md, padding: spacing.md, gap: spacing.sm },
  shortcutRow: { flexDirection: 'row', alignItems: 'baseline', gap: spacing.md },
  shortcutCode: { fontWeight: '700', minWidth: 120 },
  shortcutMeaning: { flex: 1 },
});
