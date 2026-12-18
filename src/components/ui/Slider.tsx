import { useState } from 'react';
import { StyleSheet, View, type GestureResponderEvent, type LayoutChangeEvent } from 'react-native';

import { useTheme } from '@/theme/useTheme';

interface SliderProps {
  /** 0–1 */
  value: number;
  onChange: (value: number) => void;
  accessibilityLabel: string;
  color?: string;
  disabled?: boolean;
}

const THUMB = 22;
const STEP = 0.1;

/** Dependency-free horizontal slider (Expo Go safe) using the plain responder system. Supports drag, tap and screen-reader increments. */
export function Slider({ value, onChange, accessibilityLabel, color, disabled = false }: SliderProps) {
  const theme = useTheme();
  const tint = color ?? theme.colors.primary;
  const [width, setWidth] = useState(0);

  const update = (e: GestureResponderEvent) => {
    if (width <= 0 || disabled) return;
    const x = e.nativeEvent.locationX;
    onChange(Math.max(0, Math.min(1, (x - THUMB / 2) / (width - THUMB))));
  };

  const onLayout = (e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width);

  const clamped = Math.max(0, Math.min(1, value));
  const left = clamped * Math.max(0, width - THUMB);

  return (
    <View
      style={[styles.hit, disabled && styles.disabled]}
      onLayout={onLayout}
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={accessibilityLabel}
      accessibilityValue={{ min: 0, max: 100, now: Math.round(clamped * 100) }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={(e) => {
        const delta = e.nativeEvent.actionName === 'increment' ? STEP : -STEP;
        onChange(Math.max(0, Math.min(1, clamped + delta)));
      }}
      onStartShouldSetResponder={() => !disabled}
      onMoveShouldSetResponder={() => !disabled}
      onResponderTerminationRequest={() => false}
      onResponderGrant={update}
      onResponderMove={update}
    >
      <View pointerEvents="none" style={[styles.track, { backgroundColor: theme.colors.fill }]}>
        <View style={[styles.fill, { width: left + THUMB / 2, backgroundColor: tint }]} />
      </View>
      <View
        pointerEvents="none"
        style={[styles.thumb, { left, backgroundColor: theme.colors.surface, borderColor: tint, shadowColor: theme.colors.shadow }]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  hit: { height: 36, justifyContent: 'center' },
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
