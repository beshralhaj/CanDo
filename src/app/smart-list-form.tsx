import { Ionicons } from '@expo/vector-icons';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Chip } from '@/components/Chip';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { TextField } from '@/components/ui/TextField';
import { useDbQuery } from '@/hooks/useDbQuery';
import { useMutation } from '@/hooks/useMutation';
import { describeFilter, DUE_PRESETS, sameDue } from '@/features/filters/filters';
import { getLists, type TaskList } from '@/features/lists/listRepository';
import {
  DEFAULT_RULES,
  deleteCustomSmartList,
  getCustomSmartList,
  getCustomSmartListTasks,
  saveCustomSmartList,
  SMART_ICONS,
  type CustomSmartList,
  type SmartRules,
  type SortRule,
  type StatusRule,
} from '@/features/smartlists/customSmartLists';
import { getAllTags } from '@/features/tasks/taskDetailsRepository';
import { PRIORITIES, PRIORITY_LABELS, type Priority, type Tag } from '@/features/tasks/types';
import { readableOn } from '@/theme/color';
import { spacing, SWATCHES, typography } from '@/theme/tokens';
import { useTheme } from '@/theme/useTheme';

const STATUS: readonly { value: StatusRule; label: string }[] = [
  { value: 'open', label: 'To do' },
  { value: 'done', label: 'Done' },
  { value: 'all', label: 'All' },
];
const SORTS: readonly { value: SortRule; label: string }[] = [
  { value: 'due', label: 'Due' },
  { value: 'priority', label: 'Priority' },
  { value: 'created', label: 'Newest' },
  { value: 'title', label: 'A–Z' },
];

/** Create / edit / delete a custom smart list. Route: /smart-list-form?id=… (no id = new). */
export default function SmartListFormScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { data, loading } = useDbQuery(
    async (db) => ({
      existing: id ? await getCustomSmartList(db, id) : null,
      lists: await getLists(db),
      tags: await getAllTags(db),
    }),
    [id],
  );
  if (loading || !data) return null;
  return <SmartListForm key={id ?? 'new'} existing={data.existing} lists={data.lists} tags={data.tags} />;
}

function SmartListForm({ existing, lists, tags }: { existing: CustomSmartList | null; lists: TaskList[]; tags: Tag[] }) {
  const theme = useTheme();
  const c = theme.colors;
  const mutate = useMutation();
  const [name, setName] = useState(existing?.name ?? '');
  const [icon, setIcon] = useState(existing?.icon ?? 'funnel');
  const [color, setColor] = useState(existing?.color ?? SWATCHES[0]);
  const [rules, setRules] = useState<SmartRules>(existing?.rules ?? DEFAULT_RULES);
  const [tagText, setTagText] = useState('');
  const { data: preview } = useDbQuery((db) => getCustomSmartListTasks(db, rules), [JSON.stringify(rules)]);

  const patch = (p: Partial<SmartRules>) => setRules((r) => ({ ...r, ...p }));
  const togglePriority = (p: Priority) =>
    patch({ priorities: rules.priorities.includes(p) ? rules.priorities.filter((x) => x !== p) : [...rules.priorities, p].sort() });
  const toggleList = (listId: string) =>
    patch({ listIds: rules.listIds.includes(listId) ? rules.listIds.filter((x) => x !== listId) : [...rules.listIds, listId] });
  const toggleTag = (t: string) => {
    const has = rules.tags.some((x) => x.toLowerCase() === t.toLowerCase());
    patch({ tags: has ? rules.tags.filter((x) => x.toLowerCase() !== t.toLowerCase()) : [...rules.tags, t] });
  };
  const listNames = new Map(lists.map((l) => [l.id, l.name]));
  const tagOptions = Array.from(new Set([...tags.map((t) => t.name), ...rules.tags]));

  const save = async () => {
    const savedId = await mutate((db) => saveCustomSmartList(db, existing?.id ?? null, { name, icon, color, rules }));
    if (!savedId) return;
    if (existing) router.back();
    else router.replace({ pathname: '/custom/[id]', params: { id: savedId } });
  };

  const remove = () =>
    Alert.alert('Delete smart list?', `“${existing?.name}” is only a saved filter — no tasks are deleted.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () =>
          void mutate((db) => deleteCustomSmartList(db, existing?.id ?? '')).then(() => {
            router.dismissTo('/lists');
          }),
      },
    ]);

  return (
    <>
      <Stack.Screen options={{ title: existing ? 'Edit smart list' : 'New smart list' }} />
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <TextField label="Name" value={name} onChangeText={setName} placeholder="e.g. Work this week, Quick wins" autoFocus={!existing} maxLength={40} />

        <Text style={[typography.overline, { color: c.textMuted }]}>Icon & colour</Text>
        <View style={styles.wrap}>
          {SMART_ICONS.map((i) => (
            <Pressable
              key={i}
              onPress={() => setIcon(i)}
              style={[styles.iconTile, { backgroundColor: icon === i ? color : c.fill }]}
              accessibilityRole="button"
              accessibilityLabel={`Icon ${i}`}
              accessibilityState={{ selected: icon === i }}
            >
              <Ionicons name={i} size={18} color={icon === i ? readableOn(color) : c.textMuted} />
            </Pressable>
          ))}
        </View>
        <View style={styles.wrap}>
          {SWATCHES.map((s) => (
            <Pressable
              key={s}
              onPress={() => setColor(s)}
              style={[styles.swatch, { backgroundColor: s, borderColor: color === s ? c.text : 'transparent' }]}
              accessibilityLabel={`Colour ${s}`}
              accessibilityState={{ selected: color === s }}
            />
          ))}
        </View>

        <Text style={[typography.overline, { color: c.textMuted }]}>Status</Text>
        <SegmentedControl segments={STATUS} value={rules.status} onChange={(status) => patch({ status })} />

        <Text style={[typography.overline, { color: c.textMuted }]}>Priority (none selected = any)</Text>
        <View style={styles.wrap}>
          {PRIORITIES.map((p) => (
            <Chip key={p} label={PRIORITY_LABELS[p]} color={theme.priority[p]} selected={rules.priorities.includes(p)} onPress={() => togglePriority(p)} />
          ))}
        </View>

        <Text style={[typography.overline, { color: c.textMuted }]}>Due date</Text>
        <View style={styles.wrap}>
          {DUE_PRESETS.map((o) => (
            <Chip key={o.label} label={o.label} selected={sameDue(rules.due, o.value)} onPress={() => patch({ due: o.value })} />
          ))}
        </View>

        <Text style={[typography.overline, { color: c.textMuted }]}>Lists (none selected = all)</Text>
        <View style={styles.wrap}>
          {lists.map((l) => (
            <Chip key={l.id} label={l.name} color={l.color ?? undefined} selected={rules.listIds.includes(l.id)} onPress={() => toggleList(l.id)} />
          ))}
        </View>

        <Text style={[typography.overline, { color: c.textMuted }]}>Tags (any of)</Text>
        <View style={styles.wrap}>
          {tagOptions.map((t) => (
            <Chip key={t} label={`#${t}`} selected={rules.tags.some((x) => x.toLowerCase() === t.toLowerCase())} onPress={() => toggleTag(t)} />
          ))}
        </View>
        <TextField
          placeholder="Add another tag and press return"
          value={tagText}
          onChangeText={setTagText}
          onSubmitEditing={() => {
            const t = tagText.trim().replace(/^#/, '');
            if (t && !rules.tags.some((x) => x.toLowerCase() === t.toLowerCase())) patch({ tags: [...rules.tags, t] });
            setTagText('');
          }}
          returnKeyType="done"
          submitBehavior="submit"
        />

        <Text style={[typography.overline, { color: c.textMuted }]}>Sort by</Text>
        <SegmentedControl segments={SORTS} value={rules.sort} onChange={(sort) => patch({ sort })} />

        <Card>
          <View style={styles.preview}>
            <Ionicons name="eye-outline" size={18} color={c.primary} />
            <View style={styles.flex}>
              <Text style={[typography.bodyStrong, { color: c.text }]}>
                {preview ? `${preview.length} matching task${preview.length === 1 ? '' : 's'}` : 'Counting…'}
              </Text>
              <Text style={[typography.caption, { color: c.textMuted }]}>
                {STATUS.find((s) => s.value === rules.status)?.label} · {describeFilter(rules, listNames)}
              </Text>
              {preview?.slice(0, 3).map((t) => (
                <Text key={t.id} style={[typography.caption, { color: c.textFaint }]} numberOfLines={1}>
                  • {t.title}
                </Text>
              ))}
            </View>
          </View>
        </Card>

        <Button label={existing ? 'Save changes' : 'Create smart list'} icon="checkmark" onPress={() => void save()} disabled={!name.trim()} />
        {existing ? <Button label="Delete smart list" variant="ghost" onPress={remove} /> : null}
      </ScrollView>
    </>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { padding: spacing.lg, gap: spacing.md, paddingBottom: spacing.xxxl },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  iconTile: { width: 38, height: 38, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  swatch: { width: 32, height: 32, borderRadius: 16, borderWidth: 3 },
  preview: { flexDirection: 'row', gap: spacing.md, padding: spacing.md, alignItems: 'flex-start' },
});
