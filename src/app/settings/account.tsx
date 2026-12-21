import { Ionicons } from '@expo/vector-icons';
import { formatDistanceToNow } from 'date-fns';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { ListItem } from '@/components/ui/ListItem';
import { SectionHeader } from '@/components/ui/SectionHeader';
import { TextField } from '@/components/ui/TextField';
import { getPreference } from '@/db/preferences';
import { useMutation } from '@/hooks/useMutation';
import {
  accountAvailable,
  changePassword,
  completePasswordReset,
  deleteAccount,
  requestPasswordReset,
  signIn,
  signOut,
  signUp,
  syncNow,
  useAccount,
  validatePassword,
} from '@/features/account/account';
import { borderWidth, radius, spacing, typography } from '@/theme/tokens';
import { useTheme } from '@/theme/useTheme';

const SETUP_STEPS = [
  'Create a free project at supabase.com.',
  'In the SQL editor, run supabase/setup.sql from the CanDo repository.',
  'Authentication → URL configuration: add cando://account to the redirect URLs. Under Sign in / Providers → Email you can turn off “Confirm email” for instant sign-up.',
  'Put the project URL and the anon (public) key in app.json under expo.extra.supabaseUrl and expo.extra.supabaseAnonKey, then build the app again.',
];

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** CanDo account: email + password, end-to-end encrypted sync across devices. */
export default function AccountScreen() {
  const c = useTheme().colors;
  const params = useLocalSearchParams<{ access_token?: string; refresh_token?: string; type?: string; error_description?: string }>();
  const email = useAccount((s) => s.email);
  const mutate = useMutation();

  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [formEmail, setFormEmail] = useState('');
  const [password, setPassword] = useState('');
  const [password2, setPassword2] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(
    params.error_description ? `That link didn’t work: ${params.error_description}` : params.type === 'signup' ? 'Email confirmed. Sign in below.' : null,
  );
  const [busy, setBusy] = useState<string | null>(null);
  const [lastSync, setLastSync] = useState(getPreference('lastSyncAt'));
  const [syncMsg, setSyncMsg] = useState<string | null>(null);
  const [changing, setChanging] = useState(false);
  const [oldPassword, setOldPassword] = useState('');

  const recovery =
    params.type === 'recovery' && params.access_token && params.refresh_token ? { accessToken: params.access_token, refreshToken: params.refresh_token } : null;

  const run = async (key: string, fn: () => Promise<void>) => {
    setBusy(key);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(null);
    }
  };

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

  const submit = () =>
    run('form', async () => {
      if (!formEmail.includes('@')) throw new Error('Enter your email address.');
      if (mode === 'signup') {
        const bad = validatePassword(password);
        if (bad) throw new Error(bad);
        if (password !== password2) throw new Error('The two passwords don’t match.');
        if ((await signUp(formEmail, password)) === 'confirm') {
          setNotice('Check your email and open the confirmation link, then sign in here.');
          setMode('signin');
          return;
        }
      } else {
        await signIn(formEmail, password);
      }
      setPassword('');
      setPassword2('');
      setNotice(null);
      void runSync();
    });

  const forgot = () =>
    Alert.alert(
      'Reset your password?',
      'Your synced data is locked with your password, so resetting it deletes the copy on the server. Your tasks stay on your devices and upload again when each one signs in.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Send reset email',
          onPress: () =>
            void run('forgot', async () => {
              if (!formEmail.includes('@')) throw new Error('Enter your email address first.');
              await requestPasswordReset(formEmail);
              setNotice('If there’s an account for this email, a reset link is on its way. Open it on this device.');
            }),
        },
      ],
    );

  const finishReset = () =>
    run('reset', async () => {
      if (!recovery) return;
      const bad = validatePassword(password);
      if (bad) throw new Error(bad);
      if (password !== password2) throw new Error('The two passwords don’t match.');
      await completePasswordReset(recovery, password);
      setPassword('');
      setPassword2('');
      router.setParams({ access_token: undefined, refresh_token: undefined, type: undefined });
      setNotice('New password set. Your tasks on this device are uploading now.');
      void runSync();
    });

  const submitChange = () =>
    run('change', async () => {
      const bad = validatePassword(password);
      if (bad) throw new Error(bad);
      if (password !== password2) throw new Error('The two new passwords don’t match.');
      await changePassword(oldPassword, password);
      setOldPassword('');
      setPassword('');
      setPassword2('');
      setChanging(false);
      setNotice('Password changed. Your other devices stay signed in.');
    });

  const confirmSignOut = () =>
    Alert.alert('Sign out?', 'Syncing stops on this device. Your tasks stay here.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Sign out', style: 'destructive', onPress: () => void run('signout', signOut) },
    ]);

  const confirmDelete = () =>
    Alert.alert(
      'Delete your account?',
      'Deletes the account and every synced copy from the server. Tasks on your devices are not touched. This can’t be undone.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Delete account', style: 'destructive', onPress: () => void run('delete', deleteAccount) },
      ],
    );

  const banner = (text: string | null, tone: 'info' | 'error') =>
    text ? (
      <View style={[styles.banner, { backgroundColor: tone === 'error' ? c.fill : c.primarySoft }]}>
        <Ionicons name={tone === 'error' ? 'alert-circle' : 'information-circle'} size={18} color={tone === 'error' ? c.danger : c.primary} />
        <Text style={[typography.callout, { color: c.text, flex: 1 }]}>{text}</Text>
      </View>
    ) : null;

  if (!accountAvailable()) {
    return (
      <ScrollView contentContainerStyle={styles.content}>
        <Card padded style={styles.gap}>
          <View style={styles.row}>
            <Ionicons name="person-circle-outline" size={20} color={c.primary} />
            <Text style={[typography.headline, { color: c.text }]}>Not set up in this build</Text>
          </View>
          <Text style={[typography.callout, { color: c.textMuted }]}>
            Accounts need a free Supabase project to hold the encrypted sync data. Whoever builds CanDo sets this up once:
          </Text>
          {SETUP_STEPS.map((step, i) => (
            <Text key={i} style={[typography.callout, { color: c.text }]}>
              {i + 1}. {step}
            </Text>
          ))}
        </Card>
      </ScrollView>
    );
  }

  const passwordFields = (withConfirm: boolean, newLabel = 'Password') => (
    <>
      <TextField
        label={newLabel}
        value={password}
        onChangeText={setPassword}
        secureTextEntry
        autoCapitalize="none"
        autoComplete={withConfirm ? 'new-password' : 'current-password'}
        textContentType={withConfirm ? 'newPassword' : 'password'}
      />
      {withConfirm ? (
        <TextField label="Repeat password" value={password2} onChangeText={setPassword2} secureTextEntry autoCapitalize="none" autoComplete="new-password" />
      ) : null}
    </>
  );

  if (recovery && !email) {
    return (
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Card padded style={styles.gap}>
          <Text style={[typography.headline, { color: c.text }]}>Set a new password</Text>
          <Text style={[typography.callout, { color: c.textMuted }]}>
            The synced copy locked with your old password will be deleted, and this device uploads its tasks again. Your other devices will ask you to sign in.
          </Text>
          {passwordFields(true, 'New password')}
          {banner(error, 'error')}
          <Button label="Save new password" loading={busy === 'reset'} onPress={() => void finishReset()} />
        </Card>
      </ScrollView>
    );
  }

  if (!email) {
    return (
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        {banner(notice, 'info')}
        <Card padded style={styles.gap}>
          <Text style={[typography.headline, { color: c.text }]}>{mode === 'signin' ? 'Sign in to sync' : 'Create a CanDo account'}</Text>
          <Text style={[typography.callout, { color: c.textMuted }]}>
            Your tasks sync between your phones, tablets and computers. They’re encrypted on this device with your password before upload, so nobody else can
            read them, not even the server.
          </Text>
          <TextField
            label="Email"
            value={formEmail}
            onChangeText={setFormEmail}
            autoCapitalize="none"
            autoComplete="email"
            keyboardType="email-address"
            textContentType="emailAddress"
          />
          {passwordFields(mode === 'signup')}
          {banner(error, 'error')}
          <Button label={mode === 'signin' ? 'Sign in' : 'Create account'} loading={busy === 'form'} disabled={busy !== null} onPress={() => void submit()} />
          <View style={styles.links}>
            <Pressable onPress={() => setMode(mode === 'signin' ? 'signup' : 'signin')} hitSlop={8} accessibilityRole="button">
              <Text style={[typography.callout, { color: c.primary }]}>{mode === 'signin' ? 'Create an account' : 'I already have an account'}</Text>
            </Pressable>
            {mode === 'signin' ? (
              <Pressable onPress={forgot} hitSlop={8} accessibilityRole="button">
                <Text style={[typography.callout, { color: c.textMuted }]}>Forgot password?</Text>
              </Pressable>
            ) : null}
          </View>
        </Card>
        {mode === 'signup' ? (
          <Text style={[typography.caption, { color: c.textFaint }]}>
            Choose a password you’ll remember. Because of the encryption, a forgotten password means the synced copy starts over (your devices keep their tasks).
          </Text>
        ) : null}
        {busy === 'form' ? <Text style={[typography.caption, { color: c.textFaint }]}>Securing your password… this takes a few seconds.</Text> : null}
      </ScrollView>
    );
  }

  return (
    <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      {banner(notice, 'info')}
      <Card padded style={styles.gap}>
        <View style={styles.row}>
          <Ionicons name="checkmark-circle" size={20} color={c.success} />
          <Text style={[typography.bodyStrong, { color: c.text, flex: 1 }]} numberOfLines={1}>
            {email}
          </Text>
        </View>
        <Text style={[typography.caption, { color: c.textMuted }]}>Sign in with the same email on your other phones, tablets and computers.</Text>
        <Button label="Sign out" variant="outline" small loading={busy === 'signout'} onPress={confirmSignOut} />
      </Card>

      <SectionHeader title="Sync" />
      <Card>
        <ListItem
          title="Sync now"
          subtitle={lastSync > 0 ? `Last synced ${formatDistanceToNow(lastSync, { addSuffix: true })}` : 'Not synced yet'}
          icon="sync-outline"
          tint={c.primary}
          last
          onPress={busy ? undefined : () => void runSync()}
        />
      </Card>
      {syncMsg ? <Text style={[typography.callout, { color: c.textMuted }]}>{syncMsg}</Text> : null}
      <View style={[styles.note, { borderColor: c.border }]}>
        <Text style={[typography.caption, { color: c.textMuted }]}>
          CanDo syncs by itself when you open it and shortly after you make changes. Tasks, lists, tags, habits, reminders and countdowns sync; when the same
          task is edited on two devices, the newer edit wins. Photos, files and voice notes stay on the device they were added on.
        </Text>
      </View>

      <SectionHeader title="Account" />
      <Card padded={changing} style={changing ? styles.gap : undefined}>
        {changing ? (
          <>
            <TextField
              label="Current password"
              value={oldPassword}
              onChangeText={setOldPassword}
              secureTextEntry
              autoCapitalize="none"
              autoComplete="current-password"
            />
            {passwordFields(true, 'New password')}
            {banner(error, 'error')}
            <Button label="Change password" loading={busy === 'change'} onPress={() => void submitChange()} />
            <Button label="Cancel" variant="ghost" small onPress={() => setChanging(false)} />
          </>
        ) : (
          <>
            <ListItem title="Change password" icon="key-outline" tint={c.info} chevron onPress={() => setChanging(true)} />
            <ListItem
              title="Delete account"
              subtitle="Removes it and all synced data from the server"
              icon="trash-outline"
              tint={c.danger}
              last
              onPress={confirmDelete}
            />
          </>
        )}
      </Card>
      {!changing ? banner(error, 'error') : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: spacing.lg, gap: spacing.md, paddingBottom: spacing.xxl },
  gap: { gap: spacing.sm },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  links: { flexDirection: 'row', justifyContent: 'space-between', flexWrap: 'wrap', gap: spacing.sm },
  banner: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, padding: spacing.md, borderRadius: radius.lg },
  note: { borderWidth: borderWidth.card, borderRadius: radius.lg, padding: spacing.md },
});
