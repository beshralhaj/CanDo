import { Ionicons } from '@expo/vector-icons';
import { memo, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { contextMenu } from '@/components/ui/contextMenu';

import { formatDue, formatDuration } from '@/features/tasks/format';
import type { TaskListItem } from '@/features/tasks/types';
import { borderWidth, fontSize, radius, size, spacing } from '@/theme/tokens';
import { useTheme } from '@/theme/useTheme';

import { Checkbox } from './Checkbox';
import { Chip } from './Chip';

interface TaskRowProps {
  task: TaskListItem;
  showList?: boolean;
  trashed?: boolean;
  onToggle: (task: TaskListItem) => void;
  onPress: (task: TaskListItem) => void;
  onLongPress?: (task: TaskListItem) => void;
}

function TaskRowComponent({ task, showList = false, trashed = false, onToggle, onPress, onLongPress }: TaskRowProps) {
  const theme = useTheme();
  const done = task.status === 1;
  const due = formatDue(task.dueAt, task.isAllDay);
  const duration = formatDuration(task.durationMin);
  const dueColor = done ? theme.colors.textFaint : due?.overdue ? theme.colors.danger : due?.isToday ? theme.colors.success : theme.colors.textMuted;

  const meta: ReactNode[] = [];
  if (showList) {
    meta.push(
      <Text key="list" style={[styles.meta, { color: task.listColor ?? theme.colors.textFaint }]} numberOfLines={1}>
        {task.listName}
      </Text>,
    );
  }
  if (due)
    meta.push(
      <Text key="due" style={[styles.meta, { color: dueColor }]}>
        {due.label}
      </Text>,
    );
  if (task.rrule) meta.push(<Ionicons key="rep" name="repeat" size={13} color={theme.colors.textFaint} />);
  if (duration)
    meta.push(
      <Text key="dur" style={[styles.meta, { color: theme.colors.textFaint }]}>
        {duration}
      </Text>,
    );
  if (task.childCount > 0) {
    meta.push(
      <Text key="sub" style={[styles.meta, { color: theme.colors.textFaint }]}>
        ↳ {task.childDoneCount}/{task.childCount}
      </Text>,
    );
  }
  if (task.checklistCount > 0) {
    meta.push(
      <Text key="chk" style={[styles.meta, { color: theme.colors.textFaint }]}>
        ☑ {task.checklistDoneCount}/{task.checklistCount}
      </Text>,
    );
  }
  if (task.notes.trim()) meta.push(<Ionicons key="notes" name="document-text-outline" size={13} color={theme.colors.textFaint} />);

  return (
    <Pressable
      onPress={() => onPress(task)}
      onLongPress={onLongPress ? () => onLongPress(task) : undefined}
      {...contextMenu(onLongPress ? () => onLongPress(task) : undefined)}
      style={({ pressed }) => [
        styles.row,
        {
          backgroundColor: pressed ? theme.colors.fill : theme.colors.surface,
          borderColor: theme.colors.border,
          borderLeftColor: !done && !trashed && task.priority > 0 ? theme.priority[task.priority] : theme.colors.border,
          borderLeftWidth: !done && !trashed && task.priority > 0 ? 3 : borderWidth.card,
        },
      ]}
      accessibilityRole="button"
      accessibilityLabel={`${task.title}${due ? `, due ${due.label}` : ''}`}
    >
      {trashed ? (
        <Ionicons name="trash-outline" size={20} color={theme.colors.textFaint} />
      ) : (
        <Checkbox checked={done} priority={task.priority} onToggle={() => onToggle(task)} accessibilityLabel={done ? 'Mark as not done' : 'Mark as done'} />
      )}
      <View style={styles.body}>
        <Text numberOfLines={2} style={[styles.title, { color: done || trashed ? theme.colors.textFaint : theme.colors.text }, done && styles.strike]}>
          {task.title}
        </Text>
        {meta.length > 0 || task.tags.length > 0 ? (
          <View style={styles.metaRow}>
            {meta}
            {task.tags.map((tag) => (
              <Chip key={tag.name} label={`#${tag.name}`} color={tag.color ?? undefined} small />
            ))}
          </View>
        ) : null}
      </View>
    </Pressable>
  );
}

export const TaskRow = memo(TaskRowComponent);

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.md,
    marginHorizontal: spacing.lg,
    marginBottom: spacing.xs + spacing.xxs,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
    minHeight: size.fab,
    borderRadius: radius.md,
    borderWidth: borderWidth.card,
  },
  body: { flex: 1, minHeight: 22, justifyContent: 'center' },
  title: { fontSize: fontSize.md, lineHeight: 21, fontWeight: '500' },
  strike: { textDecorationLine: 'line-through' },
  metaRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm, marginTop: spacing.xs },
  meta: { fontSize: fontSize.xs, fontWeight: '600' },
});
