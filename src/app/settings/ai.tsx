import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import { Alert, Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { KovaAvatar } from '@/features/ai/KovaAvatar';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { ListItem } from '@/components/ui/ListItem';
import { SectionHeader } from '@/components/ui/SectionHeader';
import { TextField } from '@/components/ui/TextField';
import { ThemedSwitch } from '@/components/ui/ThemedSwitch';
import { useAiPrefsStore } from '@/features/ai/aiPrefsStore';
import { AiError, testConnection } from '@/features/ai/client';
import { deleteApiKey, getApiKey, saveApiKey, useAiKeysStore } from '@/features/ai/keyStore';
import { ANTHROPIC_VERSION, PROVIDER_ORDER, PROVIDERS, type AiProviderId } from '@/features/ai/providers';
import { alpha } from '@/theme/color';
import { borderWidth, radius, size, spacing, typography } from '@/theme/tokens';
import { useTheme } from '@/theme/useTheme';

type TestState = { status: 'idle' } | { status: 'testing' } | { status: 'ok'; detail: string; ms: number } | { status: 'error'; detail: string };

export default function AiSettingsScreen() {
  const theme = useTheme();
  const c = theme.colors;
  const { provider, models, context, setProvider, setModel, setContext } = useAiPrefsStore();
  const hasKey = useAiKeysStore((s) => s.hasKey);
  const hints = useAiKeysStore((s) => s.hints);
  const info = PROVIDERS[provider];
  const model = models[provider];
  const isPreset = info.models.some((m) => m.id === model);

  const [keyInput, setKeyInput] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [editingKey, setEditingKey] = useState(false);
  const [customModel, setCustomModel] = useState(isPreset ? '' : model);
  const [test, setTest] = useState<TestState>({ status: 'idle' });

  const switchProvider = (p: AiProviderId) => {
    setProvider(p);
    setKeyInput('');
    setEditingKey(false);
    setShowKey(false);
    const m = models[p];
    setCustomModel(PROVIDERS[p].models.some((x) => x.id === m) ? '' : m);
    setTest({ status: 'idle' });
  };

  const saveKey = async () => {
    try {
      await saveApiKey(provider, keyInput);
      setKeyInput('');
      setEditingKey(false);
      setShowKey(false);
      setTest({ status: 'idle' });
    } catch (e) {
      Alert.alert('Couldn’t save key', e instanceof Error ? e.message : String(e));
    }
  };

  const removeKey = () =>
    Alert.alert(`Remove ${info.short} key?`, 'It is deleted from this device’s secure storage.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: () => {
          setTest({ status: 'idle' });
          void deleteApiKey(provider);
        },
      },
    ]);

  const runTest = async () => {
    setTest({ status: 'testing' });
    const started = Date.now();
    try {
      const key = keyInput.trim() || (await getApiKey(provider));
      if (!key) throw new AiError('auth', 'Paste or save an API key first.');
      const reply = await testConnection(provider, model, key);
      setTest({ status: 'ok', detail: `${model} replied “${reply || 'OK'}”`, ms: Date.now() - started });
    } catch (e) {
      setTest({ status: 'error', detail: e instanceof Error ? e.message : String(e) });
    }
  };

  const applyCustom = () => {
    const id = customModel.trim();
    if (id) setModel(provider, id);
  };

  return (
    <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <View style={styles.hero}>
        <KovaAvatar size={56} />
        <View style={styles.flex}>
          <Text style={[typography.headline, { color: c.text }]}>Bring your own key</Text>
          <Text style={[typography.caption, { color: c.textMuted }]}>
            Kova talks directly from this device to the provider you choose. No CanDo server in between.
          </Text>
        </View>
      </View>

      <SectionHeader title="Provider" />
      <View style={styles.providers}>
        {PROVIDER_ORDER.map((p) => {
          const active = p === provider;
          return (
            <Pressable
              key={p}
              onPress={() => switchProvider(p)}
              style={[
                styles.provider,
                { backgroundColor: active ? alpha(PROVIDERS[p].color, 0.12) : c.surface, borderColor: active ? PROVIDERS[p].color : c.border },
              ]}
              accessibilityRole="radio"
              accessibilityState={{ selected: active }}
              accessibilityLabel={`${PROVIDERS[p].name}${hasKey[p] ? ', key saved' : ''}`}
            >
              <View style={[styles.providerDot, { backgroundColor: PROVIDERS[p].color }]} />
              <Text style={[typography.callout, { color: c.text, fontWeight: '700' }]}>{PROVIDERS[p].short}</Text>
              <Text style={[typography.caption, { color: hasKey[p] ? c.success : c.textFaint }]}>{hasKey[p] ? '● Key saved' : 'No key'}</Text>
            </Pressable>
          );
        })}
      </View>

      <SectionHeader title={`${info.name} API key`} />
      <Card padded>
        {hasKey[provider] && !editingKey ? (
          <View style={styles.keyRow}>
            <Ionicons name="key" size={18} color={c.success} />
            <Text style={[typography.body, styles.flex, styles.mono, { color: c.text }]}>{hints[provider] ?? '••••'}</Text>
            <Button label="Replace" variant="soft" small onPress={() => setEditingKey(true)} />
            <Button label="Remove" variant="ghost" small onPress={removeKey} />
          </View>
        ) : (
          <View style={styles.keyEdit}>
            <View style={styles.keyRow}>
              <View style={styles.flex}>
                <TextField
                  value={keyInput}
                  onChangeText={setKeyInput}
                  placeholder={info.keyPlaceholder}
                  secureTextEntry={!showKey}
                  autoCapitalize="none"
                  autoCorrect={false}
                  autoComplete="off"
                  importantForAutofill="no"
                  textContentType="none"
                  accessibilityLabel={`${info.name} API key`}
                />
              </View>
              <Pressable
                onPress={() => setShowKey((v) => !v)}
                hitSlop={8}
                style={styles.eye}
                accessibilityRole="button"
                accessibilityLabel={showKey ? 'Hide key' : 'Show key'}
              >
                <Ionicons name={showKey ? 'eye-off-outline' : 'eye-outline'} size={22} color={c.textMuted} />
              </Pressable>
            </View>
            <View style={styles.buttons}>
              <Button label="Save key" icon="lock-closed" onPress={() => void saveKey()} disabled={!keyInput.trim()} />
              {editingKey ? (
                <Button
                  label="Cancel"
                  variant="ghost"
                  onPress={() => {
                    setEditingKey(false);
                    setKeyInput('');
                  }}
                />
              ) : null}
              <View style={styles.flex} />
              <Button label="Get a key" icon="open-outline" variant="ghost" small onPress={() => void Linking.openURL(info.keyUrl)} />
            </View>
          </View>
        )}
        <View style={[styles.privacy, { backgroundColor: c.fill }]}>
          <Ionicons name="shield-checkmark-outline" size={16} color={c.success} />
          <Text style={[typography.caption, styles.flex, { color: c.textMuted }]}>
            Stored only in this device’s secure keystore (Keychain, Android Keystore or the computer’s credential store). Never written to the database, backups
            or logs, and never shown in full.
          </Text>
        </View>
      </Card>

      <SectionHeader title="Model" />
      <Card>
        {info.models.map((m, i) => (
          <ListItem
            key={m.id}
            title={m.label}
            subtitle={`${m.id} · ${m.note}`}
            right={
              model === m.id ? (
                <Ionicons name="checkmark-circle" size={22} color={c.primary} />
              ) : (
                <Ionicons name="ellipse-outline" size={22} color={c.textFaint} />
              )
            }
            last={i === info.models.length - 1}
            onPress={() => {
              setModel(provider, m.id);
              setCustomModel('');
              setTest({ status: 'idle' });
            }}
          />
        ))}
      </Card>
      <View style={styles.customRow}>
        <View style={styles.flex}>
          <TextField
            label="Custom model ID"
            value={customModel}
            onChangeText={setCustomModel}
            onSubmitEditing={applyCustom}
            placeholder={`any ${info.short} model id`}
            autoCapitalize="none"
            autoCorrect={false}
            hint={!isPreset ? `Using custom model “${model}”.` : 'Type any model id your key can access.'}
          />
        </View>
        <Button label="Use" small variant="soft" onPress={applyCustom} disabled={!customModel.trim() || customModel.trim() === model} style={styles.useBtn} />
      </View>
      {provider === 'anthropic' ? (
        <Text style={[typography.caption, { color: c.textFaint }]}>
          Messages API · anthropic-version {ANTHROPIC_VERSION} · no temperature/top_p/top_k sent.
        </Text>
      ) : null}

      <Card padded>
        <View style={styles.keyRow}>
          <View style={styles.flex}>
            <Text style={[typography.bodyStrong, { color: c.text }]}>Test connection</Text>
            <Text style={[typography.caption, { color: c.textMuted }]}>
              Sends one tiny request to {info.short} with model {model}.
            </Text>
          </View>
          <Button
            label="Test"
            icon="pulse"
            small
            loading={test.status === 'testing'}
            onPress={() => void runTest()}
            disabled={!hasKey[provider] && !keyInput.trim()}
          />
        </View>
        {test.status === 'ok' ? (
          <View style={[styles.status, { backgroundColor: alpha(c.success, 0.12) }]}>
            <Ionicons name="checkmark-circle" size={18} color={c.success} />
            <Text style={[typography.callout, styles.flex, { color: c.text }]}>
              Connected in {(test.ms / 1000).toFixed(1)}s — {test.detail}
            </Text>
          </View>
        ) : test.status === 'error' ? (
          <View style={[styles.status, { backgroundColor: alpha(c.danger, 0.1) }]}>
            <Ionicons name="alert-circle" size={18} color={c.danger} />
            <Text style={[typography.callout, styles.flex, { color: c.text }]}>{test.detail}</Text>
          </View>
        ) : null}
      </Card>

      <SectionHeader title="What Kova can see" />
      <Card>
        <ListItem
          title="Tasks"
          subtitle="Overdue, today, next 7 days, unscheduled"
          icon="checkbox-outline"
          right={<ThemedSwitch value={context.tasks} onValueChange={(v) => setContext({ tasks: v })} accessibilityLabel="Share tasks" />}
        />
        <ListItem
          title="Lists"
          subtitle="Names and open counts"
          icon="list-outline"
          right={<ThemedSwitch value={context.lists} onValueChange={(v) => setContext({ lists: v })} accessibilityLabel="Share lists" />}
        />
        <ListItem
          title="Habits"
          subtitle="Today’s habits and streaks"
          icon="leaf-outline"
          last
          right={<ThemedSwitch value={context.habits} onValueChange={(v) => setContext({ habits: v })} accessibilityLabel="Share habits" />}
        />
      </Card>
      <Text style={[typography.caption, { color: c.textFaint }]}>
        Only what’s switched on is sent, and only when you message Kova. Calendar events and working hours are included with tasks so Kova can schedule around
        them.
      </Text>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  mono: { fontVariant: ['tabular-nums'], letterSpacing: 1 },
  content: { padding: spacing.lg, gap: spacing.md, paddingBottom: spacing.xxxl },
  hero: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  providers: { flexDirection: 'row', gap: spacing.sm },
  provider: { flex: 1, borderWidth: borderWidth.strong, borderRadius: radius.lg, padding: spacing.md, gap: spacing.xs, minHeight: 84 },
  providerDot: { width: 10, height: 10, borderRadius: radius.pill },
  keyRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  keyEdit: { gap: spacing.sm },
  eye: { width: size.tap, height: size.tap, alignItems: 'center', justifyContent: 'center' },
  buttons: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  privacy: { flexDirection: 'row', gap: spacing.sm, borderRadius: radius.md, padding: spacing.md, marginTop: spacing.md },
  customRow: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
  useBtn: { marginTop: spacing.xl - spacing.xxs },
  status: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, borderRadius: radius.md, padding: spacing.md, marginTop: spacing.md },
});
