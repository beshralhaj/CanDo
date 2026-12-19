import { Ionicons } from '@expo/vector-icons';
import { type ComponentProps, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { formatDue } from '@/features/tasks/format';
import { useVoiceCapture } from '@/features/voice/useVoiceCapture';
import { parseTaskInput, type TokenKind } from '@/features/tasks/nlp/parseTaskInput';
import { describeRRule } from '@/features/tasks/recurrence';
import { PRIORITY_LABELS } from '@/features/tasks/types';
import { fontSize, radius, spacing } from '@/theme/tokens';
import { useTheme } from '@/theme/useTheme';

import { MicButton } from './MicButton';

interface QuickAddBarProps {
  placeholder?: string;
  autoFocus?: boolean;
  /** Text to start with (e.g. from a deep link). */
  initialText?: string;
  /** Called with the raw text; resolve to false to keep the text (e.g. on error). */
  onSubmit: (text: string) => Promise<boolean | void> | boolean | void;
}

const TOKEN_ICONS: Record<TokenKind, ComponentProps<typeof Ionicons>['name']> = {
  date: 'calendar-outline',
  tag: 'pricetag-outline',
  priority: 'flag-outline',
  repeat: 'repeat',
  list: 'list-outline',
  duration: 'time-outline',
  pomodoro: 'timer-outline',
};

export interface PreviewToken {
  kind: TokenKind;
  label: string;
}

/** What the parser understood, as readable labels (no #, ~ or ! symbols). */
export function previewTokens(parsed: ReturnType<typeof parseTaskInput>): PreviewToken[] {
  const out: PreviewToken[] = [];
  const due = formatDue(parsed.dueAt, parsed.isAllDay);
  if (due) out.push({ kind: 'date', label: due.label });
  const repeat = describeRRule(parsed.rrule);
  if (repeat) out.push({ kind: 'repeat', label: repeat });
  if (parsed.priority !== null) out.push({ kind: 'priority', label: `${PRIORITY_LABELS[parsed.priority]} priority` });
  for (const tag of parsed.tags) out.push({ kind: 'tag', label: tag });
  if (parsed.listName) out.push({ kind: 'list', label: parsed.listName });
  if (parsed.durationMin) out.push({ kind: 'duration', label: `${parsed.durationMin} min` });
  if (parsed.estimatedPomodoros) out.push({ kind: 'pomodoro', label: `${parsed.estimatedPomodoros} pomodoro${parsed.estimatedPomodoros === 1 ? '' : 's'}` });
  return out;
}

/** Icon + label chips for parsed tokens. */
export function TokenChips({ tokens }: { tokens: PreviewToken[] }) {
  const theme = useTheme();
  return (
    <>
      {tokens.map((p, i) => (
        <View key={`${p.kind}-${i}`} style={[styles.token, { backgroundColor: theme.colors.surfaceAlt }]}>
          <Ionicons name={TOKEN_ICONS[p.kind]} size={12} color={theme.colors.primary} />
          <Text style={[styles.tokenText, { color: theme.colors.text }]}>{p.label}</Text>
        </View>
      ))}
    </>
  );
}

/** Single-line natural-language task input with a live preview of what was understood. */
export function QuickAddBar({ placeholder = 'Add a task… e.g. "Essay friday 5pm"', autoFocus, initialText, onSubmit }: QuickAddBarProps) {
  const theme = useTheme();
  const [text, setText] = useState(initialText ?? '');
  // Dictation appends to whatever is typed, so "Call Sam" + 🎙 "tomorrow at 3" works.
  const voice = useVoiceCapture((spoken) => setText((t) => (t.trim() ? `${t.trim()} ${spoken}` : spoken)));
  const shown = voice.listening && voice.partial ? `${text}${text ? ' ' : ''}${voice.partial}` : text;
  const parsed = useMemo(() => (text.trim() ? parseTaskInput(text) : null), [text]);

  const submit = async () => {
    const value = text.trim();
    if (!value) return;
    const keep = (await onSubmit(value)) === false;
    if (!keep) setText('');
  };

  const preview = parsed ? previewTokens(parsed) : [];

  return (
    <View style={[styles.wrap, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border }]}>
      <View style={styles.inputRow}>
        <Ionicons name="add-circle" size={24} color={theme.colors.primary} />
        <TextInput
          value={shown}
          editable={!voice.listening}
          onChangeText={setText}
          onSubmitEditing={submit}
          placeholder={placeholder}
          placeholderTextColor={theme.colors.textFaint}
          autoFocus={autoFocus}
          returnKeyType="done"
          submitBehavior="submit"
          style={[styles.input, { color: theme.colors.text }]}
          accessibilityLabel="New task"
        />
        {!text.trim() || voice.listening ? <MicButton voice={voice} /> : null}
        {text.trim() && !voice.listening ? (
          <Pressable onPress={submit} hitSlop={10} accessibilityRole="button" accessibilityLabel="Add task">
            <Ionicons name="arrow-up-circle" size={30} color={theme.colors.primary} />
          </Pressable>
        ) : null}
      </View>
      {preview.length > 0 ? (
        <View style={styles.preview}>
          {parsed && parsed.title !== text.trim() ? (
            <Text style={[styles.previewTitle, { color: theme.colors.textMuted }]} numberOfLines={1}>
              “{parsed.title}”
            </Text>
          ) : null}
          <TokenChips tokens={preview} />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { borderWidth: 1, borderRadius: radius.lg, paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
  inputRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  input: { flex: 1, fontSize: fontSize.md, paddingVertical: spacing.sm },
  preview: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6, paddingBottom: spacing.xs },
  previewTitle: { fontSize: fontSize.sm, fontStyle: 'italic', marginRight: spacing.xs, maxWidth: '100%' },
  token: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, paddingVertical: 3, borderRadius: radius.pill },
  tokenText: { fontSize: fontSize.xs, fontWeight: '600' },
});
