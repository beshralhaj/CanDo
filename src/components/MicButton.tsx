import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet } from 'react-native';

import type { VoiceCapture } from '@/features/voice/useVoiceCapture';
import { useTheme } from '@/theme/useTheme';

/** Microphone toggle for a `useVoiceCapture` session. Explains the fallback when unsupported. */
export function MicButton({ voice, size = 24 }: { voice: VoiceCapture; size?: number }) {
  const theme = useTheme();
  const c = theme.colors;
  return (
    <Pressable
      onPress={() => (voice.listening ? voice.stop() : void voice.start())}
      hitSlop={10}
      style={[styles.btn, voice.listening && { backgroundColor: c.danger }]}
      accessibilityRole="button"
      accessibilityLabel={voice.listening ? 'Stop dictation' : 'Dictate with your voice'}
      accessibilityState={{ busy: voice.listening }}
    >
      <Ionicons name={voice.listening ? 'stop' : 'mic-outline'} size={size - 4} color={voice.listening ? '#FFFFFF' : c.textMuted} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  btn: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
});
