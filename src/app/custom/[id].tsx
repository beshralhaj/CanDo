import { Ionicons } from '@expo/vector-icons';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { EmptyState } from '@/components/EmptyState';
import { TaskListView } from '@/components/TaskListView';
import { useDbQuery } from '@/hooks/useDbQuery';
import { describeFilter } from '@/features/filters/filters';
import { getLists } from '@/features/lists/listRepository';
import { getCustomSmartList, getCustomSmartListTasks } from '@/features/smartlists/customSmartLists';
import { spacing, typography } from '@/theme/tokens';
import { useTheme } from '@/theme/useTheme';

/** A user-defined smart list: live results of its saved filter rules. */
export default function CustomSmartListScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const theme = useTheme();
  const c = theme.colors;
  const { data, loading } = useDbQuery(
    async (db) => {
      const list = await getCustomSmartList(db, id);
      if (!list) return null;
      const lists = await getLists(db);
      return { list, tasks: await getCustomSmartListTasks(db, list.rules), listNames: new Map(lists.map((l) => [l.id, l.name])) };
    },
    [id],
  );

  if (!loading && data === null) return <EmptyState icon="funnel-outline" title="Smart list not found" message="It may have been deleted." />;
  if (!data) return null;
  const { list, tasks, listNames } = data;

  return (
    <View style={styles.flex}>
      <Stack.Screen
        options={{
          title: list.name,
          headerRight: () => (
            <Pressable onPress={() => router.push({ pathname: '/smart-list-form', params: { id: list.id } })} hitSlop={10} accessibilityLabel="Edit smart list rules">
              <Ionicons name="options-outline" size={22} color={c.primary} />
            </Pressable>
          ),
        }}
      />
      <TaskListView
        tasks={tasks}
        showList
        groupCompleted={list.rules.status === 'all'}
        header={
          <View style={[styles.banner, { backgroundColor: c.surfaceAlt }]}>
            <Ionicons name="funnel-outline" size={16} color={list.color} />
            <Text style={[typography.caption, styles.flex, { color: c.textMuted }]}>{describeFilter(list.rules, listNames)}</Text>
          </View>
        }
        empty={{ icon: 'funnel-outline', title: 'No matching tasks', message: 'Tasks that match this list’s rules appear here automatically.' }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  banner: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, margin: spacing.lg, marginBottom: spacing.sm, padding: spacing.md, borderRadius: 10 },
});
