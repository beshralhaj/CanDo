import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useCallback, useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { getPreference } from '@/db/preferences';
import { authenticateWithBiometrics, getBiometricSupport, PIN_LENGTH, useLockStore, verifyPin } from '@/features/security/appLock';
import { spacing, typography } from '@/theme/tokens';
import { useTheme } from '@/theme/useTheme';

import { Logo } from './Logo';

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'bio', '0', 'del'] as const;

/** Full-screen lock shown over the app while locked. PIN pad + optional biometrics. */
export function LockOverlay() {
  const locked = useLockStore((s) => s.locked);
  if (!locked) return null;
  return <LockPad />;
}

function LockPad() {
  const theme = useTheme();
  const c = theme.colors;
  const insets = useSafeAreaInsets();
  const unlock = useLockStore((s) => s.unlock);
  const [pin, setPin] = useState('');
  const [error, setError] = useState(false);
  const [bio, setBio] = useState<{ available: boolean; label: string }>({ available: false, label: '' });

  const tryBiometrics = useCallback(async () => {
    if (await authenticateWithBiometrics()) unlock();
  }, [unlock]);

  useEffect(() => {
    if (!getPreference('appLock').biometrics) return;
    let cancelled = false;
    void getBiometricSupport().then((support) => {
      if (cancelled) return;
      setBio(support);
      if (support.available) void tryBiometrics();
    });
    return () => {
      cancelled = true;
    };
  }, [tryBiometrics]);

  const press = async (key: (typeof KEYS)[number]) => {
    if (key === 'bio') {
      if (bio.available) void tryBiometrics();
      return;
    }
    if (key === 'del') {
      setPin((p) => p.slice(0, -1));
      setError(false);
      return;
    }
    const next = (pin + key).slice(0, 8);
    setPin(next);
    setError(false);
    if (next.length < PIN_LENGTH) return;
    // PINs are 4–8 digits: unlock as soon as the digits match; flag an error at 4 or 8 digits.
    if (await verifyPin(next)) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      unlock();
    } else if (next.length === 8) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      setError(true);
      setPin('');
    }
  };

  const submitLong = async () => {
    if (await verifyPin(pin)) unlock();
    else {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      setError(true);
      setPin('');
    }
  };

  return (
    <View style={[StyleSheet.absoluteFill, styles.wrap, { backgroundColor: c.background, paddingTop: insets.top + spacing.xxxl }]} accessibilityViewIsModal>
      <Logo size={64} color={c.text} />
      <Text style={[typography.title, styles.title, { color: c.text }]}>CanDo is locked</Text>
      <Text style={[typography.callout, { color: error ? c.danger : c.textMuted }]}>{error ? 'Wrong PIN — try again' : 'Enter your PIN'}</Text>
      <View style={styles.dots} accessibilityLabel={`${pin.length} digits entered`}>
        {Array.from({ length: Math.max(PIN_LENGTH, pin.length) }, (_, i) => (
          <View key={i} style={[styles.dot, { borderColor: c.borderStrong }, i < pin.length && { backgroundColor: c.primary, borderColor: c.primary }]} />
        ))}
      </View>
      <View style={styles.pad}>
        {KEYS.map((key) => (
          <Pressable
            key={key}
            onPress={() => void press(key)}
            onLongPress={key === 'del' ? () => setPin('') : undefined}
            disabled={key === 'bio' && !bio.available}
            accessibilityRole="button"
            accessibilityLabel={key === 'bio' ? bio.label : key === 'del' ? 'Delete' : key}
            style={({ pressed }) => [styles.key, key !== 'bio' && key !== 'del' && { backgroundColor: c.fill }, pressed && { opacity: 0.6 }]}
          >
            {key === 'bio' ? (
              bio.available ? (
                <Ionicons name="finger-print" size={28} color={c.primary} />
              ) : null
            ) : key === 'del' ? (
              <Ionicons name="backspace-outline" size={26} color={c.text} />
            ) : (
              <Text style={[styles.keyText, { color: c.text }]}>{key}</Text>
            )}
          </Pressable>
        ))}
      </View>
      {pin.length >= PIN_LENGTH ? (
        <Pressable onPress={() => void submitLong()} accessibilityRole="button" style={styles.ok}>
          <Text style={[typography.bodyStrong, { color: c.primary }]}>Unlock</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignItems: 'center', zIndex: 1000, elevation: 1000 },
  title: { marginTop: spacing.xl, marginBottom: spacing.xs },
  dots: { flexDirection: 'row', gap: spacing.md, marginVertical: spacing.xl },
  dot: { width: 14, height: 14, borderRadius: 7, borderWidth: 2 },
  pad: { flexDirection: 'row', flexWrap: 'wrap', width: 3 * 84, gap: 0, justifyContent: 'center' },
  key: { width: 68, height: 68, borderRadius: 34, margin: 8, alignItems: 'center', justifyContent: 'center' },
  keyText: typography.keypad,
  ok: { marginTop: spacing.lg, padding: spacing.md },
});
