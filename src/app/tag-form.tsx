import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { useDbQuery } from '@/hooks/useDbQuery';
import { useMutation } from '@/hooks/useMutation';
import { colorForTag, deleteTag, getTagDetail, saveTag } from '@/features/tasks/taskDetailsRepository';
import type { TagDetail } from '@/features/tasks/types';
import { fontSize, radius, spacing, SWATCHES } from '@/theme/tokens';
import { useTheme } from '@/theme/useTheme';

/** Create (no params) or edit (?id=) a tag: name, colour and notes. */
export default function TagFormScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { data } = useDbQuery(async (db) => (id ? await getTagDetail(db, id) : null), [id ?? '']);
  if (id && !data) return null;
  return <TagForm key={data?.id ?? 'new'} tag={data ?? null} />;
}

function TagForm({ tag }: { tag: TagDetail | null }) {
  const c = useTheme().colors;
  const mutate = useMutation();
  const [name, setName] = useState(tag?.name ?? '');
  const [color, setColor] = useState<string | null>(tag?.color ?? null);
  const [description, setDescription] = useState(tag?.description ?? '');
  const shownColor = color ?? colorForTag(name || 'tag');

  const save = async () => {
    if (!name.trim()) return;
    const id = await mutate((db) => saveTag(db, tag?.id ?? null, { name, color: shownColor, description }));
    if (!id) return;
    if (tag) router.back();
    else router.replace({ pathname: '/tag/[id]', params: { id } });
  };

  const remove = () => {
    if (!tag) return;
    Alert.alert(`Delete “${tag.name}”?`, 'The tag is removed from its tasks. The tasks themselves are kept.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          await mutate((db) => deleteTag(db, tag.id));
          router.dismissTo('/lists');
        },
      },
    ]);
  };

  return (
    <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <Stack.Screen
        options={{
          title: tag ? 'Edit tag' : 'New tag',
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
        placeholder="Tag name, e.g. Studying"
        placeholderTextColor={c.textFaint}
        autoFocus={!tag}
        style={[styles.input, { color: c.text, borderColor: c.border, backgroundColor: c.surface }]}
      />

      <Text style={[styles.label, { color: c.textMuted }]}>Notes</Text>
      <TextInput
        value={description}
        onChangeText={setDescription}
        placeholder="What this tag is for, goals, links… (optional)"
        placeholderTextColor={c.textFaint}
        multiline
        textAlignVertical="top"
        style={[styles.input, styles.notes, { color: c.text, borderColor: c.border, backgroundColor: c.surface }]}
      />

      <Text style={[styles.label, { color: c.textMuted }]}>Colour</Text>
      <View style={styles.swatches}>
        {SWATCHES.map((swatch) => (
          <Pressable
            key={swatch}
            onPress={() => setColor(swatch)}
            style={[styles.swatch, { backgroundColor: swatch, borderColor: shownColor === swatch ? c.text : 'transparent' }]}
            accessibilityRole="radio"
            accessibilityState={{ selected: shownColor === swatch }}
            accessibilityLabel={`Colour ${swatch}`}
          />
        ))}
      </View>

      {tag ? (
        <Pressable onPress={remove} style={[styles.delete, { borderColor: c.danger }]} accessibilityRole="button">
          <Text style={[styles.deleteText, { color: c.danger }]}>Delete tag</Text>
        </Pressable>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: spacing.lg },
  save: { fontSize: fontSize.md, fontWeight: '700' },
  input: { borderWidth: 1, borderRadius: radius.md, paddingHorizontal: spacing.md, paddingVertical: spacing.md, fontSize: fontSize.lg },
  notes: { minHeight: 120, fontSize: fontSize.md },
  label: { fontSize: fontSize.sm, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.6, marginTop: spacing.xl, marginBottom: spacing.sm },
  swatches: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md },
  swatch: { width: 36, height: 36, borderRadius: 18, borderWidth: 3 },
  delete: { marginTop: spacing.xxl, borderWidth: 1, borderRadius: radius.md, padding: spacing.md, alignItems: 'center' },
  deleteText: { fontSize: fontSize.md, fontWeight: '700' },
});
