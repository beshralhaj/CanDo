import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { ListItem } from '@/components/ui/ListItem';
import { SectionHeader } from '@/components/ui/SectionHeader';
import { ThemedSwitch } from '@/components/ui/ThemedSwitch';
import { getPreference } from '@/db/preferences';
import { useMutation } from '@/hooks/useMutation';
import { applyImport, type ImportResult } from '@/features/import/applyImport';
import { pickExport, type PickedImport } from '@/features/import/importFiles';
import { countImported, type ImportSource } from '@/features/import/importers';
import { borderWidth, radius, spacing, typography } from '@/theme/tokens';
import { useTheme } from '@/theme/useTheme';

const SOURCE_NAMES: Record<ImportSource, string> = { todoist: 'Todoist', ticktick: 'TickTick', notion: 'Notion', markdown: 'Markdown checklist' };

const GUIDES: { app: string; icon: 'checkbox-outline' | 'checkmark-done-outline' | 'document-text-outline'; steps: string }[] = [
  {
    app: 'Todoist',
    icon: 'checkbox-outline',
    steps:
      'On the web: open a project → ⋯ → “Export as template” → “Export as CSV file”. For everything at once, use Settings → Backups → Download (a .zip). Pick the .csv or the .zip here.',
  },
  {
    app: 'TickTick',
    icon: 'checkmark-done-outline',
    steps:
      'On ticktick.com: Settings → Account → Backup → “Generate backup”. Pick the downloaded .csv here. Folders, lists, tags, subtasks, checklists and repeats come across.',
  },
  {
    app: 'Notion',
    icon: 'document-text-outline',
    steps:
      'Open your task database → ⋯ → Export → “Markdown & CSV”. Pick the .zip (or the .csv inside it). Columns named like Name, Status/Done, Due/Date, Priority, Tags and Notes are recognised. Pages with “- [ ]” checklists import too.',
  },
];

/** Bring tasks over from Todoist, TickTick, Notion or any Markdown checklist. */
export default function ImportScreen() {
  const c = useTheme().colors;
  const mutate = useMutation();
  const [picked, setPicked] = useState<PickedImport | null>(null);
  const [includeCompleted, setIncludeCompleted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const choose = async () => {
    setError(null);
    setResult(null);
    try {
      const p = await pickExport();
      if (!p) return;
      if (p.tasks.length === 0) {
        setPicked(null);
        setError('No tasks found in that file. Pick a Todoist, TickTick or Notion export (.csv or .zip), or a Markdown file with “- [ ]” items.');
        return;
      }
      setPicked(p);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const run = async () => {
    if (!picked) return;
    setBusy(true);
    const r = await mutate((db) => applyImport(db, picked.tasks, { includeCompleted, defaultListId: getPreference('defaultListId') }));
    setBusy(false);
    if (r) {
      setResult(r);
      setPicked(null);
    }
  };

  const total = picked ? countImported(picked.tasks) : 0;
  const open = picked ? countImported(picked.tasks.filter((t) => !t.done)) : 0;
  const lists = picked ? new Set(picked.tasks.map((t) => t.list).filter(Boolean)).size : 0;

  return (
    <ScrollView contentContainerStyle={styles.content}>
      <Text style={[typography.callout, { color: c.textMuted }]}>
        Move your tasks into CanDo. Everything is read on this phone; nothing is uploaded. Lists are created by name, and tasks keep their dates, priorities,
        tags, subtasks and repeats where the export has them.
      </Text>

      <Button
        label={picked ? 'Pick a different file' : 'Choose export file'}
        icon="folder-open-outline"
        variant={picked ? 'outline' : 'primary'}
        onPress={() => void choose()}
      />

      {error ? (
        <View style={[styles.note, { borderColor: c.danger }]}>
          <Text style={[typography.callout, { color: c.danger }]}>{error}</Text>
        </View>
      ) : null}

      {result ? (
        <View style={[styles.note, { borderColor: c.success }]}>
          <Ionicons name="checkmark-circle" size={22} color={c.success} />
          <Text style={[typography.bodyStrong, { color: c.text }]}>
            Imported {result.tasks} task{result.tasks === 1 ? '' : 's'}
            {result.lists > 0 ? ` into ${result.lists} new list${result.lists === 1 ? '' : 's'}` : ''}.
          </Text>
          <Button label="Go to my lists" small variant="soft" onPress={() => router.navigate('/lists')} />
        </View>
      ) : null}

      {picked ? (
        <Card padded style={styles.preview}>
          <Text style={[typography.headline, { color: c.text }]}>{picked.sources.map((s) => SOURCE_NAMES[s]).join(' + ')} export</Text>
          <Text style={[typography.caption, { color: c.textMuted }]} numberOfLines={2}>
            {picked.name}
          </Text>
          <Text style={[typography.body, { color: c.text }]}>
            {total} task{total === 1 ? '' : 's'} ({open} open) · {lists} list{lists === 1 ? '' : 's'}
            {picked.files > 1 ? ` · ${picked.files} files` : ''}
            {picked.skipped > 0 ? ` · ${picked.skipped} rows skipped` : ''}
          </Text>
          {picked.tasks.slice(0, 5).map((t, i) => (
            <Text key={i} style={[typography.callout, { color: t.done ? c.textFaint : c.textMuted }]} numberOfLines={1}>
              {t.done ? '✓' : '•'} {t.title}
              {t.list ? `  ·  ${t.list}` : ''}
            </Text>
          ))}
          {picked.tasks.length > 5 ? <Text style={[typography.caption, { color: c.textFaint }]}>…and more</Text> : null}
          <ListItem
            title="Include completed tasks"
            subtitle={`${total - open} done in the export`}
            last
            right={<ThemedSwitch value={includeCompleted} onValueChange={setIncludeCompleted} accessibilityLabel="Include completed tasks" />}
          />
          <Button
            label={`Import ${includeCompleted ? total : open} tasks`}
            icon="download-outline"
            loading={busy}
            disabled={(includeCompleted ? total : open) === 0}
            onPress={() => void run()}
          />
        </Card>
      ) : null}

      <SectionHeader title="How to export" />
      {GUIDES.map((g) => (
        <Card key={g.app} padded style={styles.guide}>
          <View style={styles.guideHead}>
            <Ionicons name={g.icon} size={18} color={c.primary} />
            <Text style={[typography.bodyStrong, { color: c.text }]}>{g.app}</Text>
          </View>
          <Text style={[typography.callout, { color: c.textMuted }]}>{g.steps}</Text>
        </Card>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: spacing.lg, gap: spacing.md, paddingBottom: spacing.xxl },
  note: { borderWidth: borderWidth.card, borderRadius: radius.lg, padding: spacing.md, gap: spacing.sm },
  preview: { gap: spacing.sm },
  guide: { gap: spacing.xs },
  guideHead: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
});
