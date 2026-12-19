import { Ionicons } from '@expo/vector-icons';
import { Stack, useLocalSearchParams } from 'expo-router';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';

import { EmptyState } from '@/components/EmptyState';
import { QuickAddBar } from '@/components/QuickAddBar';
import { TaskListView } from '@/components/TaskListView';
import { getPreference } from '@/db/preferences';
import { SYSTEM_IDS } from '@/db/schema';
import { useDbQuery } from '@/hooks/useDbQuery';
import { useMutation } from '@/hooks/useMutation';
import { isSmartListKey, SMART_LISTS, type SmartListKey } from '@/features/tasks/smartLists';
import {
  createTaskFromText,
  emptyTrash,
  getSmartListTasks,
  smartListDefaults,
} from '@/features/tasks/taskRepository';
import { fontSize, spacing } from '@/theme/tokens';
import { useTheme } from '@/theme/useTheme';

const EMPTY_COPY: Record<SmartListKey, { title: string; message: string }> = {
  inbox: { title: 'Inbox zero', message: 'Capture anything here, sort it later.' },
  today: { title: 'Nothing due today', message: 'Enjoy the space — or plan something with “today 4pm”.' },
  tomorrow: { title: 'Tomorrow is open', message: 'Tasks due tomorrow show up here.' },
  next7: { title: 'A calm week ahead', message: 'Tasks due in the next 7 days show up here.' },
  high: { title: 'No high-priority tasks', message: 'Set a task to high priority (or type “!high” when adding it) to see it here.' },
  completed: { title: 'Nothing completed yet', message: 'Finished tasks are kept here.' },
  trash: { title: 'Trash is empty', message: 'Deleted tasks wait here until you empty the Trash.' },
};

export default function SmartListScreen() {
  const { key } = useLocalSearchParams<{ key: string }>();
  const theme = useTheme();
  const mutate = useMutation();
  const valid = isSmartListKey(key);
  const { data } = useDbQuery(async (db) => (valid ? getSmartListTasks(db, key) : []), [key, valid]);

  if (!valid) {
    return <EmptyState icon="help-circle-outline" title="Unknown list" />;
  }

  const def = SMART_LISTS[key];
  const tasks = data ?? [];
  const copy = EMPTY_COPY[key];

  const confirmEmptyTrash = () =>
    Alert.alert('Empty Trash?', `Permanently delete ${tasks.length} task(s)? This cannot be undone.`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete forever', style: 'destructive', onPress: () => void mutate((db) => emptyTrash(db)) },
    ]);

  return (
    <View style={styles.flex}>
      <Stack.Screen
        options={{
          title: def.title,
          headerRight: () =>
            key === 'trash' && tasks.length > 0 ? (
              <Pressable onPress={confirmEmptyTrash} hitSlop={10} accessibilityLabel="Empty Trash">
                <Text style={[styles.headerAction, { color: theme.colors.danger }]}>Empty</Text>
              </Pressable>
            ) : null,
        }}
      />
      <TaskListView
        tasks={tasks}
        mode={key === 'trash' ? 'trash' : 'default'}
        showList={key !== 'inbox'}
        header={
          def.canAdd ? (
            <View style={styles.header}>
              <QuickAddBar
                onSubmit={async (text) =>
                  void (await mutate((db) =>
                    createTaskFromText(db, text, {
                      listId: key === 'inbox' ? SYSTEM_IDS.inboxList : getPreference('defaultListId'),
                      defaults: smartListDefaults(key),
                    }),
                  ))
                }
              />
            </View>
          ) : key === 'trash' && tasks.length > 0 ? (
            <View style={[styles.banner, { backgroundColor: theme.colors.surfaceAlt }]}>
              <Ionicons name="information-circle-outline" size={16} color={theme.colors.textMuted} />
              <Text style={[styles.bannerText, { color: theme.colors.textMuted }]}>Tap a task to restore or delete it forever.</Text>
            </View>
          ) : undefined
        }
        empty={{ icon: def.icon === 'trash' ? 'trash-outline' : 'sparkles-outline', ...copy }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  header: { padding: spacing.lg, paddingBottom: spacing.sm },
  headerAction: { fontSize: fontSize.md, fontWeight: '700' },
  banner: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, margin: spacing.lg, padding: spacing.md, borderRadius: 10 },
  bannerText: { fontSize: fontSize.sm, flex: 1 },
});
