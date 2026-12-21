import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Button } from '@/components/ui/Button';
import { Sheet } from '@/components/ui/Sheet';
import { getPreference, setPreference } from '@/db/preferences';
import { accountAvailable, useAccount } from '@/features/account/account';
import { useDataStore } from '@/stores/dataStore';
import { radius, size, spacing, typography } from '@/theme/tokens';
import { useTheme } from '@/theme/useTheme';

const countTasks = async (db: ReturnType<typeof useSQLiteContext>): Promise<number> =>
  (await db.getFirstAsync<{ n: number }>('SELECT COUNT(*) AS n FROM tasks WHERE deleted_at IS NULL'))?.n ?? 0;

/**
 * Accounts are optional. The first time someone adds a task while signed out, offer sync once,
 * with an equally clear "No thanks". Whatever they choose, it never asks again.
 */
export function SyncPrompt() {
  const db = useSQLiteContext();
  const version = useDataStore((s) => s.version);
  const email = useAccount((s) => s.email);
  const [visible, setVisible] = useState(false);
  const baseline = useRef<number | null>(null);
  const eligible = !email && accountAvailable() && !getPreference('syncPromptSeen');

  useEffect(() => {
    if (!eligible || visible) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    void countTasks(db)
      .then((n) => {
        if (cancelled) return;
        if (baseline.current === null) baseline.current = n;
        else if (n > baseline.current) {
          // Let the add sheet or keyboard close first.
          timer = setTimeout(() => setVisible(true), 700);
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [db, version, eligible, visible]);

  const close = (signIn: boolean) => {
    setPreference('syncPromptSeen', true);
    setVisible(false);
    if (signIn) router.push('/settings/account');
  };

  const theme = useTheme();
  const c = theme.colors;
  return (
    <Sheet visible={visible} onClose={() => close(false)}>
      <View style={styles.body}>
        <View style={[styles.badge, { backgroundColor: c.primarySoft }]}>
          <Ionicons name="sync-outline" size={size.icon.lg} color={c.primary} />
        </View>
        <Text style={[typography.title3, styles.center, { color: c.text }]} accessibilityRole="header">
          Log in to sync?
        </Text>
        <Text style={[typography.callout, styles.center, { color: c.textMuted }]}>
          A free CanDo account keeps your tasks backed up and in sync on your other phones, tablets and computers, end-to-end encrypted. It’s optional: CanDo
          works fully offline without one.
        </Text>
        <View style={styles.buttons}>
          <Button label="Log in or sign up" icon="person-circle-outline" onPress={() => close(true)} />
          <Button label="No thanks" variant="outline" onPress={() => close(false)} accessibilityLabel="No thanks, keep using CanDo without an account" />
        </View>
        <Text style={[typography.caption, styles.center, { color: c.textFaint }]}>You can turn on sync any time in Settings → Account & sync.</Text>
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  body: { paddingHorizontal: spacing.xl, paddingTop: spacing.md, paddingBottom: spacing.sm, gap: spacing.md, alignItems: 'center' },
  badge: { width: size.iconBadge - spacing.md, height: size.iconBadge - spacing.md, borderRadius: radius.lg, alignItems: 'center', justifyContent: 'center' },
  center: { textAlign: 'center' },
  buttons: { alignSelf: 'stretch', gap: spacing.sm, marginTop: spacing.xs },
});
