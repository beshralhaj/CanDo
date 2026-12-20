import { Ionicons } from '@expo/vector-icons';
import { formatDistanceToNow } from 'date-fns';
import { useSQLiteContext } from 'expo-sqlite';
import { useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { EmptyState } from '@/components/EmptyState';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { TextField } from '@/components/ui/TextField';
import { ThemedSwitch } from '@/components/ui/ThemedSwitch';
import { useDbQuery } from '@/hooks/useDbQuery';
import { useMutation } from '@/hooks/useMutation';
import {
  addSubscription,
  deleteSubscription,
  getSubscriptions,
  syncSubscription,
  updateSubscription,
  type CalendarSubscription,
} from '@/features/calendar/calendarRepository';
import { invalidateData } from '@/stores/dataStore';
import { borderWidth, radius, spacing, SWATCHES, typography } from '@/theme/tokens';
import { useTheme } from '@/theme/useTheme';

export default function CalendarsScreen() {
  const theme = useTheme();
  const c = theme.colors;
  const db = useSQLiteContext();
  const mutate = useMutation();
  const { data } = useDbQuery((d) => getSubscriptions(d), []);
  const [url, setUrl] = useState('');
  const [name, setName] = useState('');
  const [color, setColor] = useState<string>(SWATCHES[4] ?? SWATCHES[0]);
  const [adding, setAdding] = useState(false);
  const [syncing, setSyncing] = useState<string | null>(null);

  const add = async () => {
    setAdding(true);
    try {
      const id = await addSubscription(db, { name: name.trim() || 'Calendar', url, color });
      setUrl('');
      setName('');
      invalidateData();
      try {
        const n = await syncSubscription(db, id, true);
        Alert.alert('Subscribed', `${n} events imported.`);
      } catch (e) {
        Alert.alert('Subscribed, but the first sync failed', e instanceof Error ? e.message : String(e));
      }
    } catch (e) {
      Alert.alert('Can’t add calendar', e instanceof Error ? e.message : String(e));
    } finally {
      invalidateData();
      setAdding(false);
    }
  };

  const sync = async (sub: CalendarSubscription) => {
    setSyncing(sub.id);
    try {
      await syncSubscription(db, sub.id, true);
    } catch (e) {
      Alert.alert('Sync failed', e instanceof Error ? e.message : String(e));
    } finally {
      invalidateData();
      setSyncing(null);
    }
  };

  return (
    <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <Card padded>
        <Text style={[typography.bodyStrong, { color: c.text }]}>Add a calendar feed</Text>
        <Text style={[typography.caption, styles.mb, { color: c.textMuted }]}>
          Paste a public or secret iCal link (https:// or webcal://) from Google Calendar, Outlook, school or sports schedules. Events are read-only and refresh
          automatically.
        </Text>
        <View style={styles.form}>
          <TextField
            value={url}
            onChangeText={setUrl}
            placeholder="https://…/basic.ics"
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
            accessibilityLabel="Calendar URL"
          />
          <TextField value={name} onChangeText={setName} placeholder="Name (optional — read from the feed)" maxLength={40} accessibilityLabel="Calendar name" />
          <View style={styles.swatches}>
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
          <Button label="Subscribe" icon="add" loading={adding} disabled={!url.trim()} onPress={() => void add()} />
        </View>
      </Card>

      {data && data.length === 0 ? (
        <EmptyState
          icon="calendar-outline"
          title="No subscriptions yet"
          message="Subscribed events appear in the Calendar tab next to your tasks, and Kova schedules around them."
        />
      ) : null}

      {(data ?? []).map((sub) => (
        <Card key={sub.id} padded>
          <View style={styles.subHead}>
            <View style={[styles.dot, { backgroundColor: sub.color ?? c.accent }]} />
            <Text style={[typography.bodyStrong, styles.flex, { color: c.text }]} numberOfLines={1}>
              {sub.name}
            </Text>
            <ThemedSwitch
              value={sub.enabled}
              onValueChange={(v) => void mutate((d) => updateSubscription(d, sub.id, { enabled: v }))}
              accessibilityLabel={`Show ${sub.name}`}
            />
          </View>
          <Text style={[typography.caption, { color: c.textFaint }]} numberOfLines={1}>
            {sub.url.startsWith('google://') ? 'Google Calendar' : sub.url.replace(/^https?:\/\//, '').slice(0, 60)}
          </Text>
          <Text style={[typography.caption, { color: sub.lastError ? c.danger : c.textMuted }]}>
            {sub.lastError
              ? `⚠ ${sub.lastError}`
              : sub.lastSyncedAt
                ? `${sub.eventCount} events · synced ${formatDistanceToNow(sub.lastSyncedAt, { addSuffix: true })}`
                : 'Not synced yet'}
          </Text>
          <View style={styles.actions}>
            <Button label="Sync now" icon="refresh" small variant="soft" loading={syncing === sub.id} onPress={() => void sync(sub)} />
            <Button
              label="Remove"
              small
              variant="ghost"
              onPress={() =>
                Alert.alert('Remove calendar?', `${sub.name} and its ${sub.eventCount} events are removed from CanDo.`, [
                  { text: 'Cancel', style: 'cancel' },
                  { text: 'Remove', style: 'destructive', onPress: () => void mutate((d) => deleteSubscription(d, sub.id)) },
                ])
              }
            />
          </View>
        </Card>
      ))}
      <View style={[styles.note, { backgroundColor: c.fill }]}>
        <Ionicons name="lock-closed-outline" size={14} color={c.textMuted} />
        <Text style={[typography.caption, styles.flex, { color: c.textMuted }]}>Secret iCal links work like passwords; they stay on this device.</Text>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  mb: { marginBottom: spacing.md, marginTop: spacing.xxs },
  content: { padding: spacing.lg, gap: spacing.md, paddingBottom: spacing.xxxl },
  form: { gap: spacing.sm },
  swatches: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginVertical: spacing.xs },
  swatch: { width: 28, height: 28, borderRadius: radius.pill, borderWidth: borderWidth.strong + 1 },
  subHead: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  dot: { width: spacing.md, height: spacing.md, borderRadius: radius.pill },
  actions: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.sm },
  note: { flexDirection: 'row', gap: spacing.sm, padding: spacing.md, borderRadius: radius.md, alignItems: 'center' },
});
