import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { IconButton } from './IconButton';

/** Search · Habits · Settings — the same three header shortcuts on every tab. */
export function HeaderActions() {
  return (
    <View style={styles.row}>
      <IconButton icon="search" accessibilityLabel="Search" onPress={() => router.push('/search')} />
      <IconButton icon="leaf-outline" accessibilityLabel="Habits" onPress={() => router.push('/habits')} />
      <IconButton icon="settings-outline" accessibilityLabel="Settings" onPress={() => router.push('/settings')} />
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', marginRight: 6 },
});
