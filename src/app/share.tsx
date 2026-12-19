import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useIncomingShare } from 'expo-sharing';
import { useMemo, useState } from 'react';
import { Linking, ScrollView, StyleSheet, Text, View } from 'react-native';

import { previewTokens, TokenChips } from '@/components/QuickAddBar';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { TextField } from '@/components/ui/TextField';
import { getPreference } from '@/db/preferences';
import { useMutation } from '@/hooks/useMutation';
import { draftFromShared } from '@/features/share/sharedText';
import { parseTaskInput } from '@/features/tasks/nlp/parseTaskInput';
import { createTaskFromText } from '@/features/tasks/taskRepository';
import { spacing, typography } from '@/theme/tokens';
import { useTheme } from '@/theme/useTheme';

/** Opened from the Android share sheet ("Share → CanDo"): turns shared text or a link into a task. */
export default function ShareScreen() {
  const c = useTheme().colors;
  const mutate = useMutation();
  const { sharedPayloads, clearSharedPayloads } = useIncomingShare();
  const draft = useMemo(
    () => draftFromShared(sharedPayloads.filter((p) => p.shareType === 'text' || p.shareType === 'url').map((p) => p.value)),
    [sharedPayloads],
  );
  const [edited, setEdited] = useState<string | null>(null);
  const title = edited ?? draft.title;
  const [busy, setBusy] = useState(false);
  const files = sharedPayloads.filter((p) => p.shareType !== 'text' && p.shareType !== 'url').length;

  const close = () => {
    clearSharedPayloads();
    if (router.canGoBack()) router.back();
    else router.replace('/');
  };

  const add = async () => {
    setBusy(true);
    const id = await mutate((db) => createTaskFromText(db, title, { listId: getPreference('defaultListId'), notes: draft.notes }));
    setBusy(false);
    if (id) {
      clearSharedPayloads();
      router.replace({ pathname: '/task/[id]', params: { id } });
    }
  };

  if (sharedPayloads.length === 0) {
    return (
      <View style={styles.center}>
        <Text style={[typography.callout, { color: c.textMuted }]}>Nothing was shared. Use “Share → CanDo” in another app.</Text>
        <Button label="Close" variant="soft" onPress={close} />
      </View>
    );
  }

  return (
    <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <TextField
        label="Task"
        value={title}
        onChangeText={setEdited}
        autoFocus
        placeholder="What needs doing?"
        hint="Add a date like “friday 5pm” or #tag if you want."
      />
      <TokenChips tokens={previewTokens(parseTaskInput(title))} />
      {draft.notes ? (
        <Card padded style={styles.notes}>
          <Text style={[typography.caption, { color: c.textMuted }]}>SAVED AS NOTES</Text>
          <Text style={[typography.callout, { color: c.text }]} numberOfLines={12}>
            {draft.notes}
          </Text>
        </Card>
      ) : null}
      {draft.link ? (
        <Button label="Open link" icon="open-outline" variant="outline" small onPress={() => draft.link && void Linking.openURL(draft.link)} />
      ) : null}
      {files > 0 ? (
        <View style={styles.row}>
          <Ionicons name="information-circle-outline" size={16} color={c.textMuted} />
          <Text style={[typography.caption, { color: c.textMuted, flex: 1 }]}>Files can’t be shared into CanDo yet; only the text was kept.</Text>
        </View>
      ) : null}
      <Button label="Add task" icon="add" loading={busy} disabled={!title.trim()} onPress={() => void add()} />
      <Button label="Cancel" variant="ghost" onPress={close} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: spacing.lg, gap: spacing.md },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.md, padding: spacing.xl },
  notes: { gap: spacing.xs },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
});
