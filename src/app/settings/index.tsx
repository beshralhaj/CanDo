import Constants from 'expo-constants';
import * as Linking from 'expo-linking';
import { router } from 'expo-router';
import { Platform, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Logo } from '@/components/Logo';
import { Card } from '@/components/ui/Card';
import { ListItem } from '@/components/ui/ListItem';
import { useAccount } from '@/features/account/account';
import { googleAccount } from '@/features/google/googleAuth';
import { SectionHeader } from '@/components/ui/SectionHeader';
import { getPreference } from '@/db/preferences';
import { useAiPrefsStore } from '@/features/ai/aiPrefsStore';
import { useAiKeysStore } from '@/features/ai/keyStore';
import { PROVIDERS } from '@/features/ai/providers';
import { findPreset } from '@/theme/presets';
import { SWATCHES } from '@/theme/swatches';
import { useThemeStore } from '@/stores/themeStore';
import { spacing, typography } from '@/theme/tokens';
import { useTheme } from '@/theme/useTheme';

const MODE_LABEL = { system: 'System', light: 'Light', dark: 'Dark', amoled: 'AMOLED' } as const;

export default function SettingsScreen() {
  const theme = useTheme();
  const c = theme.colors;
  const accountEmail = useAccount((s) => s.email);
  const presetId = useThemeStore((s) => s.presetId);
  const colorMode = useThemeStore((s) => s.colorMode);
  const provider = useAiPrefsStore((s) => s.provider);
  const hasKey = useAiKeysStore((s) => s.hasKey[provider]);
  const lock = getPreference('appLock');

  return (
    <ScrollView contentContainerStyle={styles.content}>
      <Card>
        <ListItem
          title="Appearance"
          subtitle={`${findPreset(presetId).name} · ${MODE_LABEL[colorMode]}`}
          icon="color-palette-outline"
          tint={c.primary}
          chevron
          onPress={() => router.push('/settings/appearance')}
        />
        <ListItem
          title="Kova AI"
          subtitle={hasKey ? `${PROVIDERS[provider].name} connected` : 'Add your API key'}
          icon="sparkles-outline"
          tint={c.accent}
          chevron
          last
          onPress={() => router.push('/settings/ai')}
        />
      </Card>

      <SectionHeader title="Planning" />
      <Card>
        <ListItem
          title="Preferences"
          subtitle="Default list, week start, focus lengths, reminders"
          icon="options-outline"
          tint={c.info}
          chevron
          onPress={() => router.push('/settings/general')}
        />
        <ListItem
          title="Calendar subscriptions"
          subtitle="Show .ics / webcal feeds"
          icon="calendar-outline"
          tint={c.success}
          chevron
          onPress={() => router.push('/settings/calendars')}
        />
        <ListItem
          title="Account & sync"
          subtitle={accountEmail ?? 'Sync your tasks across your devices'}
          icon="person-circle-outline"
          tint={c.info}
          chevron
          onPress={() => router.push('/settings/account')}
          last={Platform.OS === 'web'}
        />
        {/* Google sign-in is a phone-only native module; the desktop app subscribes to calendars by .ics link instead. */}
        {Platform.OS === 'web' ? null : (
          <ListItem
            title="Google Calendar"
            subtitle={googleAccount() ?? 'Show your Google calendars'}
            icon="logo-google"
            tint={c.primary}
            chevron
            last
            onPress={() => router.push('/settings/google')}
          />
        )}
      </Card>

      <SectionHeader title="Privacy & data" />
      <Card>
        <ListItem
          title="App lock"
          subtitle={lock.enabled ? 'On' : 'Off'}
          icon="lock-closed-outline"
          tint={c.warning}
          chevron
          onPress={() => router.push('/settings/security')}
        />
        <ListItem
          title="Backup & restore"
          subtitle="Export or import a JSON backup"
          icon="cloud-download-outline"
          tint={c.danger}
          chevron
          onPress={() => router.push('/settings/backup')}
        />
        <ListItem
          title="Import from other apps"
          subtitle="Todoist, TickTick, Notion, Markdown"
          icon="swap-horizontal-outline"
          tint={c.info}
          chevron
          last
          onPress={() => router.push('/settings/import')}
        />
      </Card>

      <SectionHeader title="More" />
      <Card>
        <ListItem title="Habits" icon="leaf-outline" chevron onPress={() => router.push('/habits')} />
        <ListItem title="Statistics & achievements" icon="stats-chart-outline" chevron onPress={() => router.push('/stats')} />
        <ListItem title="Countdowns" icon="hourglass-outline" chevron onPress={() => router.push('/countdowns')} />
        <ListItem title="Templates" icon="copy-outline" chevron last onPress={() => router.push('/templates')} />
      </Card>

      <SectionHeader title="About" />
      <Card>
        <ListItem
          title="Follow CanDo on Instagram"
          subtitle={`@${INSTAGRAM}`}
          icon="logo-instagram"
          tint={INSTAGRAM_TINT}
          chevron
          onPress={() => void Linking.openURL(`https://www.instagram.com/${INSTAGRAM}/`)}
        />
        <ListItem
          title="Source code & releases"
          subtitle="github.com/beshralhaj/CanDo"
          icon="logo-github"
          chevron
          last
          onPress={() => void Linking.openURL('https://github.com/beshralhaj/CanDo')}
        />
      </Card>

      <View style={styles.about}>
        <Logo size={44} tile />
        <Text style={[typography.bodyStrong, { color: c.text }]}>CanDo {Constants.expoConfig?.version ?? ''}</Text>
        <Text style={[typography.caption, styles.center, { color: c.textMuted }]}>
          Offline-first and open source. Your data stays on this device unless you export it or ask Kova.
        </Text>
        <Text
          style={[typography.caption, { color: c.textFaint }]}
          onPress={() => void Linking.openURL(`https://www.instagram.com/${INSTAGRAM}/`)}
          accessibilityRole="link"
        >
          @{INSTAGRAM}
        </Text>
      </View>
    </ScrollView>
  );
}

const INSTAGRAM = 'can.do.app';
/** Instagram's pink from the shared swatches, so the icon reads on both themes. */
const INSTAGRAM_TINT = SWATCHES[8];

const styles = StyleSheet.create({
  center: { textAlign: 'center' },
  content: { padding: spacing.lg, gap: spacing.md, paddingBottom: spacing.xxxl },
  about: { alignItems: 'center', gap: spacing.xs, paddingTop: spacing.xl, paddingHorizontal: spacing.xl },
});
