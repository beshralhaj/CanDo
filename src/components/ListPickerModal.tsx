import { Ionicons } from '@expo/vector-icons';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import type { TaskList } from '@/features/lists/listRepository';
import { fontSize, radius, spacing } from '@/theme/tokens';
import { useTheme } from '@/theme/useTheme';

interface ListPickerModalProps {
  visible: boolean;
  lists: TaskList[];
  selectedId: string | null;
  title?: string;
  onSelect: (list: TaskList) => void;
  onClose: () => void;
}

export function ListPickerModal({ visible, lists, selectedId, title = 'Move to list', onSelect, onClose }: ListPickerModalProps) {
  const theme = useTheme();
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <View style={[styles.backdrop, { backgroundColor: theme.colors.overlay }]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Dismiss" />
        <View style={[styles.sheet, { backgroundColor: theme.colors.surface }]}>
          <Text style={[styles.title, { color: theme.colors.text }]}>{title}</Text>
          <ScrollView style={styles.scroll}>
            {lists.map((list) => (
              <Pressable
                key={list.id}
                onPress={() => onSelect(list)}
                style={({ pressed }) => [styles.row, pressed && { backgroundColor: theme.colors.surfaceAlt }]}
                accessibilityRole="button"
                accessibilityState={{ selected: list.id === selectedId }}
              >
                <Ionicons
                  name={list.isSystem ? 'file-tray' : 'list'}
                  size={20}
                  color={list.color ?? theme.colors.primary}
                />
                <Text style={[styles.name, { color: theme.colors.text }]} numberOfLines={1}>
                  {list.name}
                </Text>
                {list.id === selectedId ? <Ionicons name="checkmark" size={20} color={theme.colors.primary} /> : null}
              </Pressable>
            ))}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'flex-end' },
  sheet: { borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl, paddingTop: spacing.lg, paddingBottom: spacing.xxl, maxHeight: '70%' },
  title: { fontSize: fontSize.lg, fontWeight: '700', paddingHorizontal: spacing.xl, marginBottom: spacing.sm },
  scroll: { flexGrow: 0 },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: spacing.xl, paddingVertical: spacing.md },
  name: { flex: 1, fontSize: fontSize.md },
});
