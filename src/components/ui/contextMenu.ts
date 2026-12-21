import { Platform } from 'react-native';

/**
 * On desktop a right-click should open the same menu a long press opens on a phone.
 * Spread the result onto a Pressable: `<Pressable onLongPress={open} {...contextMenu(open)} />`. Native gets no props.
 */
export function contextMenu(open: (() => void) | undefined): object {
  if (Platform.OS !== 'web' || !open) return {};
  return {
    onContextMenu: (e: { preventDefault: () => void }) => {
      e.preventDefault();
      open();
    },
  };
}
