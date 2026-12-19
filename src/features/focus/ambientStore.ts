import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio';
import { create } from 'zustand';

import type { IconName } from '@/components/ui/ListItem';

/** Original, procedurally generated loops (scripts/generate-sounds.mjs). */
export const AMBIENT_SOUNDS = [
  { id: 'rain', label: 'Rain', icon: 'rainy-outline', source: require('../../../assets/sounds/rain.wav') as number },
  { id: 'waves', label: 'Waves', icon: 'water-outline', source: require('../../../assets/sounds/waves.wav') as number },
  { id: 'fan', label: 'Fan', icon: 'aperture-outline', source: require('../../../assets/sounds/fan.wav') as number },
  { id: 'brown', label: 'Brown noise', icon: 'radio-outline', source: require('../../../assets/sounds/brown.wav') as number },
  { id: 'pink', label: 'Pink noise', icon: 'pulse-outline', source: require('../../../assets/sounds/pink.wav') as number },
  { id: 'white', label: 'White noise', icon: 'cellular-outline', source: require('../../../assets/sounds/white.wav') as number },
] as const satisfies readonly { id: string; label: string; icon: IconName; source: number }[];

export type AmbientId = (typeof AMBIENT_SOUNDS)[number]['id'];

interface AmbientState {
  playing: boolean;
  /** 0 = off. */
  volumes: Record<AmbientId, number>;
  master: number;
  setVolume: (id: AmbientId, volume: number) => void;
  setMaster: (volume: number) => void;
  toggle: () => void;
  stopAll: () => void;
}

const players = new Map<AmbientId, AudioPlayer>();
let audioModeSet = false;

function ensureAudioMode(): void {
  if (audioModeSet) return;
  audioModeSet = true;
  void setAudioModeAsync({ playsInSilentMode: true, interruptionMode: 'mixWithOthers', shouldPlayInBackground: false }).catch(() => {
    audioModeSet = false;
  });
}

function sync(state: Pick<AmbientState, 'playing' | 'volumes' | 'master'>): void {
  for (const sound of AMBIENT_SOUNDS) {
    // Sliders are linear but hearing is logarithmic: squaring gives fine control at the quiet end.
    const level = (state.volumes[sound.id] * state.master) ** 2;
    const existing = players.get(sound.id);
    if (!state.playing || level <= 0) {
      if (existing) {
        existing.pause();
        if (level <= 0) {
          existing.remove();
          players.delete(sound.id);
        }
      }
      continue;
    }
    try {
      ensureAudioMode();
      const player = existing ?? createAudioPlayer(sound.source);
      if (!existing) {
        player.loop = true;
        players.set(sound.id, player);
      }
      player.volume = level;
      if (!player.playing) player.play();
    } catch {
      // Audio unavailable (e.g. web without interaction) — the mixer just stays silent.
    }
  }
}

const silent = Object.fromEntries(AMBIENT_SOUNDS.map((s) => [s.id, 0])) as Record<AmbientId, number>;

/** Ambient / white-noise mixer: any combination of loops, each with its own volume. */
export const useAmbientStore = create<AmbientState>((set, get) => ({
  playing: false,
  volumes: silent,
  master: 0.8,
  setVolume: (id, volume) => {
    const volumes = { ...get().volumes, [id]: volume };
    const anyOn = Object.values(volumes).some((v) => v > 0);
    const playing = anyOn && (get().playing || volume > 0);
    set({ volumes, playing });
    sync({ ...get(), volumes, playing });
  },
  setMaster: (master) => {
    set({ master });
    sync(get());
  },
  toggle: () => {
    const s = get();
    const anyOn = Object.values(s.volumes).some((v) => v > 0);
    const volumes = anyOn ? s.volumes : { ...s.volumes, rain: 0.6 };
    const playing = !s.playing;
    set({ playing, volumes });
    sync({ ...s, playing, volumes });
  },
  stopAll: () => {
    set({ playing: false });
    sync({ ...get(), playing: false });
  },
}));
