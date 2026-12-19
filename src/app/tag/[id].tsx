import { Ionicons } from '@expo/vector-icons';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { QuickAddBar } from '@/components/QuickAddBar';
import { TaskListView } from '@/components/TaskListView';
import { IconButton } from '@/components/ui/IconButton';
import { getPreference } from '@/db/preferences';
import { useDbQuery } from '@/hooks/useDbQuery';
import { useMutation } from '@/hooks/useMutation';
import { SMART_ORDER } from '@/features/tasks/ordering';
import { addTagToTask, getTagDetail, saveTag } from '@/features/tasks/taskDetailsRepository';
import { createTaskFromText, queryTaskItems } from '@/features/tasks/taskRepository';
import type { TagDetail } from '@/features/tasks/types';
import { alpha } from '@/theme/color';
import { radius, spacing, typography } from '@/theme/tokens';
import { useTheme } from '@/theme/useTheme';

/** A tag's page: its notes (editable in place) and every task carrying it. */
export default function TagScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const mutate = useMutation();
  const { data } = useDbQuery(
    async (db) => ({
      tag: await getTagDetail(db, id),
      tasks: await queryTaskItems(
        db,
        `t.deleted_at IS NULL AND t.status IN (0${getPreference('showCompleted') ? ', 1' : ''}) AND t.id IN (SELECT task_id FROM task_tags WHERE tag_id = ?)`,
        [id],
        SMART_ORDER,
      ),
    }),
    [id],
  );
  const tag = data?.tag ?? null;

  return (
    <View style={styles.flex}>
      <Stack.Screen
        options={{
          title: tag ? tag.name : '',
          headerRight: () =>
            tag ? (
              <IconButton
                icon="ellipsis-horizontal-circle-outline"
                accessibilityLabel="Edit tag"
                onPress={() => router.push({ pathname: '/tag-form', params: { id } })}
              />
            ) : null,
        }}
      />
      <TaskListView
        tasks={data?.tasks ?? []}
        groupCompleted
        showList
        header={
          tag ? (
            <View style={styles.header}>
              <TagNotes key={tag.id} tag={tag} />
              <QuickAddBar
                placeholder={`Add a task tagged “${tag.name}”`}
                onSubmit={async (text) =>
                  void (await mutate(async (db) => {
                    const taskId = await createTaskFromText(db, text);
                    if (taskId) await addTagToTask(db, taskId, tag.name);
                  }))
                }
              />
            </View>
          ) : undefined
        }
        empty={{ icon: 'pricetag-outline', title: 'No tasks with this tag yet', message: 'Add one above, or add the tag from any task’s details.' }}
      />
    </View>
  );
}

/** The tag's notes / subtext, edited in place and saved when you leave the field. */
function TagNotes({ tag }: { tag: TagDetail }) {
  const theme = useTheme();
  const c = theme.colors;
  const mutate = useMutation();
  const [text, setText] = useState(tag.description);
  const [editing, setEditing] = useState(false);
  const tint = tag.color ?? c.primary;

  const commit = () => {
    setEditing(false);
    if (text.trim() === tag.description) return;
    void mutate((db) => saveTag(db, tag.id, { name: tag.name, color: tag.color, description: text }));
  };

  return (
    <View style={[styles.card, { backgroundColor: alpha(tint, theme.dark ? 0.18 : 0.08), borderColor: alpha(tint, 0.35) }]}>
      <View style={styles.cardTop}>
        <Ionicons name="pricetag" size={16} color={tint} />
        <Text style={[typography.caption, styles.flex, { color: c.textMuted }]}>
          {tag.openCount} open task{tag.openCount === 1 ? '' : 's'}
        </Text>
      </View>
      {editing ? (
        <TextInput
          value={text}
          onChangeText={setText}
          onBlur={commit}
          autoFocus
          multiline
          placeholder="Notes for this tag: what it covers, goals, links…"
          placeholderTextColor={c.textFaint}
          style={[typography.body, styles.notesInput, { color: c.text }]}
        />
      ) : (
        <Pressable onPress={() => setEditing(true)} accessibilityRole="button" accessibilityHint="Edit the notes for this tag">
          <Text style={[typography.body, { color: text ? c.text : c.textFaint }]}>{text || 'Add notes or a description for this tag…'}</Text>
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  header: { padding: spacing.lg, gap: spacing.md },
  card: { borderWidth: 1, borderRadius: radius.lg, padding: spacing.md, gap: spacing.sm },
  cardTop: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  notesInput: { minHeight: 60, padding: 0, textAlignVertical: 'top' },
});
