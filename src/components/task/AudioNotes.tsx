import { Ionicons } from '@expo/vector-icons';
import { format } from 'date-fns';
import {
  RecordingPresets,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioPlayer,
  useAudioPlayerStatus,
  useAudioRecorder,
  useAudioRecorderState,
} from 'expo-audio';
import * as Haptics from 'expo-haptics';
import { useRef, useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';

import { Button } from '@/components/ui/Button';
import { useDbQuery } from '@/hooks/useDbQuery';
import { useMutation } from '@/hooks/useMutation';
import { deleteAudioNote, formatDuration, getAudioNotes, MAX_AUDIO_NOTE_MS, saveAudioNote, type AudioNote } from '@/features/audio/audioNotes';
import { radius, spacing, typography } from '@/theme/tokens';
import { useTheme } from '@/theme/useTheme';

/** Voice memos on a task: record (up to 10 min), play back, delete. Works in Expo Go and the APK. */
export function AudioNotes({ taskId }: { taskId: string }) {
  const c = useTheme().colors;
  const mutate = useMutation();
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  /** Duration captured when the user taps stop (the auto-stop at the cap uses the cap). */
  const stoppedAt = useRef<number | null>(null);
  // The recording is saved when the recorder reports it finished — after a tap on stop or the 10-min cap.
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY, (status) => {
    if (!status.isFinished) return;
    const durationMs = stoppedAt.current ?? MAX_AUDIO_NOTE_MS;
    stoppedAt.current = null;
    void setAudioModeAsync({ allowsRecording: false }).catch(() => undefined);
    if (status.hasError || !status.url || durationMs < 500) {
      setBusy(false);
      return;
    }
    const uri = status.url;
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    void mutate((db) => saveAudioNote(db, taskId, uri, durationMs))
      .catch((e: unknown) => Alert.alert('Couldn’t save the recording', e instanceof Error ? e.message : String(e)))
      .finally(() => setBusy(false));
  });
  const recState = useAudioRecorderState(recorder, 250);
  const player = useAudioPlayer(null);
  const playStatus = useAudioPlayerStatus(player);
  const { data: notes } = useDbQuery((db) => getAudioNotes(db, taskId), [taskId]);

  const stop = async () => {
    if (!recorder.isRecording) return;
    setBusy(true);
    stoppedAt.current = recorder.getStatus().durationMillis;
    try {
      await recorder.stop();
    } catch (e) {
      setBusy(false);
      Alert.alert('Couldn’t save the recording', e instanceof Error ? e.message : String(e));
    }
  };

  const start = async () => {
    try {
      const perm = await requestRecordingPermissionsAsync();
      if (!perm.granted) {
        Alert.alert('Microphone is off', 'Allow microphone access for CanDo in system settings to record voice notes.');
        return;
      }
      player.pause();
      setPlayingId(null);
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await recorder.prepareToRecordAsync();
      recorder.record({ forDuration: MAX_AUDIO_NOTE_MS / 1000 }); // hard cap so a forgotten recording can't fill the phone
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    } catch (e) {
      Alert.alert('Couldn’t start recording', e instanceof Error ? e.message : String(e));
    }
  };

  const togglePlay = (note: AudioNote) => {
    if (playingId === note.id) {
      if (playStatus.playing) player.pause();
      else {
        if (playStatus.didJustFinish || playStatus.currentTime >= playStatus.duration) void player.seekTo(0);
        player.play();
      }
      return;
    }
    player.replace({ uri: note.uri });
    player.play();
    setPlayingId(note.id);
  };

  const remove = (note: AudioNote) =>
    Alert.alert('Delete voice note?', formatDuration(note.durationMs), [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => {
          if (playingId === note.id) {
            player.pause();
            setPlayingId(null);
          }
          void mutate((db) => deleteAudioNote(db, note.id));
        },
      },
    ]);

  return (
    <View style={styles.root}>
      {(notes ?? []).map((n) => {
        const selected = playingId === n.id;
        const playing = selected && playStatus.playing;
        const progress = selected && playStatus.duration > 0 ? playStatus.currentTime / playStatus.duration : 0;
        return (
          <View key={n.id} style={[styles.row, { borderColor: c.border }]}>
            <Pressable
              onPress={() => togglePlay(n)}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel={playing ? 'Pause voice note' : 'Play voice note'}
            >
              <Ionicons name={playing ? 'pause-circle' : 'play-circle'} size={32} color={c.primary} />
            </Pressable>
            <View style={styles.flex}>
              <View style={[styles.track, { backgroundColor: c.fill }]}>
                <View style={[styles.fill, { backgroundColor: c.primary, width: `${Math.round(progress * 100)}%` }]} />
              </View>
              <Text style={[typography.caption, { color: c.textMuted }]}>
                {selected ? `${formatDuration(playStatus.currentTime * 1000)} / ` : ''}
                {formatDuration(n.durationMs)} · {format(n.createdAt, 'MMM d, HH:mm')}
              </Text>
            </View>
            <Pressable onPress={() => remove(n)} hitSlop={10} accessibilityLabel="Delete voice note">
              <Ionicons name="trash-outline" size={18} color={c.textFaint} />
            </Pressable>
          </View>
        );
      })}
      {recState.isRecording ? (
        <Pressable
          onPress={() => void stop()}
          style={[styles.recording, { backgroundColor: c.danger }]}
          accessibilityRole="button"
          accessibilityLabel="Stop recording"
        >
          <Ionicons name="stop" size={18} color={c.onColor} />
          <Text style={[typography.bodyStrong, { color: c.onColor }]}>Recording {formatDuration(recState.durationMillis)} — tap to save</Text>
        </Pressable>
      ) : (
        <Button label="Record a voice note" icon="mic-outline" small variant="ghost" disabled={busy} onPress={() => void start()} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { gap: spacing.sm },
  flex: { flex: 1, gap: 4 },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.sm, borderBottomWidth: StyleSheet.hairlineWidth },
  track: { height: 4, borderRadius: 2, overflow: 'hidden' },
  fill: { height: 4 },
  recording: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, borderRadius: radius.md, padding: spacing.md },
});
