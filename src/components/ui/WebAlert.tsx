import { Alert, Modal, Pressable, StyleSheet, Text, View, type AlertButton } from 'react-native';
import { create } from 'zustand';

import { alpha } from '@/theme/color';
import { borderWidth, radius, size, spacing, typography } from '@/theme/tokens';
import { useTheme } from '@/theme/useTheme';

/**
 * react-native-web's Alert.alert is a no-op, so on desktop every confirmation and action menu would silently vanish.
 * installWebAlert() routes Alert.alert to this themed dialog; <WebAlertHost /> (mounted once at the root) shows it.
 */
interface AlertRequest {
  title: string;
  message?: string;
  buttons: AlertButton[];
  cancelable: boolean;
}

const useWebAlert = create<{ queue: AlertRequest[]; push: (r: AlertRequest) => void; shift: () => void }>((set) => ({
  queue: [],
  push: (r) => set((s) => ({ queue: [...s.queue, r] })),
  shift: () => set((s) => ({ queue: s.queue.slice(1) })),
}));

export function installWebAlert(): void {
  Alert.alert = (title, message, buttons, options) => {
    useWebAlert.getState().push({
      title: title ?? '',
      message: message ?? undefined,
      buttons: buttons && buttons.length > 0 ? buttons : [{ text: 'OK' }],
      cancelable: options?.cancelable ?? true,
    });
  };
}

export function WebAlertHost() {
  const current = useWebAlert((s) => s.queue[0]);
  const shift = useWebAlert((s) => s.shift);
  const theme = useTheme();
  const c = theme.colors;
  if (!current) return null;

  const press = (button?: AlertButton) => {
    shift();
    button?.onPress?.();
  };
  const cancel = current.buttons.find((b) => b.style === 'cancel');
  const dismiss = () => {
    if (current.cancelable || cancel) press(cancel);
  };
  // Cancel goes last, like a menu; the others keep their order.
  const ordered = [...current.buttons.filter((b) => b.style !== 'cancel'), ...(cancel ? [cancel] : [])];

  return (
    <Modal visible transparent animationType="fade" onRequestClose={dismiss}>
      <View style={styles.center}>
        <Pressable style={[StyleSheet.absoluteFill, { backgroundColor: c.overlay }]} onPress={dismiss} accessibilityLabel="Close" />
        <View style={[styles.card, { backgroundColor: c.surface, borderColor: c.border }]} accessibilityRole="alert">
          <Text style={[typography.headline, { color: c.text }]}>{current.title}</Text>
          {current.message ? <Text style={[typography.callout, { color: c.textMuted }]}>{current.message}</Text> : null}
          <View style={styles.buttons}>
            {ordered.map((b, i) => {
              const primary = b.style !== 'cancel' && ordered.filter((x) => x.style !== 'cancel').length === 1;
              const fg = b.style === 'destructive' ? c.danger : primary ? c.primaryText : c.text;
              const bg = b.style === 'destructive' ? alpha(c.danger, 0.14) : primary ? c.primary : c.fill;
              return (
                <Pressable
                  key={`${b.text}-${i}`}
                  onPress={() => press(b)}
                  accessibilityRole="button"
                  style={({ pressed }) => [styles.button, { backgroundColor: bg }, pressed && styles.pressed]}
                >
                  <Text style={[typography.bodyStrong, { color: fg }]}>{b.text ?? 'OK'}</Text>
                </Pressable>
              );
            })}
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.xl },
  card: { width: '100%', maxWidth: 400, borderRadius: radius.xl, borderWidth: borderWidth.card, padding: spacing.xl, gap: spacing.sm },
  buttons: { gap: spacing.sm, marginTop: spacing.md },
  button: { minHeight: size.controlSmall + spacing.xs, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center', paddingHorizontal: spacing.lg },
  pressed: { opacity: 0.8 },
});
