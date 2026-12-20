import { StyleSheet, Text, TextInput, View, type TextInputProps } from 'react-native';

import { borderWidth, radius, size, spacing, typography } from '@/theme/tokens';
import { useTheme } from '@/theme/useTheme';

interface TextFieldProps extends Omit<TextInputProps, 'style'> {
  label?: string;
  hint?: string;
  error?: string | null;
}

/** Labelled text input with consistent height, fill and focus-free styling. */
export function TextField({ label, hint, error, multiline, ...rest }: TextFieldProps) {
  const theme = useTheme();
  const c = theme.colors;
  return (
    <View style={styles.wrap}>
      {label ? <Text style={[typography.overline, { color: c.textMuted }]}>{label}</Text> : null}
      <TextInput
        placeholderTextColor={c.textFaint}
        multiline={multiline}
        accessibilityLabel={rest.accessibilityLabel ?? label}
        {...rest}
        style={[
          typography.body,
          styles.input,
          multiline && styles.multiline,
          { color: c.text, backgroundColor: c.fill, borderColor: error ? c.danger : 'transparent' },
        ]}
      />
      {error ? (
        <Text style={[typography.caption, { color: c.danger }]}>{error}</Text>
      ) : hint ? (
        <Text style={[typography.caption, { color: c.textFaint }]}>{hint}</Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 6 },
  input: { minHeight: size.control, borderRadius: radius.md, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, borderWidth: borderWidth.card },
  multiline: { minHeight: 96, textAlignVertical: 'top' },
});
