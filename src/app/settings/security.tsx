import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import { Alert, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { ListItem } from '@/components/ui/ListItem';
import { SectionHeader } from '@/components/ui/SectionHeader';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { Sheet } from '@/components/ui/Sheet';
import { TextField } from '@/components/ui/TextField';
import { ThemedSwitch } from '@/components/ui/ThemedSwitch';
import { useDbQuery } from '@/hooks/useDbQuery';
import { usePreference } from '@/hooks/usePreference';
import { authenticateWithBiometrics, disableAppLock, enableAppLock, getBiometricSupport, setPin, useLockStore } from '@/features/security/appLock';
import { radius, spacing, typography } from '@/theme/tokens';
import { useTheme } from '@/theme/useTheme';

const GRACE = [
  { value: '0', label: 'Immediately' },
  { value: '30', label: '30 s' },
  { value: '60', label: '1 min' },
  { value: '300', label: '5 min' },
] as const;

export default function SecurityScreen() {
  const theme = useTheme();
  const c = theme.colors;
  const [lock, setLock] = usePreference('appLock');
  const [pinSheet, setPinSheet] = useState<'enable' | 'change' | null>(null);
  const { data: bio } = useDbQuery(() => getBiometricSupport(), []);
  const lockNow = useLockStore((s) => s.lock);

  const toggle = (on: boolean) => {
    if (on) setPinSheet('enable');
    else
      Alert.alert('Turn off app lock?', 'Anyone with your unlocked phone can open CanDo.', [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Turn off',
          style: 'destructive',
          onPress: () => void disableAppLock().then(() => setLock({ ...lock, enabled: false })),
        },
      ]);
  };

  return (
    <ScrollView contentContainerStyle={styles.content}>
      <View style={[styles.hero, { backgroundColor: c.primarySoft }]}>
        <Ionicons name="lock-closed" size={28} color={c.primary} />
        <Text style={[typography.callout, styles.flex, { color: c.text }]}>Protect your tasks and notes with a PIN{bio?.available ? ` and ${bio.label.toLowerCase()}` : ''}. The PIN is stored hashed in the device keystore.</Text>
      </View>
      <Card>
        <ListItem title="App lock" icon="lock-closed-outline" right={<ThemedSwitch value={lock.enabled} onValueChange={toggle} accessibilityLabel="App lock" />} />
        <ListItem
          title={bio?.label ?? 'Biometrics'}
          subtitle={bio === undefined ? 'Checking…' : bio.available ? 'Unlock without typing your PIN' : 'Not available or not enrolled on this device'}
          icon="finger-print-outline"
          right={
            <ThemedSwitch
              value={lock.biometrics && (bio?.available ?? false)}
              disabled={!lock.enabled || !bio?.available}
              onValueChange={(v) => {
                if (!v) return setLock({ ...lock, biometrics: false });
                void authenticateWithBiometrics().then((ok) => {
                  if (ok) setLock({ ...lock, biometrics: true });
                });
              }}
              accessibilityLabel="Use biometrics"
            />
          }
        />
        <ListItem title="Change PIN" icon="keypad-outline" chevron last onPress={lock.enabled ? () => setPinSheet('change') : undefined} />
      </Card>

      <SectionHeader title="Lock after leaving the app" />
      <SegmentedControl segments={GRACE} value={String(lock.graceSeconds) as (typeof GRACE)[number]['value']} onChange={(v) => setLock({ ...lock, graceSeconds: Number(v) })} />

      {lock.enabled ? <Button label="Lock now" icon="lock-closed" variant="soft" onPress={lockNow} /> : null}

      <View style={[styles.note, { backgroundColor: c.fill }]}>
        <Ionicons name="information-circle-outline" size={16} color={c.textMuted} />
        <Text style={[typography.caption, styles.flex, { color: c.textMuted }]}>
          Forgot your PIN? There is no recovery — reinstalling CanDo clears it along with local data, so keep a backup. In Expo Go on iOS, Face ID is unavailable and the PIN is used instead.
        </Text>
      </View>

      <PinSheet
        mode={pinSheet}
        onClose={() => setPinSheet(null)}
        onDone={async (pin) => {
          if (pinSheet === 'enable') {
            await enableAppLock(pin, bio?.available ?? false);
            setLock({ ...lock, enabled: true, biometrics: bio?.available ?? false });
          } else {
            await setPin(pin);
          }
          setPinSheet(null);
        }}
      />
    </ScrollView>
  );
}

function PinSheet({ mode, onClose, onDone }: { mode: 'enable' | 'change' | null; onClose: () => void; onDone: (pin: string) => Promise<void> }) {
  const [pin, setPinText] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const valid = /^\d{4,8}$/.test(pin);
  const mismatch = confirm.length > 0 && confirm !== pin;
  const close = () => {
    setPinText('');
    setConfirm('');
    onClose();
  };
  return (
    <Sheet visible={mode !== null} title={mode === 'change' ? 'Change PIN' : 'Set a PIN'} onClose={close}>
      <View style={styles.sheet}>
        <TextField label="PIN (4–8 digits)" value={pin} onChangeText={(t) => setPinText(t.replace(/\D/g, ''))} keyboardType="number-pad" secureTextEntry maxLength={8} autoFocus />
        <TextField label="Confirm PIN" value={confirm} onChangeText={(t) => setConfirm(t.replace(/\D/g, ''))} keyboardType="number-pad" secureTextEntry maxLength={8} error={mismatch ? 'PINs don’t match' : null} />
        <Button
          label="Save PIN"
          icon="checkmark"
          loading={busy}
          disabled={!valid || confirm !== pin}
          onPress={() => {
            setBusy(true);
            void onDone(pin)
              .catch((e: unknown) => Alert.alert('Couldn’t save PIN', e instanceof Error ? e.message : String(e)))
              .finally(() => {
                setBusy(false);
                setPinText('');
                setConfirm('');
              });
          }}
        />
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { padding: spacing.lg, gap: spacing.md, paddingBottom: spacing.xxxl },
  hero: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, borderRadius: radius.lg, padding: spacing.lg },
  note: { flexDirection: 'row', gap: spacing.sm, padding: spacing.md, borderRadius: radius.md },
  sheet: { paddingHorizontal: spacing.xl, gap: spacing.md, paddingBottom: spacing.lg },
});
