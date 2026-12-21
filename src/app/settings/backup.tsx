import { Ionicons } from '@expo/vector-icons';
import { format } from 'date-fns';
import { useSQLiteContext } from 'expo-sqlite';
import { useState } from 'react';
import { Alert, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { restoreBackup } from '@/features/backup/backup';
import { exportBackup, exportDatabaseFile, pickBackup } from '@/features/backup/backupFiles';
import { pendingChangeCount } from '@/features/sync/outbox';
import { useDbQuery } from '@/hooks/useDbQuery';
import { invalidateData } from '@/stores/dataStore';
import { alpha } from '@/theme/color';
import { radius, size, spacing, typography } from '@/theme/tokens';
import { useTheme } from '@/theme/useTheme';

export default function BackupScreen() {
  const theme = useTheme();
  const c = theme.colors;
  const db = useSQLiteContext();
  const [busy, setBusy] = useState<'export' | 'import' | 'db' | null>(null);
  const { data: pending } = useDbQuery((d) => pendingChangeCount(d), []);
  const [last, setLast] = useState<string | null>(null);

  const doExport = async () => {
    setBusy('export');
    try {
      const s = await exportBackup(db);
      setLast(`Exported ${s.tasks} tasks, ${s.lists} lists and ${s.habits} habits (${s.totalRows} records).`);
    } catch (e) {
      Alert.alert('Export failed', e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  const doExportDb = async () => {
    setBusy('db');
    try {
      const bytes = await exportDatabaseFile(db);
      setLast(`Exported the database file (${(bytes / 1024 / 1024).toFixed(1)} MB).`);
    } catch (e) {
      Alert.alert('Export failed', e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  const doImport = async () => {
    setBusy('import');
    try {
      const picked = await pickBackup();
      if (!picked) return;
      const { backup, summary } = picked;
      Alert.alert(
        'Replace all data?',
        `This backup from ${format(new Date(summary.exportedAt), 'MMM d, yyyy HH:mm')} contains ${summary.tasks} tasks, ${summary.lists} lists and ${summary.habits} habits.\n\nEverything currently in CanDo will be replaced. This can’t be undone — export first if unsure.`,
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Replace',
            style: 'destructive',
            onPress: () => {
              setBusy('import');
              restoreBackup(db, backup)
                .then((rows) => {
                  invalidateData();
                  setLast(`Restored ${rows} records.`);
                  Alert.alert('Restore complete', `${summary.tasks} tasks are back.`);
                })
                .catch((e: unknown) => Alert.alert('Restore failed', `${e instanceof Error ? e.message : String(e)}\n\nYour existing data was left unchanged.`))
                .finally(() => setBusy(null));
            },
          },
        ],
      );
    } catch (e) {
      Alert.alert('Can’t read that file', e instanceof Error ? e.message : String(e));
    } finally {
      setBusy((b) => (b === 'import' ? null : b));
    }
  };

  return (
    <ScrollView contentContainerStyle={styles.content}>
      <Card padded>
        <View style={styles.row}>
          <View style={[styles.icon, { backgroundColor: alpha(c.primary, 0.12) }]}>
            <Ionicons name="share-outline" size={22} color={c.primary} />
          </View>
          <View style={styles.flex}>
            <Text style={[typography.bodyStrong, { color: c.text }]}>Export backup</Text>
            <Text style={[typography.caption, { color: c.textMuted }]}>
              Saves everything — tasks, lists, habits, focus history, Kova chats — as one JSON file you can keep in Drive, Files or email.
            </Text>
          </View>
        </View>
        <Button
          label="Export"
          icon="download-outline"
          loading={busy === 'export'}
          disabled={busy !== null}
          onPress={() => void doExport()}
          style={styles.btn}
        />
      </Card>

      <Card padded>
        <View style={styles.row}>
          <View style={[styles.icon, { backgroundColor: alpha(c.warning, 0.14) }]}>
            <Ionicons name="refresh-circle-outline" size={22} color={c.warning} />
          </View>
          <View style={styles.flex}>
            <Text style={[typography.bodyStrong, { color: c.text }]}>Restore from backup</Text>
            <Text style={[typography.caption, { color: c.textMuted }]}>
              Pick a CanDo backup file. You’ll see what it contains and confirm before anything is replaced.
            </Text>
          </View>
        </View>
        <Button
          label="Choose file"
          icon="folder-open-outline"
          variant="outline"
          loading={busy === 'import'}
          disabled={busy !== null}
          onPress={() => void doImport()}
          style={styles.btn}
        />
      </Card>

      {/* The raw .db copy needs a real file path, which only the phone apps have. */}
      {Platform.OS === 'web' ? null : (
        <Card padded>
          <View style={styles.row}>
            <View style={[styles.icon, { backgroundColor: alpha(c.accent, 0.14) }]}>
              <Ionicons name="server-outline" size={22} color={c.accent} />
            </View>
            <View style={styles.flex}>
              <Text style={[typography.bodyStrong, { color: c.text }]}>Export database file (.db)</Text>
              <Text style={[typography.caption, { color: c.textMuted }]}>
                The raw SQLite database, for spreadsheets, scripts or DB Browser for SQLite. Export only — restore uses the JSON backup above.
              </Text>
            </View>
          </View>
          <Button
            label="Export .db"
            icon="code-download-outline"
            variant="outline"
            loading={busy === 'db'}
            disabled={busy !== null}
            onPress={() => void doExportDb()}
            style={styles.btn}
          />
        </Card>
      )}

      {last ? (
        <View style={[styles.note, { backgroundColor: alpha(c.success, 0.1) }]}>
          <Ionicons name="checkmark-circle" size={16} color={c.success} />
          <Text style={[typography.callout, styles.flex, { color: c.text }]}>{last}</Text>
        </View>
      ) : null}

      <View style={[styles.note, { backgroundColor: c.fill }]}>
        <Ionicons name="shield-checkmark-outline" size={16} color={c.textMuted} />
        <Text style={[typography.caption, styles.flex, { color: c.textMuted }]}>
          Backups never include your AI API keys or app-lock PIN — those stay in the device keystore. Attachment and voice-note files aren’t embedded; their
          records are kept.{pending ? ` ${pending} changes are recorded locally and ready for a future sync.` : ''}
        </Text>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { padding: spacing.lg, gap: spacing.md, paddingBottom: spacing.xxxl },
  row: { flexDirection: 'row', gap: spacing.md },
  icon: { width: size.tap, height: size.tap, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
  btn: { marginTop: spacing.md, alignSelf: 'flex-start' },
  note: { flexDirection: 'row', gap: spacing.sm, padding: spacing.md, borderRadius: radius.md },
});
