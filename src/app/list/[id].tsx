import { router, Stack, useLocalSearchParams } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';

import { BoardView } from '@/components/BoardView';
import { Chip } from '@/components/Chip';
import { QuickAddBar } from '@/components/QuickAddBar';
import { TaskListView } from '@/components/TaskListView';
import { TimelineView } from '@/components/TimelineView';
import { FloatingActions } from '@/components/ui/FloatingActions';
import { IconButton } from '@/components/ui/IconButton';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { getPreference } from '@/db/preferences';
import { useDbQuery } from '@/hooks/useDbQuery';
import { useMutation } from '@/hooks/useMutation';
import { getList, setListViewMode, type ListViewMode } from '@/features/lists/listRepository';
import { getListTaskOrder, setListTaskOrder, type TaskOrder } from '@/features/tasks/ordering';
import { createTaskFromText, getTasksForList, queryTaskItems } from '@/features/tasks/taskRepository';
import { fontSize, spacing } from '@/theme/tokens';
import { useTheme } from '@/theme/useTheme';

const VIEWS = [
  { value: 'list', label: 'List' },
  { value: 'kanban', label: 'Board' },
  { value: 'timeline', label: 'Timeline' },
] as const;

export default function ListScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const mutate = useMutation();
  const c = useTheme().colors;
  const { data } = useDbQuery(
    async (db) => {
      const list = await getList(db, id);
      const mode = list?.viewMode ?? 'list';
      return {
        list,
        order: await getListTaskOrder(db, id),
        tasks:
          mode === 'timeline'
            ? await queryTaskItems(db, 't.list_id = ? AND t.deleted_at IS NULL AND t.status IN (0, 1)', [id])
            : mode === 'list'
              ? await getTasksForList(db, id, { includeCompleted: getPreference('showCompleted') })
              : [],
      };
    },
    [id],
  );
  const mode: ListViewMode = data?.list?.viewMode ?? 'list';

  const order: TaskOrder = data?.order ?? 'smart';
  const setOrder = (o: TaskOrder) => void mutate((db) => setListTaskOrder(db, id, o));

  const switcher = (
    <View style={styles.switcher}>
      <SegmentedControl segments={VIEWS} value={mode} onChange={(m) => void mutate((db) => setListViewMode(db, id, m))} />
      {mode !== 'timeline' ? (
        <View style={styles.orderRow}>
          <Text style={[styles.orderLabel, { color: c.textMuted }]}>Order</Text>
          <Chip label="Smart" selected={order === 'smart'} onPress={() => setOrder('smart')} />
          <Chip label="Manual" selected={order === 'manual'} onPress={() => setOrder('manual')} />
          <Text style={[styles.orderHint, { color: c.textFaint }]} numberOfLines={1}>
            {order === 'manual' ? (mode === 'kanban' ? 'Long-press & drag cards' : 'Long-press a task to move it') : 'Due date, then priority'}
          </Text>
        </View>
      ) : null}
    </View>
  );

  return (
    <View style={styles.flex}>
      <Stack.Screen
        options={{
          title: data?.list?.name ?? '',
          headerRight: () =>
            data?.list && !data.list.isSystem ? (
              <IconButton icon="ellipsis-horizontal-circle-outline" accessibilityLabel="Edit list" onPress={() => router.push({ pathname: '/list-form', params: { id } })} />
            ) : null,
        }}
      />
      {mode === 'kanban' ? (
        <>
          {switcher}
          <BoardView listId={id} />
        </>
      ) : mode === 'timeline' ? (
        <TimelineView tasks={data?.tasks ?? []} header={switcher} />
      ) : (
        <TaskListView
          tasks={data?.tasks ?? []}
          groupCompleted
          reorderable
          header={
            <View>
              {switcher}
              <View style={styles.header}>
                <QuickAddBar onSubmit={async (text) => void (await mutate((db) => createTaskFromText(db, text, { listId: id })))} />
              </View>
            </View>
          }
          empty={{ icon: 'checkmark-circle-outline', title: 'All clear', message: 'Add a task above. Try “Call Sam tomorrow 3pm #work”.' }}
        />
      )}
      {mode !== 'kanban' ? <FloatingActions quickAdd={{ listId: id }} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  switcher: { paddingHorizontal: spacing.lg, paddingTop: spacing.sm, paddingBottom: spacing.md },
  header: { paddingHorizontal: spacing.lg, paddingBottom: spacing.sm },
  orderRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginTop: spacing.sm },
  orderLabel: { fontSize: fontSize.sm, fontWeight: '600' },
  orderHint: { flex: 1, fontSize: fontSize.xs },
});
