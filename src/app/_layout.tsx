import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import { NavigationBar } from 'expo-navigation-bar';
import { SQLiteProvider } from 'expo-sqlite';
import { StatusBar } from 'expo-status-bar';
import { Suspense, useMemo } from 'react';
import { ActivityIndicator, Platform, StyleSheet, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppServices } from '@/components/AppServices';
import { useLayout } from '@/hooks/useLayout';
import { LockOverlay } from '@/components/LockOverlay';
import { Logo } from '@/components/Logo';
import { SyncPrompt } from '@/components/SyncPrompt';
import { WebAlertHost } from '@/components/ui/WebAlert';
import { UndoToast } from '@/components/UndoToast';
import { migrateDbIfNeeded } from '@/db/database';
import { DATABASE_NAME } from '@/db/schema';
import { typography } from '@/theme/tokens';
import { useTheme } from '@/theme/useTheme';

function Splash() {
  const theme = useTheme();
  return (
    <View style={[styles.splash, { backgroundColor: theme.colors.background }]}>
      <Logo size={88} color={theme.dark ? theme.colors.text : undefined} />
      <ActivityIndicator color={theme.colors.primary} style={styles.spinner} />
    </View>
  );
}

export default function RootLayout() {
  return (
    <GestureHandlerRootView style={styles.root}>
      <SafeAreaProvider>
        <RootNavigator />
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

function RootNavigator() {
  const theme = useTheme();
  const c = theme.colors;
  // Edge-to-edge: keep screen content clear of the Android 3-button navigation bar.
  const bottom = useSafeAreaInsets().bottom;
  const { gutter } = useLayout();
  const navTheme = useMemo(() => {
    const base = theme.dark ? DarkTheme : DefaultTheme;
    return {
      ...base,
      colors: { ...base.colors, primary: c.primary, background: c.background, card: c.background, text: c.text, border: c.border, notification: c.danger },
    };
  }, [theme, c]);

  return (
    <ThemeProvider value={navTheme}>
      <Suspense fallback={<Splash />}>
        <SQLiteProvider databaseName={DATABASE_NAME} onInit={migrateDbIfNeeded} useSuspense>
          <AppServices />
          <Stack
            screenOptions={{
              headerShadowVisible: false,
              headerStyle: { backgroundColor: c.background },
              headerTintColor: c.text,
              headerTitleStyle: { fontWeight: '700', fontSize: typography.headline.fontSize },
              headerBackButtonDisplayMode: 'minimal',
              contentStyle: { backgroundColor: c.background, paddingBottom: bottom, paddingHorizontal: gutter },
            }}
          >
            <Stack.Screen name="(tabs)" options={{ headerShown: false, contentStyle: { backgroundColor: c.background } }} />
            <Stack.Screen name="list/[id]" options={{ title: '' }} />
            <Stack.Screen name="smart/[key]" options={{ title: '' }} />
            <Stack.Screen name="custom/[id]" options={{ title: '' }} />
            <Stack.Screen name="tag/[id]" options={{ title: '' }} />
            <Stack.Screen name="task/[id]" options={{ title: '' }} />
            <Stack.Screen name="templates" options={{ title: 'Templates' }} />
            <Stack.Screen name="matrix" options={{ title: 'Eisenhower Matrix' }} />
            <Stack.Screen name="search" options={{ title: 'Search', animation: 'fade' }} />
            <Stack.Screen name="habits/index" options={{ title: 'Habits' }} />
            <Stack.Screen name="habits/[id]" options={{ title: '' }} />
            <Stack.Screen name="countdowns" options={{ title: 'Countdowns' }} />
            <Stack.Screen name="stats" options={{ title: 'Statistics' }} />
            <Stack.Screen name="settings/index" options={{ title: 'Settings' }} />
            <Stack.Screen name="settings/appearance" options={{ title: 'Appearance' }} />
            <Stack.Screen name="settings/ai" options={{ title: 'Kova · AI' }} />
            <Stack.Screen name="settings/calendars" options={{ title: 'Calendar subscriptions' }} />
            <Stack.Screen name="settings/security" options={{ title: 'App lock' }} />
            <Stack.Screen name="settings/backup" options={{ title: 'Backup & restore' }} />
            <Stack.Screen name="settings/import" options={{ title: 'Import from other apps' }} />
            <Stack.Screen name="settings/google" options={{ title: 'Google Calendar' }} />
            <Stack.Screen name="settings/account" options={{ title: 'Account & sync' }} />
            <Stack.Screen name="settings/general" options={{ title: 'Preferences' }} />
            <Stack.Screen name="add" options={{ title: 'Quick add', presentation: 'modal' }} />
            <Stack.Screen name="share" options={{ title: 'Add to CanDo', presentation: 'modal' }} />
            <Stack.Screen name="list-form" options={{ title: 'List', presentation: 'modal' }} />
            <Stack.Screen name="tag-form" options={{ title: 'Tag', presentation: 'modal' }} />
            <Stack.Screen name="habit-form" options={{ title: 'Habit', presentation: 'modal' }} />
            <Stack.Screen name="countdown-form" options={{ title: 'Countdown', presentation: 'modal' }} />
            <Stack.Screen name="smart-list-form" options={{ title: 'Smart list', presentation: 'modal' }} />
          </Stack>
          <UndoToast />
          <SyncPrompt />
          {Platform.OS === 'web' ? <WebAlertHost /> : null}
          <LockOverlay />
        </SQLiteProvider>
      </Suspense>
      <StatusBar style={theme.dark ? 'light' : 'dark'} />
      <NavigationBar style={theme.dark ? 'light' : 'dark'} />
    </ThemeProvider>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  splash: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  spinner: { marginTop: 24 },
});
