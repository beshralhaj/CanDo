import { Ionicons } from '@expo/vector-icons';
import { FlashList } from '@shopify/flash-list';
import { router } from 'expo-router';
import { useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';

import { EmptyState } from '@/components/EmptyState';
import { ListPickerModal } from '@/components/ListPickerModal';
import { PromptModal } from '@/components/PromptModal';
import { useDbQuery } from '@/hooks/useDbQuery';
import { useMutation } from '@/hooks/useMutation';
import { getLists } from '@/features/lists/listRepository';
import {
  countTemplateTasks,
  deleteTemplate,
  getTemplates,
  instantiateTemplate,
  renameTemplate,
  type Template,
} from '@/features/templates/templateRepository';
import { fontSize, radius, spacing } from '@/theme/tokens';
import { useTheme } from '@/theme/useTheme';

export default function TemplatesScreen() {
  const theme = useTheme();
  const mutate = useMutation();
  const [using, setUsing] = useState<Template | null>(null);
  const [renaming, setRenaming] = useState<Template | null>(null);
  const { data } = useDbQuery(async (db) => ({ templates: await getTemplates(db), lists: await getLists(db) }), []);

  const openMenu = (template: Template) =>
    Alert.alert(template.name, undefined, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => void mutate((db) => deleteTemplate(db, template.id)),
      },
      { text: 'Rename', onPress: () => setRenaming(template) },
    ]);

  return (
    <View style={styles.flex}>
      <FlashList
        data={data?.templates ?? []}
        keyExtractor={(t) => t.id}
        contentContainerStyle={styles.content}
        ListHeaderComponent={
          <Text style={[styles.intro, { color: theme.colors.textMuted }]}>
            Open any task and tap the copy icon to save it — with its subtasks, checklist and tags — as a template.
          </Text>
        }
        ListEmptyComponent={<EmptyState icon="copy-outline" title="No templates yet" />}
        renderItem={({ item }) => {
          const count = countTemplateTasks(item.root);
          return (
            <Pressable
              onPress={() => setUsing(item)}
              onLongPress={() => openMenu(item)}
              style={({ pressed }) => [
                styles.card,
                { backgroundColor: pressed ? theme.colors.surfaceAlt : theme.colors.surface, borderColor: theme.colors.border },
              ]}
              accessibilityRole="button"
              accessibilityHint="Creates tasks from this template. Long press for options."
            >
              <Ionicons name="copy" size={22} color={theme.colors.primary} />
              <View style={styles.cardBody}>
                <Text style={[styles.name, { color: theme.colors.text }]} numberOfLines={1}>
                  {item.name}
                </Text>
                <Text style={[styles.meta, { color: theme.colors.textFaint }]}>
                  {count} task{count === 1 ? '' : 's'}
                  {item.root.checklist.length ? ` · ${item.root.checklist.length} checklist items` : ''}
                  {item.root.tags.length ? ` · #${item.root.tags.join(' #')}` : ''}
                </Text>
              </View>
              <Ionicons name="add-circle-outline" size={24} color={theme.colors.primary} />
            </Pressable>
          );
        }}
      />
      <ListPickerModal
        visible={using !== null}
        lists={data?.lists ?? []}
        selectedId={null}
        title="Create in list"
        onClose={() => setUsing(null)}
        onSelect={async (list) => {
          const template = using;
          setUsing(null);
          if (!template) return;
          const rootId = await mutate((db) => instantiateTemplate(db, template, list.id));
          if (rootId) router.push({ pathname: '/task/[id]', params: { id: rootId } });
        }}
      />
      <PromptModal
        visible={renaming !== null}
        title="Rename template"
        initialValue={renaming?.name ?? ''}
        onCancel={() => setRenaming(null)}
        onConfirm={(name) => {
          const template = renaming;
          setRenaming(null);
          if (template) void mutate((db) => renameTemplate(db, template.id, name));
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { padding: spacing.lg },
  intro: { fontSize: fontSize.sm, lineHeight: 19, marginBottom: spacing.lg },
  card: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, padding: spacing.lg, borderRadius: radius.lg, borderWidth: 1, marginBottom: spacing.sm },
  cardBody: { flex: 1 },
  name: { fontSize: fontSize.md, fontWeight: '700' },
  meta: { fontSize: fontSize.xs, marginTop: 2 },
});
