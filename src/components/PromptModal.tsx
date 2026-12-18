import { useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { fontSize, radius, spacing } from '@/theme/tokens';
import { useTheme } from '@/theme/useTheme';

interface PromptModalProps {
  visible: boolean;
  title: string;
  initialValue?: string;
  placeholder?: string;
  confirmLabel?: string;
  onCancel: () => void;
  onConfirm: (value: string) => void;
}

/** Cross-platform text prompt (Alert.prompt is iOS-only). */
export function PromptModal(props: PromptModalProps) {
  const theme = useTheme();
  return (
    <Modal visible={props.visible} transparent animationType="fade" onRequestClose={props.onCancel} statusBarTranslucent>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={[styles.backdrop, { backgroundColor: theme.colors.overlay }]}
      >
        <Pressable style={StyleSheet.absoluteFill} onPress={props.onCancel} accessibilityLabel="Dismiss" />
        {/* Mounted only while visible, so its state starts fresh from initialValue each time. */}
        {props.visible ? <PromptCard {...props} /> : null}
      </KeyboardAvoidingView>
    </Modal>
  );
}

function PromptCard({ title, initialValue = '', placeholder, confirmLabel = 'Save', onCancel, onConfirm }: PromptModalProps) {
  const theme = useTheme();
  const [value, setValue] = useState(initialValue);

  const confirm = () => {
    if (!value.trim()) return;
    onConfirm(value.trim());
  };

  return (
    <View style={[styles.card, { backgroundColor: theme.colors.surface }]}>
      <Text style={[styles.title, { color: theme.colors.text }]}>{title}</Text>
      <TextInput
        value={value}
        onChangeText={setValue}
        placeholder={placeholder}
        placeholderTextColor={theme.colors.textFaint}
        autoFocus
        onSubmitEditing={confirm}
        returnKeyType="done"
        style={[styles.input, { color: theme.colors.text, borderColor: theme.colors.border, backgroundColor: theme.colors.background }]}
      />
      <View style={styles.actions}>
        <Pressable onPress={onCancel} style={styles.button} accessibilityRole="button">
          <Text style={[styles.buttonText, { color: theme.colors.textMuted }]}>Cancel</Text>
        </Pressable>
        <Pressable
          onPress={confirm}
          disabled={!value.trim()}
          style={[styles.button, { backgroundColor: theme.colors.primary, opacity: value.trim() ? 1 : 0.5 }]}
          accessibilityRole="button"
        >
          <Text style={[styles.buttonText, { color: theme.colors.primaryText }]}>{confirmLabel}</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'center', padding: spacing.xl },
  card: { borderRadius: radius.xl, padding: spacing.xl },
  title: { fontSize: fontSize.lg, fontWeight: '700', marginBottom: spacing.md },
  input: { borderWidth: 1, borderRadius: radius.md, paddingHorizontal: spacing.md, paddingVertical: spacing.md, fontSize: fontSize.md },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: spacing.sm, marginTop: spacing.lg },
  button: { paddingHorizontal: spacing.lg, paddingVertical: spacing.sm + 2, borderRadius: radius.md },
  buttonText: { fontSize: fontSize.md, fontWeight: '700' },
});
