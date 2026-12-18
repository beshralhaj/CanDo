import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { PromptModal } from '@/components/PromptModal';
import { Card } from '@/components/ui/Card';
import { FloatingActions } from '@/components/ui/FloatingActions';
import { IconButton } from '@/components/ui/IconButton';
import { ListItem, type IconName } from '@/components/ui/ListItem';
import { SectionHeader } from '@/components/ui/SectionHeader';
import { useDbQuery } from '@/hooks/useDbQuery';
import { useMutation } from '@/hooks/useMutation';
import {
  createFolder,
  deleteFolder,
  getFolders,
  getLists,
  renameFolder,
  setFolderCollapsed,
  type Folder,
  type TaskList,
} from '@/features/lists/listRepository';
import { getCustomSmartListCounts, getCustomSmartLists } from '@/features/smartlists/customSmartLists';
import { SMART_LISTS, type SmartListKey } from '@/features/tasks/smartLists';
import { getSmartListCounts } from '@/features/tasks/taskRepository';
import { spacing, typography, type ColorTokens } from '@/theme/tokens';
import { useTheme } from '@/theme/useTheme';

const PRIMARY_SMART: readonly SmartListKey[] = ['inbox', 'today', 'tomorrow', 'next7', 'high'];
const SECONDARY_SMART: readonly SmartListKey[] = ['completed', 'trash'];

const VIEWS: readonly { title: string; subtitle: string; icon: IconName; href: '/matrix' | '/countdowns' | '/stats' | '/templates'; tint: keyof ColorTokens }[] = [
  { title: 'Eisenhower Matrix', subtitle: 'Urgent × important', icon: 'grid-outline', href: '/matrix', tint: 'danger' },
  { title: 'Countdowns', subtitle: 'Days until what matters', icon: 'hourglass-outline', href: '/countdowns', tint: 'warning' },
  { title: 'Statistics', subtitle: 'Focus, completion & XP', icon: 'stats-chart-outline', href: '/stats', tint: 'success' },
  { title: 'Templates', subtitle: 'Reusable task trees', icon: 'copy-outline', href: '/templates', tint: 'info' },
];

type Prompt = { kind: 'newFolder' } | { kind: 'renameFolder'; folder: Folder } | null;

export default function ListsScreen() {
  const theme = useTheme();
  const c = theme.colors;
  const mutate = useMutation();
  const [prompt, setPrompt] = useState<Prompt>(null);

  const { data } = useDbQuery(
    async (db) => ({
      folders: await getFolders(db),
      lists: await getLists(db),
      counts: await getSmartListCounts(db, PRIMARY_SMART),
      custom: await getCustomSmartLists(db).then(async (lists) => ({ lists, counts: await getCustomSmartListCounts(db, lists) })),
    }),
    [],
  );

  const folders = data?.folders ?? [];
  const lists = (data?.lists ?? []).filter((l) => !l.isSystem);
  const looseLists = lists.filter((l) => l.folderId === null || !folders.some((f) => f.id === l.folderId));

  const openFolderMenu = (folder: Folder) => {
    Alert.alert(folder.name, undefined, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete folder',
        style: 'destructive',
        onPress: () =>
          Alert.alert('Delete folder?', 'Lists inside it move to the top level. No tasks are deleted.', [
            { text: 'Cancel', style: 'cancel' },
            { text: 'Delete', style: 'destructive', onPress: () => void mutate((db) => deleteFolder(db, folder.id)) },
          ]),
      },
      { text: 'New list here', onPress: () => router.push({ pathname: '/list-form', params: { folderId: folder.id } }) },
      { text: 'Rename', onPress: () => setPrompt({ kind: 'renameFolder', folder }) },
    ]);
  };

  const listRow = (list: TaskList, nested: boolean, last: boolean) => (
    <ListItem
      key={list.id}
      title={list.name}
      dot={list.color ?? c.primary}
      value={list.openCount > 0 ? String(list.openCount) : undefined}
      inset={nested}
      last={last}
      onPress={() => router.push({ pathname: '/list/[id]', params: { id: list.id } })}
      onLongPress={() => router.push({ pathname: '/list-form', params: { id: list.id } })}
      accessibilityHint="Long press to edit"
    />
  );

  const rows: ReactNode[] = [];
  folders.forEach((folder) => {
    const inFolder = lists.filter((l) => l.folderId === folder.id);
    rows.push(
      <Pressable
        key={`f-${folder.id}`}
        onPress={() => void mutate((db) => setFolderCollapsed(db, folder.id, !folder.isCollapsed))}
        onLongPress={() => openFolderMenu(folder)}
        style={({ pressed }) => [styles.folder, pressed && { backgroundColor: c.fill }]}
        accessibilityRole="button"
        accessibilityState={{ expanded: !folder.isCollapsed }}
        accessibilityHint="Long press for folder options"
      >
        <Ionicons name={folder.isCollapsed ? 'folder' : 'folder-open'} size={20} color={folder.color ?? c.warning} />
        <Text style={[typography.bodyStrong, styles.flex, { color: c.text }]} numberOfLines={1}>
          {folder.name}
        </Text>
        <Text style={[typography.caption, { color: c.textFaint }]}>{inFolder.length}</Text>
        <Ionicons name={folder.isCollapsed ? 'chevron-forward' : 'chevron-down'} size={16} color={c.textFaint} />
      </Pressable>,
    );
    if (!folder.isCollapsed) inFolder.forEach((l) => rows.push(listRow(l, true, false)));
  });
  looseLists.forEach((l, i) => rows.push(listRow(l, false, i === looseLists.length - 1)));

  return (
    <View style={styles.flex}>
      <ScrollView contentContainerStyle={styles.content}>
        <Card>
          {PRIMARY_SMART.map((key, i) => {
            const def = SMART_LISTS[key];
            const count = data?.counts[key] ?? 0;
            return (
              <ListItem
                key={key}
                title={def.title}
                icon={def.icon as IconName}
                tint={c[def.tint as keyof ColorTokens]}
                value={count > 0 ? String(count) : undefined}
                last={i === PRIMARY_SMART.length - 1}
                onPress={() => router.push({ pathname: '/smart/[key]', params: { key } })}
              />
            );
          })}
        </Card>

        <SectionHeader
          title="Smart lists"
          right={<IconButton icon="add" size={24} color={c.primary} accessibilityLabel="New smart list" onPress={() => router.push('/smart-list-form')} />}
        />
        <Card>
          {(data?.custom.lists ?? []).map((l) => {
            const count = data?.custom.counts[l.id] ?? 0;
            return (
              <ListItem
                key={l.id}
                title={l.name}
                icon={l.icon as IconName}
                tint={l.color}
                value={count > 0 ? String(count) : undefined}
                onPress={() => router.push({ pathname: '/custom/[id]', params: { id: l.id } })}
                onLongPress={() => router.push({ pathname: '/smart-list-form', params: { id: l.id } })}
                accessibilityHint="Long press to edit its rules"
              />
            );
          })}
          <ListItem
            title={data && data.custom.lists.length > 0 ? 'New smart list' : 'Create a smart list'}
            subtitle={data && data.custom.lists.length > 0 ? undefined : 'Save a filter by status, priority, list, tags and due date'}
            icon="funnel-outline"
            tint={c.textMuted}
            chevron
            last
            onPress={() => router.push('/smart-list-form')}
          />
        </Card>

        <SectionHeader title="Views" />
        <Card>
          {VIEWS.map((v, i) => (
            <ListItem key={v.href} title={v.title} subtitle={v.subtitle} icon={v.icon} tint={c[v.tint]} chevron last={i === VIEWS.length - 1} onPress={() => router.push(v.href)} />
          ))}
        </Card>

        <SectionHeader
          title="Lists"
          right={
            <View style={styles.actions}>
              <IconButton icon="folder-open-outline" size={20} color={c.primary} accessibilityLabel="New folder" onPress={() => setPrompt({ kind: 'newFolder' })} />
              <IconButton icon="add" size={24} color={c.primary} accessibilityLabel="New list" onPress={() => router.push('/list-form')} />
            </View>
          }
        />
        <Card>
          {rows.length > 0 ? (
            rows
          ) : (
            <View style={styles.emptyLists}>
              <Text style={[typography.callout, { color: c.textMuted }]}>Create lists for projects and areas of life, and group them into folders.</Text>
              <Pressable onPress={() => router.push('/list-form')} accessibilityRole="button" hitSlop={8}>
                <Text style={[typography.bodyStrong, { color: c.primary }]}>Create your first list</Text>
              </Pressable>
            </View>
          )}
        </Card>

        <Card>
          {SECONDARY_SMART.map((key, i) => {
            const def = SMART_LISTS[key];
            return (
              <ListItem
                key={key}
                title={def.title}
                icon={def.icon as IconName}
                tint={c.muted}
                chevron
                last={i === SECONDARY_SMART.length - 1}
                onPress={() => router.push({ pathname: '/smart/[key]', params: { key } })}
              />
            );
          })}
        </Card>
      </ScrollView>
      <FloatingActions />

      <PromptModal
        visible={prompt !== null}
        title={prompt?.kind === 'renameFolder' ? 'Rename folder' : 'New folder'}
        initialValue={prompt?.kind === 'renameFolder' ? prompt.folder.name : ''}
        placeholder="Folder name"
        confirmLabel={prompt?.kind === 'renameFolder' ? 'Save' : 'Create'}
        onCancel={() => setPrompt(null)}
        onConfirm={(name) => {
          const current = prompt;
          setPrompt(null);
          if (current?.kind === 'renameFolder') void mutate((db) => renameFolder(db, current.folder.id, name));
          else void mutate((db) => createFolder(db, name));
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { padding: spacing.lg, gap: spacing.md, paddingBottom: 140 },
  actions: { flexDirection: 'row', alignItems: 'center', marginRight: -spacing.sm },
  folder: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: spacing.lg, minHeight: 52 },
  emptyLists: { padding: spacing.lg, gap: spacing.md },
});
