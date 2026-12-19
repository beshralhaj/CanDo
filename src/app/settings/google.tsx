import { Ionicons } from '@expo/vector-icons';
import { formatDistanceToNow } from 'date-fns';
import { useCallback, useEffect, useState } from 'react';
import { Alert, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { ListItem } from '@/components/ui/ListItem';
import { SectionHeader } from '@/components/ui/SectionHeader';
import { ThemedSwitch } from '@/components/ui/ThemedSwitch';
import { getPreference, setPreference } from '@/db/preferences';
import { useDbQuery } from '@/hooks/useDbQuery';
import { useMutation } from '@/hooks/useMutation';
import { getSubscriptions, syncSubscription } from '@/features/calendar/calendarRepository';
import { googleAccount, googleAvailable, signInWithGoogle, signOutOfGoogle } from '@/features/google/googleAuth';
import { GOOGLE_PREFIX, listGoogleCalendars, removeGoogleCalendars, setGoogleCalendarShown, type GoogleCalendarInfo } from '@/features/google/googleCalendar';
import { deleteCloudData, syncNow } from '@/features/sync/driveSync';
import { radius, spacing, typography } from '@/theme/tokens';
import { useTheme } from '@/theme/useTheme';

const SETUP_STEPS = [
  'In Google Cloud Console, create a project and enable the Google Calendar API and the Google Drive API.',
  'Set up the OAuth consent screen (External) and add the scopes calendar.readonly and drive.appdata. While in Testing, add the Google accounts that will sign in as test users.',
  'Create an OAuth client of type Android: package app.cando.mobile and the SHA-1 fingerprint of the signing key (shown by “eas credentials”).',
  'Create an OAuth client of type Web application, and put its client ID in app.json under expo.extra.googleWebClientId. Then build the app again.',
];

/** Sign in with Google: Google Calendar events in CanDo's calendar, and sync across devices via Google Drive. */
export default function GoogleScreen() {
  const c = useTheme().colors;
  const mutate = useMutation();
  const [account, setAccount] = useState(googleAccount());
  const [busy, setBusy] = useState<string | null>(null);
  const [calendars, setCalendars] = useState<GoogleCalendarInfo[] | null>(null);
  const [calError, setCalError] = useState<string | null>(null);
  const [syncOn, setSyncOn] = useState(getPreference('googleSync'));
  const [lastSync, setLastSync] = useState(getPreference('lastSyncAt'));
  const [syncMsg, setSyncMsg] = useState<string | null>(null);
  const { data: subs } = useDbQuery((db) => getSubscriptions(db), []);
  const shownIds = new Set((subs ?? []).filter((s) => s.url.startsWith(GOOGLE_PREFIX)).map((s) => decodeURIComponent(s.url.slice(GOOGLE_PREFIX.length))));

  const loadCalendars = useCallback(
    () =>
      listGoogleCalendars().then(
        (list) => {
          setCalendars(list);
          setCalError(null);
        },
        (e: unknown) => setCalError(e instanceof Error ? e.message : String(e)),
      ),
    [],
  );

  useEffect(() => {
    if (account) void loadCalendars();
  }, [account, loadCalendars]);

  const runSync = async () => {
    setBusy('sync');
    setSyncMsg(null);
    const r = await mutate((db) => syncNow(db));
    setBusy(null);
    if (r) {
      setLastSync(getPreference('lastSyncAt'));
      const changes = r.added + r.updated + r.deleted;
      setSyncMsg(
        `${r.devices} device${r.devices === 1 ? '' : 's'} · ${changes === 0 ? 'already up to date' : `${changes} change${changes === 1 ? '' : 's'} received`}${r.pushed ? ' · this device uploaded' : ''}`,
      );
    }
  };

  const signIn = async () => {
    setBusy('signin');
    try {
      const email = await signInWithGoogle();
      if (email) setAccount(email);
    } catch (e) {
      Alert.alert('Google sign-in failed', e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  const signOut = () =>
    Alert.alert('Sign out of Google?', 'Google calendars disappear from CanDo and syncing stops. Your tasks stay on this phone.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Sign out',
        style: 'destructive',
        onPress: () =>
          void (async () => {
            await mutate((db) => removeGoogleCalendars(db));
            await signOutOfGoogle();
            setPreference('googleSync', false);
            setSyncOn(false);
            setCalendars(null);
            setAccount(null);
          })(),
      },
    ]);

  const toggleCalendar = async (cal: GoogleCalendarInfo, shown: boolean) => {
    await mutate(async (db) => {
      await setGoogleCalendarShown(db, cal, shown);
      if (shown) {
        const sub = (await getSubscriptions(db)).find((s) => s.url === GOOGLE_PREFIX + encodeURIComponent(cal.id));
        if (sub) await syncSubscription(db, sub.id, true);
      }
    });
  };

  const toggleSync = (on: boolean) => {
    setPreference('googleSync', on);
    setSyncOn(on);
    if (on) void runSync();
  };

  const wipeCloud = () =>
    Alert.alert(
      'Remove CanDo data from Google Drive?',
      'Deletes the sync files of every device from your Drive app folder. Tasks on your phones are not touched.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Remove',
          style: 'destructive',
          onPress: () =>
            void (async () => {
              setBusy('wipe');
              const n = await mutate(() => deleteCloudData());
              setBusy(null);
              if (n !== undefined) setSyncMsg(`Removed ${n} file${n === 1 ? '' : 's'} from Google Drive.`);
            })(),
        },
      ],
    );

  if (!googleAvailable()) {
    return (
      <ScrollView contentContainerStyle={styles.content}>
        <Card padded style={styles.gap}>
          <View style={styles.row}>
            <Ionicons name="logo-google" size={20} color={c.primary} />
            <Text style={[typography.headline, { color: c.text }]}>{Platform.OS === 'android' ? 'Not set up in this build' : 'Android only for now'}</Text>
          </View>
          <Text style={[typography.callout, { color: c.textMuted }]}>
            {Platform.OS === 'android'
              ? 'Google sign-in needs a Google Cloud OAuth client tied to the app’s signing key. Whoever builds CanDo sets this up once:'
              : 'Google Calendar and Drive sync arrive on iPhone and iPad in a later version.'}
          </Text>
          {Platform.OS === 'android'
            ? SETUP_STEPS.map((step, i) => (
                <Text key={i} style={[typography.callout, { color: c.text }]}>
                  {i + 1}. {step}
                </Text>
              ))
            : null}
        </Card>
      </ScrollView>
    );
  }

  return (
    <ScrollView contentContainerStyle={styles.content}>
      <Card padded style={styles.gap}>
        {account ? (
          <>
            <View style={styles.row}>
              <Ionicons name="checkmark-circle" size={20} color={c.success} />
              <Text style={[typography.bodyStrong, { color: c.text, flex: 1 }]} numberOfLines={1}>
                {account}
              </Text>
            </View>
            <Button label="Sign out" variant="outline" small onPress={signOut} />
          </>
        ) : (
          <>
            <Text style={[typography.headline, { color: c.text }]}>Sign in with Google</Text>
            <Text style={[typography.callout, { color: c.textMuted }]}>
              CanDo asks for two things: to read your Google calendars, and its own hidden folder in your Google Drive for syncing. It can’t see your other
              Drive files or your email. There is no CanDo server: your phone talks to Google directly.
            </Text>
            <Button label="Sign in with Google" icon="logo-google" loading={busy === 'signin'} onPress={() => void signIn()} />
          </>
        )}
      </Card>

      {account ? (
        <>
          <SectionHeader title="Google Calendar" />
          <Card>
            {calendars === null && !calError ? <ListItem title="Loading your calendars…" last /> : null}
            {calError ? (
              <ListItem
                title="Couldn’t load calendars"
                subtitle={calError}
                icon="alert-circle-outline"
                tint={c.danger}
                last
                onPress={() => void loadCalendars()}
              />
            ) : null}
            {(calendars ?? []).map((cal, i, all) => (
              <ListItem
                key={cal.id}
                title={cal.name}
                subtitle={cal.primary ? 'Your main calendar' : undefined}
                icon="calendar"
                tint={cal.color ?? c.primary}
                last={i === all.length - 1}
                right={<ThemedSwitch value={shownIds.has(cal.id)} onValueChange={(v) => void toggleCalendar(cal, v)} accessibilityLabel={`Show ${cal.name}`} />}
              />
            ))}
          </Card>
          <Text style={[typography.caption, { color: c.textFaint }]}>Events show in the Calendar tab next to your tasks and refresh every few hours.</Text>

          <SectionHeader title="Sync across devices" />
          <Card>
            <ListItem
              title="Sync with Google Drive"
              subtitle="Sign in with the same Google account on your other phones and tablets"
              icon="sync-outline"
              tint={c.info}
              right={<ThemedSwitch value={syncOn} onValueChange={toggleSync} accessibilityLabel="Sync with Google Drive" />}
              last={!syncOn}
            />
            {syncOn ? (
              <ListItem
                title="Sync now"
                subtitle={lastSync > 0 ? `Last synced ${formatDistanceToNow(lastSync, { addSuffix: true })}` : 'Not synced yet'}
                icon="cloud-upload-outline"
                tint={c.primary}
                last
                onPress={busy ? undefined : () => void runSync()}
              />
            ) : null}
          </Card>
          {syncMsg ? <Text style={[typography.callout, { color: c.textMuted }]}>{syncMsg}</Text> : null}
          <View style={[styles.note, { borderColor: c.border }]}>
            <Text style={[typography.caption, { color: c.textMuted }]}>
              Tasks, lists, tags, habits, reminders and countdowns sync. When the same task is edited on two devices, the newer edit wins. Photos, files and
              voice notes stay on the device they were added on.
            </Text>
          </View>
          <Button label="Remove CanDo data from Google Drive" variant="ghost" small loading={busy === 'wipe'} onPress={wipeCloud} />
        </>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: spacing.lg, gap: spacing.md, paddingBottom: spacing.xxl },
  gap: { gap: spacing.sm },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  note: { borderWidth: 1, borderRadius: radius.lg, padding: spacing.md },
});
