import { Ionicons } from '@expo/vector-icons';
import { FlashList } from '@shopify/flash-list';
import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { useCallback, useMemo, useState, type ComponentProps, type ReactElement } from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';

import { useMutation } from '@/hooks/useMutation';
import { completeTask, purgeTask, restoreTask, trashTask, uncompleteTask } from '@/features/tasks/taskRepository';
import { reorderTask } from '@/features/tasks/ordering';
import type { TaskListItem } from '@/features/tasks/types';
import { showUndo } from '@/stores/undoStore';
import { fontSize, spacing } from '@/theme/tokens';
import { useTheme } from '@/theme/useTheme';

import { EmptyState } from './EmptyState';
import { ListItem } from './ui/ListItem';
import { Sheet } from './ui/Sheet';
import { TaskRow } from './TaskRow';

type Row =
  | { kind: 'task'; task: TaskListItem }
  | { kind: 'header'; id: string; title: string; count: number; collapsed: boolean }
  // The screen's own header and the empty state are rows too: FlashList's ListHeaderComponent isn't re-measured
  // when it grows after data loads, which let the first tasks cover it (e.g. the Today greeting).
  | { kind: 'top' }
  | { kind: 'empty' };

interface TaskListViewProps {
  tasks: TaskListItem[];
  /** 'trash' rows offer restore / delete forever instead of completion. */
  mode?: 'default' | 'trash';
  /** Split completed tasks into a collapsible section at the bottom. */
  groupCompleted?: boolean;
  showList?: boolean;
  header?: ReactElement;
  empty: { icon: ComponentProps<typeof Ionicons>['name']; title: string; message?: string };
  /** Long-press offers Move to top / up / down / bottom (switches the list to manual order). */
  reorderable?: boolean;
}

/** Virtualised task list shared by user lists and smart lists, with complete/delete + undo. */
export function TaskListView({ tasks, mode = 'default', groupCompleted = false, showList = false, header, empty, reorderable = false }: TaskListViewProps) {
  const theme = useTheme();
  const mutate = useMutation();
  const [completedCollapsed, setCompletedCollapsed] = useState(false);
  const [actions, setActions] = useState<TaskListItem | null>(null);

  const rows = useMemo<Row[]>(() => {
    const out: Row[] = header ? [{ kind: 'top' }] : [];
    if (tasks.length === 0) {
      out.push({ kind: 'empty' });
      return out;
    }
    if (!groupCompleted) return [...out, ...tasks.map((task): Row => ({ kind: 'task', task }))];
    const open = tasks.filter((t) => t.status !== 1);
    const done = tasks.filter((t) => t.status === 1);
    out.push(...open.map((task): Row => ({ kind: 'task', task })));
    if (done.length > 0) {
      out.push({ kind: 'header', id: 'completed', title: 'Completed', count: done.length, collapsed: completedCollapsed });
      if (!completedCollapsed) out.push(...done.map((task): Row => ({ kind: 'task', task })));
    }
    return out;
  }, [tasks, groupCompleted, completedCollapsed, header]);

  const onToggle = useCallback(
    async (task: TaskListItem) => {
      if (task.status === 1) {
        await mutate((db) => uncompleteTask(db, task.id));
        return;
      }
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      const result = await mutate((db) => completeTask(db, task.id));
      if (!result) return;
      showUndo(result.spawnedTaskId ? `Completed — next “${task.title}” scheduled` : `Completed “${task.title}”`, async () => {
        await mutate((db) => uncompleteTask(db, task.id, result));
      });
    },
    [mutate],
  );

  const onDelete = useCallback(
    async (task: TaskListItem) => {
      const stamp = await mutate((db) => trashTask(db, task.id));
      if (stamp === undefined) return;
      showUndo(`Moved “${task.title}” to Trash`, async () => {
        await mutate((db) => restoreTask(db, task.id, stamp));
      });
    },
    [mutate],
  );

  const onPress = useCallback(
    (task: TaskListItem) => {
      if (mode === 'trash') {
        Alert.alert(task.title, 'This task is in the Trash.', [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Delete forever',
            style: 'destructive',
            onPress: () => void mutate((db) => purgeTask(db, task.id)),
          },
          { text: 'Restore', onPress: () => void mutate((db) => restoreTask(db, task.id)) },
        ]);
        return;
      }
      router.push({ pathname: '/task/[id]', params: { id: task.id } });
    },
    [mode, mutate],
  );

  const onLongPress = useCallback(
    (task: TaskListItem) => {
      if (mode === 'trash') return;
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
      if (reorderable) {
        setActions(task);
        return;
      }
      Alert.alert(task.title, undefined, [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Delete', style: 'destructive', onPress: () => void onDelete(task) },
        { text: task.status === 1 ? 'Mark not done' : 'Complete', onPress: () => void onToggle(task) },
      ]);
    },
    [mode, onDelete, onToggle, reorderable],
  );

  /** Moves `task` among the open tasks of the same list (`to`: index in the list without the task). */
  const moveTo = (task: TaskListItem, to: number) => {
    setActions(null);
    const others = tasks.filter((t) => t.status === 0 && t.id !== task.id);
    const index = Math.max(0, Math.min(others.length, to));
    void Haptics.selectionAsync();
    void mutate((db) => reorderTask(db, task.id, others[index - 1]?.id ?? null, others[index]?.id ?? null));
  };
  const openTasks = tasks.filter((t) => t.status === 0);
  const actionIndex = actions ? openTasks.findIndex((t) => t.id === actions.id) : -1;

  const renderItem = useCallback(
    ({ item }: { item: Row }) => {
      if (item.kind === 'top') return header ?? null;
      if (item.kind === 'empty') return <EmptyState icon={empty.icon} title={empty.title} message={empty.message} />;
      if (item.kind === 'header') {
        return (
          <Pressable
            onPress={() => setCompletedCollapsed((c) => !c)}
            style={[styles.header, { backgroundColor: theme.colors.background }]}
            accessibilityRole="button"
            accessibilityState={{ expanded: !item.collapsed }}
          >
            <Ionicons name={item.collapsed ? 'chevron-forward' : 'chevron-down'} size={16} color={theme.colors.textMuted} />
            <Text style={[styles.headerText, { color: theme.colors.textMuted }]}>
              {item.title} · {item.count}
            </Text>
          </Pressable>
        );
      }
      return <TaskRow task={item.task} showList={showList} trashed={mode === 'trash'} onToggle={onToggle} onPress={onPress} onLongPress={onLongPress} />;
    },
    [mode, onLongPress, onPress, onToggle, showList, theme, header, empty],
  );

  return (
    <View style={styles.flex}>
      <FlashList
        data={rows}
        renderItem={renderItem}
        keyExtractor={(row) => (row.kind === 'task' ? row.task.id : row.kind === 'header' ? `header-${row.id}` : row.kind)}
        getItemType={(row) => row.kind}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
      />
      {actions ? (
        <Sheet visible title={actions.title} onClose={() => setActions(null)}>
          <View style={styles.sheet}>
            <ListItem
              icon={actions.status === 1 ? 'arrow-undo-outline' : 'checkmark-circle-outline'}
              title={actions.status === 1 ? 'Mark not done' : 'Complete'}
              onPress={() => {
                setActions(null);
                void onToggle(actions);
              }}
            />
            {actionIndex >= 0 ? (
              <>
                {actionIndex > 0 ? <ListItem icon="arrow-up-circle-outline" title="Move to top" onPress={() => moveTo(actions, 0)} /> : null}
                {actionIndex > 0 ? <ListItem icon="chevron-up" title="Move up" onPress={() => moveTo(actions, actionIndex - 1)} /> : null}
                {actionIndex < openTasks.length - 1 ? (
                  <ListItem icon="chevron-down" title="Move down" onPress={() => moveTo(actions, actionIndex + 1)} />
                ) : null}
                {actionIndex < openTasks.length - 1 ? (
                  <ListItem icon="arrow-down-circle-outline" title="Move to bottom" onPress={() => moveTo(actions, openTasks.length)} />
                ) : null}
              </>
            ) : null}
            <ListItem
              icon="trash-outline"
              title="Delete"
              destructive
              last
              onPress={() => {
                setActions(null);
                void onDelete(actions);
              }}
            />
          </View>
        </Sheet>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  sheet: { paddingBottom: spacing.lg },
  content: { paddingBottom: 170 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: spacing.lg, paddingTop: spacing.xl, paddingBottom: spacing.sm },
  headerText: { fontSize: fontSize.sm, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.6 },
});
