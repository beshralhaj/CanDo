import { useLayoutEffect, useRef, useState } from 'react';
import { StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import { GestureDetector, useExclusiveGestures, usePanGesture, useTapGesture } from 'react-native-gesture-handler';

import { useTheme } from '@/theme/useTheme';

interface SliderProps {
  /** 0–1 */
  value: number;
  onChange: (value: number) => void;
  accessibilityLabel: string;
  color?: string;
  disabled?: boolean;
}

const THUMB = 26;
/** Values snap to 5 % steps so small finger jitter doesn't change anything. */
const SNAP = 0.05;
const A11Y_STEP = 0.1;

const snap = (v: number) => Math.max(0, Math.min(1, Math.round(v / SNAP) * SNAP));

/**
 * Dependency-free horizontal slider (Expo Go safe).
 * It only takes the touch once the finger moves sideways, so scrolling the screen past it never changes the value;
 * dragging moves the thumb relative to where it was (no jump to the touch point), and a tap nudges it one step.
 */
export function Slider({ value, onChange, accessibilityLabel, color, disabled = false }: SliderProps) {
  const theme = useTheme();
  const tint = color ?? theme.colors.primary;
  const [width, setWidth] = useState(0);
  const clamped = Math.max(0, Math.min(1, value));
  const track = Math.max(1, width - THUMB);
  // Value when the drag began; only touched in gesture callbacks.
  const start = useRef(0);
  // Latest props for gesture callbacks, which may have been created on an earlier render.
  const live = useRef({ clamped, track, onChange });
  useLayoutEffect(() => {
    live.current = { clamped, track, onChange };
  });

  const pan = usePanGesture({
    enabled: !disabled,
    runOnJS: true,
    // Take over only for a clearly sideways drag; vertical swipes keep scrolling the screen.
    activeOffsetX: [-8, 8],
    failOffsetY: [-10, 10],
    onActivate: () => {
      start.current = live.current.clamped;
    },
    onUpdate: (e) => {
      if (!('translationX' in e)) return;
      const { clamped: now, track: span, onChange: emit } = live.current;
      const next = snap(start.current + e.translationX / span);
      if (next !== snap(now)) emit(next);
    },
  });
  const tap = useTapGesture({
    enabled: !disabled,
    runOnJS: true,
    onActivate: (e) => {
      if (!('x' in e)) return;
      const { clamped: now, track: span, onChange: emit } = live.current;
      // A tap steps toward the tapped side instead of jumping there.
      const dir = e.x > now * span + THUMB / 2 ? 1 : -1;
      emit(snap(now + dir * A11Y_STEP));
    },
  });
  const gesture = useExclusiveGestures(pan, tap);

  const onLayout = (e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width);
  const left = clamped * Math.max(0, width - THUMB);

  return (
    <GestureDetector gesture={gesture}>
      <View
        style={[styles.hit, disabled && styles.disabled]}
        onLayout={onLayout}
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel={accessibilityLabel}
        accessibilityValue={{ min: 0, max: 100, now: Math.round(clamped * 100) }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={(e) => {
          const delta = e.nativeEvent.actionName === 'increment' ? A11Y_STEP : -A11Y_STEP;
          onChange(snap(clamped + delta));
        }}
      >
        <View pointerEvents="none" style={[styles.track, { backgroundColor: theme.colors.fill }]}>
          <View style={[styles.fill, { width: left + THUMB / 2, backgroundColor: tint }]} />
        </View>
        <View
          pointerEvents="none"
          style={[styles.thumb, { left, backgroundColor: theme.colors.surface, borderColor: tint, shadowColor: theme.colors.shadow }]}
        />
      </View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  hit: { height: 40, justifyContent: 'center' },
  disabled: { opacity: 0.4 },
  track: { height: 6, borderRadius: 3, overflow: 'hidden' },
  fill: { height: 6 },
  thumb: {
    position: 'absolute',
    width: THUMB,
    height: THUMB,
    borderRadius: THUMB / 2,
    borderWidth: 2,
    shadowOpacity: 0.2,
    shadowRadius: 3,
    shadowOffset: { width: 0, height: 1 },
    elevation: 2,
  },
});
