import { Ionicons } from '@expo/vector-icons';
import { useCallback, useEffect, useState } from 'react';
import { Alert, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { ListItem } from '@/components/ui/ListItem';
import { SectionHeader } from '@/components/ui/SectionHeader';
import { ThemedSwitch } from '@/components/ui/ThemedSwitch';
import { useDbQuery } from '@/hooks/useDbQuery';
import { useMutation } from '@/hooks/useMutation';
import { getSubscriptions, syncSubscription } from '@/features/calendar/calendarRepository';
import { googleAccount, googleAvailable, signInWithGoogle, signOutOfGoogle } from '@/features/google/googleAuth';
import { GOOGLE_PREFIX, listGoogleCalendars, removeGoogleCalendars, setGoogleCalendarShown, type GoogleCalendarInfo } from '@/features/google/googleCalendar';
import { spacing, typography } from '@/theme/tokens';
import { useTheme } from '@/theme/useTheme';

const SETUP_STEPS = [
  'In Google Cloud Console, create a project and enable the Google Calendar API.',
  'Set up the OAuth consent screen (External) and add the scope calendar.readonly. While in Testing, add the Google accounts that will sign in as test users.',
  'Create an OAuth client of type Android: package app.cando.mobile and the SHA-1 fingerprint of the signing key (shown by “eas credentials”).',
  'Create an OAuth client of type Web application, and put its client ID in app.json under expo.extra.googleWebClientId. Then build the app again.',
];

/** Sign in with Google: Google Calendar events in CanDo's calendar (read-only). Sync across devices is under Settings → Account. */
export default function GoogleScreen() {
  const c = useTheme().colors;
  const mutate = useMutation();
  const [account, setAccount] = useState(googleAccount());
  const [busy, setBusy] = useState<string | null>(null);
  const [calendars, setCalendars] = useState<GoogleCalendarInfo[] | null>(null);
  const [calError, setCalError] = useState<string | null>(null);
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
    Alert.alert('Sign out of Google?', 'Google calendars disappear from CanDo. Your tasks stay on this phone.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Sign out',
        style: 'destructive',
        onPress: () =>
          void (async () => {
            await mutate((db) => removeGoogleCalendars(db));
            await signOutOfGoogle();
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
              : 'Google Calendar arrives on iPhone and iPad in a later version.'}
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
              CanDo only asks to read your Google calendars. It can’t change them, and can’t see your Drive or your email. Your phone talks to Google directly.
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
        </>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: spacing.lg, gap: spacing.md, paddingBottom: spacing.xxl },
  gap: { gap: spacing.sm },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
});
