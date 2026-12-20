import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet } from 'react-native';

import type { Priority } from '@/features/tasks/types';
import { borderWidth } from '@/theme/tokens';
import { useTheme } from '@/theme/useTheme';

interface CheckboxProps {
  checked: boolean;
  onToggle: () => void;
  priority?: Priority;
  size?: number;
  round?: boolean;
  accessibilityLabel?: string;
}

/** Task / checklist checkbox; the border colour encodes priority. */
export function Checkbox({ checked, onToggle, priority = 0, size = 22, round = false, accessibilityLabel }: CheckboxProps) {
  const theme = useTheme();
  const color = checked ? theme.colors.textFaint : theme.priority[priority];
  return (
    <Pressable
      onPress={onToggle}
      hitSlop={10}
      accessibilityRole="checkbox"
      accessibilityState={{ checked }}
      accessibilityLabel={accessibilityLabel}
      style={[
        styles.box,
        {
          width: size,
          height: size,
          borderRadius: round ? size / 2 : 6,
          borderColor: color,
          backgroundColor: checked ? color : priority > 0 ? `${color}1A` : 'transparent',
        },
      ]}
    >
      {checked ? <Ionicons name="checkmark" size={size - 6} color={theme.colors.surface} /> : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  box: { borderWidth: borderWidth.strong, alignItems: 'center', justifyContent: 'center' },
});
