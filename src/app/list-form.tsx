import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { Chip } from '@/components/Chip';
import { useDbQuery } from '@/hooks/useDbQuery';
import { useMutation } from '@/hooks/useMutation';
import {
  createList,
  deleteList,
  getFolders,
  getList,
  restoreList,
  updateList,
  type Folder,
  type TaskList,
} from '@/features/lists/listRepository';
import { showUndo } from '@/stores/undoStore';
import { fontSize, radius, spacing, SWATCHES } from '@/theme/tokens';
import { useTheme } from '@/theme/useTheme';

/** Create (no params), create inside a folder (?folderId=) or edit (?id=) a list. */
export default function ListFormScreen() {
  const params = useLocalSearchParams<{ id?: string; folderId?: string }>();
  const editingId = params.id ?? null;
  const { data } = useDbQuery(
    async (db) => ({ folders: await getFolders(db), list: editingId ? await getList(db, editingId) : null }),
    [editingId],
  );
  if (!data || (editingId && !data.list)) return null;
  return (
    <ListForm
      key={data.list?.id ?? 'new'}
      list={data.list}
      folders={data.folders}
      initialFolderId={data.list ? data.list.folderId : (params.folderId ?? null)}
    />
  );
}

function ListForm({ list, folders, initialFolderId }: { list: TaskList | null; folders: Folder[]; initialFolderId: string | null }) {
  const theme = useTheme();
  const mutate = useMutation();
  const editingId = list?.id ?? null;
  const [name, setName] = useState(list?.name ?? '');
  const [color, setColor] = useState<string | null>(list ? list.color : SWATCHES[0]);
  const [folderId, setFolderId] = useState<string | null>(initialFolderId);

  const save = async () => {
    const input = { name: name.trim(), color, folderId };
    if (!input.name) return;
    if (editingId) {
      await mutate((db) => updateList(db, editingId, input));
      router.back();
    } else {
      const id = await mutate((db) => createList(db, input));
      if (id) router.replace({ pathname: '/list/[id]', params: { id } });
    }
  };

  const remove = () => {
    if (!editingId) return;
    Alert.alert('Delete list?', 'Its tasks move to the Trash, where you can restore them.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          const stamp = await mutate((db) => deleteList(db, editingId));
          if (stamp === undefined) return;
          showUndo(`Deleted list “${name}”`, async () => {
            await mutate((db) => restoreList(db, editingId, stamp));
          });
          router.dismissTo('/');
        },
      },
    ]);
  };

  const c = theme.colors;
  return (
    <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <Stack.Screen
        options={{
          title: editingId ? 'Edit list' : 'New list',
          headerRight: () => (
            <Pressable onPress={() => void save()} disabled={!name.trim()} hitSlop={10} accessibilityRole="button">
              <Text style={[styles.save, { color: name.trim() ? c.primary : c.textFaint }]}>Save</Text>
            </Pressable>
          ),
        }}
      />
      <TextInput
        value={name}
        onChangeText={setName}
        placeholder="List name"
        placeholderTextColor={c.textFaint}
        autoFocus={!editingId}
        onSubmitEditing={() => void save()}
        style={[styles.input, { color: c.text, borderColor: c.border, backgroundColor: c.surface }]}
      />

      <Text style={[styles.label, { color: c.textMuted }]}>Colour</Text>
      <View style={styles.swatches}>
        {SWATCHES.map((swatch) => (
          <Pressable
            key={swatch}
            onPress={() => setColor(swatch)}
            style={[styles.swatch, { backgroundColor: swatch, borderColor: color === swatch ? c.text : 'transparent' }]}
            accessibilityRole="radio"
            accessibilityState={{ selected: color === swatch }}
            accessibilityLabel={`Colour ${swatch}`}
          />
        ))}
      </View>

      <Text style={[styles.label, { color: c.textMuted }]}>Folder</Text>
      <View style={styles.wrap}>
        <Chip label="None" selected={folderId === null} onPress={() => setFolderId(null)} />
        {folders.map((folder) => (
          <Chip key={folder.id} label={folder.name} selected={folderId === folder.id} onPress={() => setFolderId(folder.id)} />
        ))}
      </View>

      {list && !list.isSystem ? (
        <Pressable onPress={remove} style={[styles.delete, { borderColor: c.danger }]} accessibilityRole="button">
          <Text style={[styles.deleteText, { color: c.danger }]}>Delete list</Text>
        </Pressable>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: spacing.lg },
  save: { fontSize: fontSize.md, fontWeight: '700' },
  input: { borderWidth: 1, borderRadius: radius.md, paddingHorizontal: spacing.md, paddingVertical: spacing.md, fontSize: fontSize.lg },
  label: { fontSize: fontSize.sm, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.6, marginTop: spacing.xl, marginBottom: spacing.sm },
  swatches: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md },
  swatch: { width: 36, height: 36, borderRadius: 18, borderWidth: 3 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap' },
  delete: { marginTop: spacing.xxl, borderWidth: 1, borderRadius: radius.md, padding: spacing.md, alignItems: 'center' },
  deleteText: { fontSize: fontSize.md, fontWeight: '700' },
});
