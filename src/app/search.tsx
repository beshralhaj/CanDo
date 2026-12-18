import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useDeferredValue, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { EmptyState } from '@/components/EmptyState';
import { Card } from '@/components/ui/Card';
import { ListItem } from '@/components/ui/ListItem';
import { SectionHeader } from '@/components/ui/SectionHeader';
import { useDbQuery } from '@/hooks/useDbQuery';
import { search } from '@/features/search/searchRepository';
import { formatDue } from '@/features/tasks/format';
import { radius, spacing, typography } from '@/theme/tokens';
import { useTheme } from '@/theme/useTheme';

/** Renders "…before [match] after…" with the bracketed parts highlighted. */
function Highlighted({ text }: { text: string }) {
  const theme = useTheme();
  const parts = text.split(/(\[[^\]]*\])/g);
  return (
    <Text style={[typography.caption, { color: theme.colors.textMuted }]} numberOfLines={2}>
      {parts.map((p, i) =>
        p.startsWith('[') && p.endsWith(']') ? (
          <Text key={i} style={{ color: theme.colors.text, fontWeight: '700', backgroundColor: theme.colors.primarySoft }}>
            {p.slice(1, -1)}
          </Text>
        ) : (
          p
        ),
      )}
    </Text>
  );
}

export default function SearchScreen() {
  const theme = useTheme();
  const c = theme.colors;
  const [query, setQuery] = useState('');
  const deferred = useDeferredValue(query.trim());
  const { data } = useDbQuery((db) => (deferred.length > 0 ? search(db, deferred) : Promise.resolve(null)), [deferred]);
  const total = data ? data.tasks.length + data.comments.length + data.lists.length + data.habits.length : 0;

  return (
    <View style={styles.flex}>
      <View style={styles.bar}>
        <View style={[styles.field, { backgroundColor: c.fill }]}>
          <Ionicons name="search" size={18} color={c.textMuted} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            autoFocus
            placeholder="Search tasks, notes, tags, comments…"
            placeholderTextColor={c.textFaint}
            returnKeyType="search"
            autoCorrect={false}
            style={[typography.body, styles.input, { color: c.text }]}
            accessibilityLabel="Search"
          />
          {query ? (
            <Pressable onPress={() => setQuery('')} hitSlop={10} accessibilityLabel="Clear search">
              <Ionicons name="close-circle" size={18} color={c.textFaint} />
            </Pressable>
          ) : null}
        </View>
      </View>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">
        {!deferred ? (
          <EmptyState icon="search-outline" title="Find anything" message="Search runs instantly on your device across task titles, notes, #tags, comments, lists and habits." />
        ) : data && total === 0 ? (
          <EmptyState icon="file-tray-outline" title="No matches" message={`Nothing found for “${deferred}”.`} />
        ) : null}

        {data && data.tasks.length > 0 ? (
          <>
            <SectionHeader title={`Tasks · ${data.tasks.length}`} />
            <Card>
              {data.tasks.map((t, i) => {
                const due = formatDue(t.dueAt, t.isAllDay);
                return (
                  <Pressable
                    key={t.id}
                    onPress={() => router.push({ pathname: '/task/[id]', params: { id: t.id } })}
                    style={({ pressed }) => [styles.row, { borderBottomColor: c.border }, i === data.tasks.length - 1 && styles.last, pressed && { backgroundColor: c.fill }]}
                    accessibilityRole="button"
                  >
                    <Ionicons name={t.status === 1 ? 'checkmark-circle' : 'ellipse-outline'} size={20} color={t.status === 1 ? c.success : theme.priority[t.priority]} />
                    <View style={styles.flex}>
                      <Text style={[typography.body, { color: t.status === 1 ? c.textMuted : c.text }]} numberOfLines={2}>
                        {t.title}
                      </Text>
                      {data.snippets[t.id] ? <Highlighted text={data.snippets[t.id]} /> : null}
                      <Text style={[typography.caption, { color: c.textFaint }]} numberOfLines={1}>
                        {[t.listName, due?.label, ...t.tags.map((g) => `#${g.name}`)].filter(Boolean).join(' · ')}
                      </Text>
                    </View>
                  </Pressable>
                );
              })}
            </Card>
          </>
        ) : null}

        {data && data.comments.length > 0 ? (
          <>
            <SectionHeader title={`Comments · ${data.comments.length}`} />
            <Card>
              {data.comments.map((cm, i) => (
                <Pressable
                  key={`${cm.taskId}-${i}`}
                  onPress={() => router.push({ pathname: '/task/[id]', params: { id: cm.taskId } })}
                  style={({ pressed }) => [styles.row, { borderBottomColor: c.border }, i === data.comments.length - 1 && styles.last, pressed && { backgroundColor: c.fill }]}
                  accessibilityRole="button"
                >
                  <Ionicons name="chatbubble-outline" size={18} color={c.textMuted} />
                  <View style={styles.flex}>
                    <Text style={[typography.callout, { color: c.text, fontWeight: '600' }]} numberOfLines={1}>
                      {cm.taskTitle}
                    </Text>
                    <Highlighted text={cm.snippet} />
                  </View>
                </Pressable>
              ))}
            </Card>
          </>
        ) : null}

        {data && data.lists.length > 0 ? (
          <>
            <SectionHeader title="Lists" />
            <Card>
              {data.lists.map((l, i) => (
                <ListItem key={l.id} title={l.name} dot={l.color ?? c.primary} chevron last={i === data.lists.length - 1} onPress={() => router.push({ pathname: '/list/[id]', params: { id: l.id } })} />
              ))}
            </Card>
          </>
        ) : null}

        {data && data.habits.length > 0 ? (
          <>
            <SectionHeader title="Habits" />
            <Card>
              {data.habits.map((h, i) => (
                <ListItem key={h.id} title={h.name} icon="leaf-outline" chevron last={i === data.habits.length - 1} onPress={() => router.push({ pathname: '/habits/[id]', params: { id: h.id } })} />
              ))}
            </Card>
          </>
        ) : null}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  bar: { paddingHorizontal: spacing.lg, paddingBottom: spacing.sm },
  field: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, borderRadius: radius.md, paddingHorizontal: spacing.md, minHeight: 46 },
  input: { flex: 1, paddingVertical: spacing.sm },
  content: { padding: spacing.lg, paddingTop: spacing.sm, gap: spacing.sm, paddingBottom: spacing.xxxl },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.md, paddingHorizontal: spacing.lg, paddingVertical: spacing.md, borderBottomWidth: StyleSheet.hairlineWidth },
  last: { borderBottomWidth: 0 },
});
