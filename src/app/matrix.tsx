import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { router, Stack } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Checkbox } from '@/components/Checkbox';
import { Chip } from '@/components/Chip';
import { Button } from '@/components/ui/Button';
import { IconButton } from '@/components/ui/IconButton';
import { Sheet } from '@/components/ui/Sheet';
import { TextField } from '@/components/ui/TextField';
import { useDbQuery } from '@/hooks/useDbQuery';
import { useMutation } from '@/hooks/useMutation';
import { describeFilter, DUE_PRESETS, sameDue, type TaskFilter } from '@/features/filters/filters';
import { getLists, type TaskList } from '@/features/lists/listRepository';
import { DEFAULT_QUADRANTS, getMatrix, saveMatrixQuadrants, type MatrixView, type Quadrant } from '@/features/matrix/matrixRepository';
import { formatDue } from '@/features/tasks/format';
import { completeTask } from '@/features/tasks/taskRepository';
import { PRIORITIES, PRIORITY_LABELS, type Priority, type TaskListItem } from '@/features/tasks/types';
import { alpha } from '@/theme/color';
import { radius, spacing, SWATCHES, typography } from '@/theme/tokens';
import { useTheme } from '@/theme/useTheme';

export default function MatrixScreen() {
  const theme = useTheme();
  const mutate = useMutation();
  const [editing, setEditing] = useState<number | null>(null);
  const { data } = useDbQuery(async (db) => ({ ...(await getMatrix(db)), lists: await getLists(db) }), []);

  if (!data) return null;
  const { view, buckets, lists } = data;
  const listNames = new Map(lists.map((l) => [l.id, l.name]));

  return (
    <View style={styles.flex}>
      <Stack.Screen options={{ headerRight: () => <IconButton icon="options-outline" accessibilityLabel="Edit quadrants" onPress={() => setEditing(0)} /> }} />
      <View style={styles.grid}>
        {view.quadrants.map((q, i) => (
          <QuadrantCard
            key={i}
            quadrant={q}
            tasks={buckets[i]}
            subtitle={describeFilter(q.filter, listNames)}
            onEdit={() => setEditing(i)}
            onComplete={(t) => {
              void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
              void mutate((db) => completeTask(db, t.id));
            }}
          />
        ))}
      </View>
      <Text style={[typography.caption, styles.footnote, { color: theme.colors.textFaint }]}>
        Each open task appears in the first quadrant whose rules it matches. Tap ⚙︎ to change the rules.
      </Text>
      {editing !== null ? (
        <QuadrantEditor
          key={`${view.id}-${editing}`}
          view={view}
          index={editing}
          lists={lists}
          onSelectIndex={setEditing}
          onClose={() => setEditing(null)}
          onSave={(quadrants) => void mutate((db) => saveMatrixQuadrants(db, view.id, quadrants))}
        />
      ) : null}
    </View>
  );
}

function QuadrantCard({ quadrant, tasks, subtitle, onEdit, onComplete }: { quadrant: Quadrant; tasks: TaskListItem[]; subtitle: string; onEdit: () => void; onComplete: (t: TaskListItem) => void }) {
  const theme = useTheme();
  const c = theme.colors;
  return (
    <View style={[styles.quadrant, { backgroundColor: alpha(quadrant.color, theme.dark ? 0.14 : 0.07), borderColor: alpha(quadrant.color, 0.35) }]}>
      <Pressable onPress={onEdit} style={styles.qHeader} accessibilityRole="button" accessibilityHint="Edit this quadrant's rules">
        <View style={[styles.qDot, { backgroundColor: quadrant.color }]} />
        <Text style={[typography.bodyStrong, styles.flex, { color: c.text }]} numberOfLines={1}>
          {quadrant.title}
        </Text>
        <Text style={[typography.caption, { color: quadrant.color, fontWeight: '700' }]}>{tasks.length}</Text>
      </Pressable>
      <Text style={[typography.caption, styles.qSub, { color: c.textMuted }]} numberOfLines={1}>
        {subtitle}
      </Text>
      <ScrollView style={styles.flex} contentContainerStyle={styles.qTasks} nestedScrollEnabled>
        {tasks.length === 0 ? <Text style={[typography.caption, { color: c.textFaint }]}>Nothing here</Text> : null}
        {tasks.map((t) => {
          const due = formatDue(t.dueAt, t.isAllDay);
          return (
            <Pressable key={t.id} onPress={() => router.push({ pathname: '/task/[id]', params: { id: t.id } })} style={styles.qTask} accessibilityRole="button">
              <Checkbox checked={false} priority={t.priority} size={18} onToggle={() => onComplete(t)} accessibilityLabel={`Complete ${t.title}`} />
              <View style={styles.flex}>
                <Text style={[typography.callout, { color: c.text }]} numberOfLines={2}>
                  {t.title}
                </Text>
                {due ? <Text style={[typography.caption, { color: due.overdue ? c.danger : c.textMuted }]}>{due.label}</Text> : null}
              </View>
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

const DUE_OPTIONS = DUE_PRESETS;

function QuadrantEditor({
  view,
  index,
  lists,
  onSelectIndex,
  onClose,
  onSave,
}: {
  view: MatrixView;
  index: number;
  lists: TaskList[];
  onSelectIndex: (i: number) => void;
  onClose: () => void;
  onSave: (q: MatrixView['quadrants']) => void;
}) {
  const theme = useTheme();
  const c = theme.colors;
  const [draft, setDraft] = useState<MatrixView['quadrants']>(view.quadrants);
  const [tagText, setTagText] = useState('');
  const q = draft[index];

  const update = (patch: Partial<Quadrant>) => setDraft((d) => d.map((x, i) => (i === index ? { ...x, ...patch } : x)) as MatrixView['quadrants']);
  const updateFilter = (patch: Partial<TaskFilter>) => update({ filter: { ...q.filter, ...patch } });
  const togglePriority = (p: Priority) =>
    updateFilter({ priorities: q.filter.priorities.includes(p) ? q.filter.priorities.filter((x) => x !== p) : [...q.filter.priorities, p].sort() });
  const toggleList = (id: string) => updateFilter({ listIds: q.filter.listIds.includes(id) ? q.filter.listIds.filter((x) => x !== id) : [...q.filter.listIds, id] });

  return (
    <Sheet visible title="Matrix rules" onClose={onClose} scroll>
      <View style={styles.editor}>
        <View style={styles.tabs}>
          {draft.map((x, i) => (
            <Chip key={i} label={x.title || `Q${i + 1}`} color={x.color} selected={i === index} onPress={() => onSelectIndex(i)} />
          ))}
        </View>
        <TextField label="Title" value={q.title} onChangeText={(title) => update({ title })} maxLength={30} />
        <Text style={[typography.overline, { color: c.textMuted }]}>Colour</Text>
        <View style={styles.row}>
          {SWATCHES.map((s) => (
            <Pressable key={s} onPress={() => update({ color: s })} style={[styles.swatch, { backgroundColor: s }, q.color === s && { borderColor: c.text }]} accessibilityLabel={`Colour ${s}`} />
          ))}
        </View>
        <Text style={[typography.overline, { color: c.textMuted }]}>Priority (none selected = any)</Text>
        <View style={styles.row}>
          {PRIORITIES.map((p) => (
            <Chip key={p} label={PRIORITY_LABELS[p]} color={theme.priority[p]} selected={q.filter.priorities.includes(p)} onPress={() => togglePriority(p)} />
          ))}
        </View>
        <Text style={[typography.overline, { color: c.textMuted }]}>Due</Text>
        <View style={styles.row}>
          {DUE_OPTIONS.map((o) => (
            <Chip key={o.label} label={o.label} selected={sameDue(q.filter.due, o.value)} onPress={() => updateFilter({ due: o.value })} />
          ))}
        </View>
        <Text style={[typography.overline, { color: c.textMuted }]}>Tags (any of)</Text>
        <View style={styles.row}>
          {q.filter.tags.map((t) => (
            <Chip key={t} label={`#${t}  ✕`} onPress={() => updateFilter({ tags: q.filter.tags.filter((x) => x !== t) })} />
          ))}
        </View>
        <TextField
          placeholder="Add a tag and press return"
          value={tagText}
          onChangeText={setTagText}
          onSubmitEditing={() => {
            const t = tagText.trim().replace(/^#/, '');
            if (t && !q.filter.tags.includes(t)) updateFilter({ tags: [...q.filter.tags, t] });
            setTagText('');
          }}
          returnKeyType="done"
          submitBehavior="submit"
        />
        <Text style={[typography.overline, { color: c.textMuted }]}>Lists (none selected = all)</Text>
        <View style={styles.row}>
          {lists.map((l) => (
            <Chip key={l.id} label={l.name} color={l.color ?? undefined} selected={q.filter.listIds.includes(l.id)} onPress={() => toggleList(l.id)} />
          ))}
        </View>
        <View style={styles.buttons}>
          <Button label="Reset all" variant="outline" small onPress={() => setDraft(DEFAULT_QUADRANTS)} />
          <View style={styles.flex} />
          <Button
            label="Save"
            icon="checkmark"
            onPress={() => {
              onSave(draft);
              onClose();
            }}
          />
        </View>
        <View style={styles.hint}>
          <Ionicons name="information-circle-outline" size={14} color={c.textFaint} />
          <Text style={[typography.caption, styles.flex, { color: c.textFaint }]}>Quadrants are checked in order; the last one usually catches everything else.</Text>
        </View>
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  grid: { flex: 1, flexDirection: 'row', flexWrap: 'wrap', padding: spacing.sm, gap: spacing.sm },
  quadrant: { width: '48.5%', flexGrow: 1, height: '49%', borderRadius: radius.lg, borderWidth: 1, padding: spacing.sm },
  qHeader: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, paddingHorizontal: spacing.xs, minHeight: 32 },
  qDot: { width: 10, height: 10, borderRadius: 5 },
  qSub: { paddingHorizontal: spacing.xs, marginBottom: spacing.xs },
  qTasks: { gap: spacing.sm, paddingBottom: spacing.sm },
  qTask: { flexDirection: 'row', gap: spacing.sm, alignItems: 'flex-start', paddingHorizontal: spacing.xs },
  footnote: { textAlign: 'center', paddingHorizontal: spacing.xl, paddingBottom: spacing.lg },
  editor: { paddingHorizontal: spacing.xl, gap: spacing.md, paddingBottom: spacing.lg },
  tabs: { flexDirection: 'row', flexWrap: 'wrap' },
  row: { flexDirection: 'row', flexWrap: 'wrap' },
  swatch: { width: 30, height: 30, borderRadius: 15, marginRight: spacing.sm, marginBottom: spacing.sm, borderWidth: 3, borderColor: 'transparent' },
  buttons: { flexDirection: 'row', alignItems: 'center', marginTop: spacing.sm },
  hint: { flexDirection: 'row', gap: spacing.xs, alignItems: 'flex-start' },
});
