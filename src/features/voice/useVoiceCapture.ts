import { requireOptionalNativeModule } from 'expo';
import type { ExpoSpeechRecognitionModuleType } from 'expo-speech-recognition/build/ExpoSpeechRecognitionModule.types';
import { useEffect, useRef, useState } from 'react';
import { Alert } from 'react-native';

/**
 * Speech-to-text via expo-speech-recognition (Android's / iOS's on-device recognizer).
 * The native module is looked up with `requireOptionalNativeModule`, which returns null in Expo Go
 * instead of throwing — so importing this hook can never crash the app there.
 */
const Speech = requireOptionalNativeModule<ExpoSpeechRecognitionModuleType>('ExpoSpeechRecognition');

export const voiceSupported = Speech !== null;

type Sub = { remove: () => void };

export interface VoiceCapture {
  listening: boolean;
  /** Live (partial) transcript while listening. */
  partial: string;
  start: () => Promise<void>;
  stop: () => void;
}

/** `onFinal` receives the final transcript once the user stops speaking. */
export function useVoiceCapture(onFinal: (text: string) => void): VoiceCapture {
  const [listening, setListening] = useState(false);
  const [partial, setPartial] = useState('');
  const subs = useRef<Sub[]>([]);
  const finalRef = useRef(onFinal);

  useEffect(() => {
    finalRef.current = onFinal;
  });

  const cleanup = () => {
    for (const s of subs.current) s.remove();
    subs.current = [];
  };

  useEffect(
    () => () => {
      for (const s of subs.current) s.remove();
      subs.current = [];
      Speech?.abort();
    },
    [],
  );

  const start = async () => {
    if (!Speech) {
      Alert.alert(
        'Voice capture needs the CanDo app build',
        'Expo Go doesn’t include speech recognition. Install the CanDo APK to dictate tasks here — or tap the microphone on your keyboard to dictate now.',
      );
      return;
    }
    try {
      const perm = await Speech.requestPermissionsAsync();
      if (!perm.granted) {
        Alert.alert('Microphone is off', 'Allow microphone access for CanDo in system settings to dictate.');
        return;
      }
      if (!Speech.isRecognitionAvailable()) {
        Alert.alert('Speech recognition unavailable', 'Install or enable Google speech services (or your device’s voice input) and try again.');
        return;
      }
      cleanup();
      let latest = '';
      subs.current = [
        Speech.addListener('result', (e) => {
          latest = e.results[0]?.transcript ?? latest;
          setPartial(latest);
          if (e.isFinal && latest.trim()) finalRef.current(latest.trim());
        }),
        Speech.addListener('error', (e) => {
          if (e.error !== 'aborted' && e.error !== 'no-speech') Alert.alert('Couldn’t hear that', e.message || 'Try again in a quieter place.');
        }),
        Speech.addListener('end', () => {
          setListening(false);
          setPartial('');
          cleanup();
        }),
      ];
      setPartial('');
      setListening(true);
      Speech.start({ lang: Intl.DateTimeFormat().resolvedOptions().locale || 'en-US', interimResults: true, continuous: false, addsPunctuation: true });
    } catch {
      setListening(false);
      cleanup();
      Alert.alert('Voice capture failed', 'Speech recognition could not start on this device.');
    }
  };

  const stop = () => Speech?.stop();

  return { listening, partial, start, stop };
}
