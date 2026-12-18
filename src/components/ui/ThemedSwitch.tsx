import { Switch } from 'react-native';

import { useTheme } from '@/theme/useTheme';

interface ThemedSwitchProps {
  value: boolean;
  onValueChange: (value: boolean) => void;
  accessibilityLabel: string;
  disabled?: boolean;
}

export function ThemedSwitch({ value, onValueChange, accessibilityLabel, disabled }: ThemedSwitchProps) {
  const theme = useTheme();
  return (
    <Switch
      value={value}
      onValueChange={onValueChange}
      disabled={disabled}
      accessibilityLabel={accessibilityLabel}
      trackColor={{ false: theme.colors.borderStrong, true: theme.colors.primary }}
      thumbColor="#FFFFFF"
      ios_backgroundColor={theme.colors.borderStrong}
    />
  );
}
