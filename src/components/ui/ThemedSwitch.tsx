import { Switch } from 'react-native';

import { useTheme } from '@/theme/useTheme';

import { haptic } from './haptics';

interface ThemedSwitchProps {
  value: boolean;
  onValueChange: (value: boolean) => void;
  accessibilityLabel: string;
  disabled?: boolean;
}

export function ThemedSwitch({ value, onValueChange, accessibilityLabel, disabled }: ThemedSwitchProps) {
  const c = useTheme().colors;
  return (
    <Switch
      value={value}
      onValueChange={(v) => {
        haptic.select();
        onValueChange(v);
      }}
      disabled={disabled}
      accessibilityLabel={accessibilityLabel}
      trackColor={{ false: c.borderStrong, true: c.primary }}
      // The thumb contrasts with the track in every preset (a light primary gets a dark thumb).
      thumbColor={value ? c.primaryText : c.onColor}
      ios_backgroundColor={c.borderStrong}
    />
  );
}
