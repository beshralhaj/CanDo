import { Ionicons } from '@expo/vector-icons';
import { format } from 'date-fns';
import { useNetworkState } from 'expo-network';
import { router } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import Storage from 'expo-sqlite/kv-store';
import { useRef, useState } from 'react';
import { ActivityIndicator, Alert, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View, type ScrollViewInstance } from 'react-native';

import { Markdown } from '@/components/Markdown';
import { MicButton } from '@/components/MicButton';
import { ActionCards } from '@/components/kova/ActionCards';
import { Button } from '@/components/ui/Button';
import { ListItem } from '@/components/ui/ListItem';
import { Sheet } from '@/components/ui/Sheet';
import { getPreference } from '@/db/preferences';
import { useDbQuery } from '@/hooks/useDbQuery';
import { useMutation } from '@/hooks/useMutation';
import { KovaAvatar } from '@/features/ai/KovaAvatar';
import { extractActions } from '@/features/ai/actions';
import { useAiPrefsStore } from '@/features/ai/aiPrefsStore';
import { AiError, sendChat, type ChatMessage } from '@/features/ai/client';
import { buildContext } from '@/features/ai/context';
import { addMessage, createConversation, deleteAllConversations, deleteConversation, getConversations, getMessages } from '@/features/ai/conversationRepository';
import { getApiKey, useAiKeysStore } from '@/features/ai/keyStore';
import { kovaSystemPrompt, QUICK_PROMPTS } from '@/features/ai/prompts';
import { PROVIDER_ORDER, PROVIDERS } from '@/features/ai/providers';
import { parseTaskInput } from '@/features/tasks/nlp/parseTaskInput';
import { createTaskFromText } from '@/features/tasks/taskRepository';
import { useVoiceCapture } from '@/features/voice/useVoiceCapture';
import { invalidateData } from '@/stores/dataStore';
import { alpha } from '@/theme/color';
import { radius, spacing, typography } from '@/theme/tokens';
import { useTheme } from '@/theme/useTheme';

const HISTORY_TURNS = 20;
const APPLIED_KEY = 'kova.applied';

function loadApplied(): Record<string, string> {
  try {
    const raw = Storage.getItemSync(APPLIED_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : {};
    return typeof parsed === 'object' && parsed !== null ? (parsed as Record<string, string>) : {};
  } catch {
    return {};
  }
}

function errorHelp(e: unknown): { title: string; message: string; settings: boolean } {
  if (e instanceof AiError) {
    switch (e.kind) {
      case 'auth':
        return { title: 'API key rejected', message: e.message, settings: true };
      case 'model':
        return { title: 'Model not available', message: `${e.message} Pick another model in Kova settings.`, settings: true };
      case 'rate':
        return { title: 'Rate limit or quota reached', message: e.message, settings: false };
      case 'network':
      case 'timeout':
        return { title: 'Can’t reach the AI provider', message: 'Check your connection and try again. You can still add tasks locally below.', settings: false };
      case 'blocked':
        return { title: 'The provider declined this request', message: e.message, settings: false };
      case 'cancelled':
        return { title: 'Stopped', message: 'Request cancelled.', settings: false };
      default:
        return { title: 'Something went wrong', message: e.message, settings: false };
    }
  }
  return { title: 'Something went wrong', message: e instanceof Error ? e.message : String(e), settings: false };
}

export default function KovaScreen() {
  const theme = useTheme();
  const c = theme.colors;
  const db = useSQLiteContext();
  const mutate = useMutation();
  const network = useNetworkState();
  const offline = network.isConnected === false || network.isInternetReachable === false;
  const { provider, models, context, setProvider, setContext } = useAiPrefsStore();
  const keysLoaded = useAiKeysStore((s) => s.loaded);
  const allKeys = useAiKeysStore((s) => s.hasKey);
  const hasKey = allKeys[provider];
  const model = models[provider];

  const [conversationId, setConversationId] = useState<string | null>(null);
  const [input, setInput] = useState('');
  const voice = useVoiceCapture((spoken) => setInput((t) => (t.trim() ? `${t.trim()} ${spoken}` : spoken)));
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<{ title: string; message: string; settings: boolean; retryText: string } | null>(null);
  const [fallback, setFallback] = useState<string | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [providerOpen, setProviderOpen] = useState(false);
  const [applied, setApplied] = useState<Record<string, string>>(loadApplied);
  const abortRef = useRef<AbortController | null>(null);
  const scrollRef = useRef<ScrollViewInstance>(null);

  const { data: messages } = useDbQuery((d) => (conversationId ? getMessages(d, conversationId) : Promise.resolve([])), [conversationId]);
  const { data: conversations } = useDbQuery((d) => (historyOpen ? getConversations(d) : Promise.resolve([])), [historyOpen]);

  const markApplied = (key: string, taskId: string) => {
    setApplied((prev) => {
      const next = { ...prev, [key]: taskId };
      const keys = Object.keys(next);
      for (const k of keys.slice(0, Math.max(0, keys.length - 500))) delete next[k];
      Storage.setItemSync(APPLIED_KEY, JSON.stringify(next));
      return next;
    });
  };

  const canChat = hasKey && !offline;

  const send = async (raw: string, isRetry = false) => {
    const text = raw.trim();
    if (!text || sending) return;
    setError(null);
    setFallback(null);
    if (!canChat) {
      // Graceful fallback: offer local quick-add instead of failing.
      setFallback(text);
      setInput('');
      return;
    }
    setSending(true);
    setInput('');
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      let convId = conversationId;
      if (!isRetry) {
        if (!convId) {
          convId = await createConversation(db, text, provider, model);
          setConversationId(convId);
        } else {
          await addMessage(db, convId, 'user', text);
        }
        invalidateData();
      }
      if (!convId) throw new Error('Conversation was not created.');
      const stored = await getMessages(db, convId);
      const history: ChatMessage[] = stored.slice(-HISTORY_TURNS).map((m) => ({ role: m.role, content: m.content }));
      const anyContext = context.tasks || context.lists || context.habits;
      const ctx = anyContext ? await buildContext(db, context, getPreference('workHours')) : null;
      const apiKey = await getApiKey(provider);
      const reply = await sendChat({ provider, model, apiKey: apiKey ?? '', system: kovaSystemPrompt(ctx), messages: history, signal: controller.signal });
      await addMessage(db, convId, 'assistant', reply);
      invalidateData();
    } catch (e) {
      if (!(e instanceof AiError && e.kind === 'cancelled')) setError({ ...errorHelp(e), retryText: text });
    } finally {
      abortRef.current = null;
      setSending(false);
    }
  };

  const newChat = () => {
    abortRef.current?.abort();
    setConversationId(null);
    setError(null);
    setFallback(null);
  };

  const list = messages ?? [];
  const lastUserText = [...list].reverse().find((m) => m.role === 'user')?.content ?? '';

  return (
    <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={Platform.OS === 'ios' ? 90 : 0}>
      <View style={[styles.toolbar, { borderBottomColor: c.border }]}>
        <Pressable onPress={() => setProviderOpen(true)} style={[styles.pill, { backgroundColor: c.fill }]} accessibilityRole="button" accessibilityLabel={`Provider ${PROVIDERS[provider].name}, model ${model}. Change`}>
          <View style={[styles.pillDot, { backgroundColor: hasKey ? PROVIDERS[provider].color : c.textFaint }]} />
          <Text style={[typography.caption, { color: c.text, fontWeight: '700' }]}>{PROVIDERS[provider].short}</Text>
          <Text style={[typography.caption, styles.pillModel, { color: c.textMuted }]} numberOfLines={1}>
            {model}
          </Text>
          <Ionicons name="chevron-down" size={14} color={c.textMuted} />
        </Pressable>
        <View style={styles.flex} />
        <ToolbarIcon icon="add-circle-outline" label="Quick add task" onPress={() => router.push('/add')} />
        <ToolbarIcon icon="time-outline" label="Chat history" onPress={() => setHistoryOpen(true)} />
        <ToolbarIcon icon="create-outline" label="New chat" onPress={newChat} />
      </View>

      <ScrollView ref={scrollRef} contentContainerStyle={styles.chat} keyboardShouldPersistTaps="handled" onContentSizeChange={() => scrollRef.current?.scrollToEnd({ animated: true })}>
        {list.length === 0 && !fallback ? (
          <Welcome
            ready={canChat}
            offline={offline}
            needsKey={keysLoaded && !hasKey}
            onPrompt={(p) => (p.endsWith(': ') ? setInput(p) : void send(p))}
          />
        ) : null}

        {list.map((m) =>
          m.role === 'user' ? (
            <View key={m.id} style={[styles.userBubble, { backgroundColor: c.primary }]}>
              <Text style={[typography.body, { color: c.primaryText }]} selectable>
                {m.content}
              </Text>
            </View>
          ) : (
            <AssistantMessage key={m.id} id={m.id} content={m.content} createdAt={m.createdAt} applied={applied} onApplied={markApplied} />
          ),
        )}

        {sending ? (
          <View style={styles.thinking}>
            <KovaAvatar size={28} />
            <ActivityIndicator color={c.primary} />
            <Text style={[typography.callout, styles.flex, { color: c.textMuted }]}>Kova is thinking…</Text>
            <Button label="Stop" variant="ghost" small onPress={() => abortRef.current?.abort()} />
          </View>
        ) : null}

        {error ? (
          <View style={[styles.notice, { backgroundColor: alpha(c.danger, 0.08), borderColor: alpha(c.danger, 0.3) }]}>
            <Text style={[typography.bodyStrong, { color: c.danger }]}>{error.title}</Text>
            <Text style={[typography.callout, { color: c.text }]}>{error.message}</Text>
            <View style={styles.noticeButtons}>
              <Button label="Retry" icon="refresh" small variant="soft" onPress={() => void send(error.retryText || lastUserText, true)} />
              {error.settings ? <Button label="Kova settings" icon="key-outline" small variant="outline" onPress={() => router.push('/settings/ai')} /> : null}
              <Button label="Add as task" icon="add" small variant="ghost" onPress={() => setFallback(error.retryText || lastUserText)} />
            </View>
          </View>
        ) : null}

        {fallback ? <LocalFallback text={fallback} offline={offline} needsKey={!hasKey} onDone={() => setFallback(null)} onAdd={(t) => mutate((d) => createTaskFromText(d, t, { listId: getPreference('defaultListId') }))} /> : null}
      </ScrollView>

      <View style={[styles.contextRow]}>
        <Text style={[typography.caption, { color: c.textFaint }]}>Share:</Text>
        {(['tasks', 'lists', 'habits'] as const).map((k) => (
          <Pressable
            key={k}
            onPress={() => setContext({ [k]: !context[k] })}
            style={[styles.ctxChip, { backgroundColor: context[k] ? c.primarySoft : 'transparent', borderColor: context[k] ? c.primarySoft : c.border }]}
            accessibilityRole="switch"
            accessibilityState={{ checked: context[k] }}
            accessibilityLabel={`Share ${k} with Kova`}
          >
            <Ionicons name={context[k] ? 'checkmark' : 'close'} size={12} color={context[k] ? c.primary : c.textFaint} />
            <Text style={[typography.caption, { color: context[k] ? c.primary : c.textMuted, fontWeight: '600' }]}>{k[0].toUpperCase() + k.slice(1)}</Text>
          </Pressable>
        ))}
      </View>

      <View style={[styles.composer, { borderTopColor: c.border, backgroundColor: c.background }]}>
        <MicButton voice={voice} />
        <TextInput
          value={voice.listening && voice.partial ? `${input}${input ? ' ' : ''}${voice.partial}` : input}
          editable={!voice.listening}
          onChangeText={setInput}
          placeholder={voice.listening ? 'Listening…' : canChat ? 'Ask Kova anything…' : 'Type a task — Kova will add it locally'}
          placeholderTextColor={c.textFaint}
          multiline
          style={[typography.body, styles.input, { color: c.text, backgroundColor: c.fill }]}
          accessibilityLabel="Message Kova"
          maxLength={4000}
        />
        <Pressable
          onPress={() => void send(input)}
          disabled={!input.trim() || sending}
          style={[styles.send, { backgroundColor: input.trim() && !sending ? c.primary : c.fill }]}
          accessibilityRole="button"
          accessibilityLabel="Send"
        >
          <Ionicons name="arrow-up" size={20} color={input.trim() && !sending ? c.primaryText : c.textFaint} />
        </Pressable>
      </View>

      <Sheet visible={providerOpen} title="AI provider" onClose={() => setProviderOpen(false)}>
        {PROVIDER_ORDER.map((p, i) => (
          <ListItem
            key={p}
            title={PROVIDERS[p].name}
            subtitle={`${models[p]}${allKeys[p] ? '' : ' · no key yet'}`}
            dot={PROVIDERS[p].color}
            right={p === provider ? <Ionicons name="checkmark" size={20} color={c.primary} /> : undefined}
            last={i === PROVIDER_ORDER.length - 1}
            onPress={() => {
              setProvider(p);
              setProviderOpen(false);
            }}
          />
        ))}
        <View style={styles.sheetFooter}>
          <Button
            label="Keys & models"
            icon="settings-outline"
            variant="soft"
            onPress={() => {
              setProviderOpen(false);
              router.push('/settings/ai');
            }}
          />
        </View>
      </Sheet>

      <Sheet visible={historyOpen} title="Conversations" onClose={() => setHistoryOpen(false)} scroll>
        {(conversations ?? []).length === 0 ? <Text style={[typography.callout, styles.pad, { color: c.textMuted }]}>No saved conversations yet.</Text> : null}
        {(conversations ?? []).map((conv, i, arr) => (
          <ListItem
            key={conv.id}
            title={conv.title}
            subtitle={`${format(conv.updatedAt, 'MMM d, HH:mm')} · ${conv.messageCount} messages`}
            icon="chatbubble-ellipses-outline"
            last={i === arr.length - 1}
            onPress={() => {
              setConversationId(conv.id);
              setError(null);
              setFallback(null);
              setHistoryOpen(false);
            }}
            onLongPress={() =>
              Alert.alert('Delete conversation?', conv.title, [
                { text: 'Cancel', style: 'cancel' },
                {
                  text: 'Delete',
                  style: 'destructive',
                  onPress: () => {
                    if (conv.id === conversationId) setConversationId(null);
                    void mutate((d) => deleteConversation(d, conv.id));
                  },
                },
              ])
            }
          />
        ))}
        {(conversations ?? []).length > 0 ? (
          <View style={styles.sheetFooter}>
            <Button
              label="Delete all conversations"
              variant="outline"
              small
              onPress={() =>
                Alert.alert('Delete all conversations?', 'This removes every Kova chat from this device. Tasks Kova created stay.', [
                  { text: 'Cancel', style: 'cancel' },
                  {
                    text: 'Delete all',
                    style: 'destructive',
                    onPress: () => {
                      setConversationId(null);
                      void mutate(deleteAllConversations);
                    },
                  },
                ])
              }
            />
            <Text style={[typography.caption, { color: c.textFaint }]}>Long-press a conversation to delete it.</Text>
          </View>
        ) : null}
      </Sheet>
    </KeyboardAvoidingView>
  );
}

function ToolbarIcon({ icon, label, onPress }: { icon: 'add-circle-outline' | 'time-outline' | 'create-outline'; label: string; onPress: () => void }) {
  const theme = useTheme();
  return (
    <Pressable onPress={onPress} hitSlop={6} style={({ pressed }) => [styles.toolIcon, pressed && { backgroundColor: theme.colors.fill }]} accessibilityRole="button" accessibilityLabel={label}>
      <Ionicons name={icon} size={22} color={theme.colors.text} />
    </Pressable>
  );
}

function AssistantMessage({ id, content, createdAt, applied, onApplied }: { id: string; content: string; createdAt: number; applied: Record<string, string>; onApplied: (key: string, taskId: string) => void }) {
  const theme = useTheme();
  const { text, actions } = extractActions(content);
  return (
    <View style={styles.assistant}>
      <KovaAvatar size={28} />
      <View style={styles.flex}>
        {text ? (
          <View style={[styles.assistantBubble, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border }]}>
            <Markdown source={text} />
          </View>
        ) : null}
        {actions.length > 0 ? <ActionCards messageId={id} actions={actions} applied={applied} onApplied={onApplied} /> : null}
        <Text style={[typography.caption, styles.time, { color: theme.colors.textFaint }]}>{format(createdAt, 'HH:mm')}</Text>
      </View>
    </View>
  );
}

function Welcome({ ready, offline, needsKey, onPrompt }: { ready: boolean; offline: boolean; needsKey: boolean; onPrompt: (prompt: string) => void }) {
  const theme = useTheme();
  const c = theme.colors;
  return (
    <View style={styles.welcome}>
      <KovaAvatar size={72} />
      <Text style={[typography.title, { color: c.text }]}>Hi, I’m Kova</Text>
      <Text style={[typography.callout, styles.center, { color: c.textMuted }]}>
        Your planning partner. I can see your tasks (only what you share below), break big goals into steps, and fit work into your free time.
      </Text>
      {needsKey ? (
        <View style={[styles.notice, styles.full, { backgroundColor: c.primarySoft, borderColor: alpha(c.primary, 0.25) }]}>
          <Text style={[typography.bodyStrong, { color: c.text }]}>Connect an AI provider</Text>
          <Text style={[typography.callout, { color: c.textMuted }]}>
            Kova uses your own API key (Gemini, OpenAI or Anthropic). It’s stored only in this device’s secure keystore. Until then, anything you type is added as a task with local smart parsing.
          </Text>
          <Button label="Add API key" icon="key-outline" onPress={() => router.push('/settings/ai')} />
        </View>
      ) : offline ? (
        <View style={[styles.notice, styles.full, { backgroundColor: alpha(c.warning, 0.1), borderColor: alpha(c.warning, 0.3) }]}>
          <Text style={[typography.bodyStrong, { color: c.text }]}>You’re offline</Text>
          <Text style={[typography.callout, { color: c.textMuted }]}>Kova needs a connection to think. Messages you send now are added as tasks locally.</Text>
        </View>
      ) : null}
      {ready ? (
        <View style={styles.prompts}>
          {QUICK_PROMPTS.map((p) => (
            <Pressable key={p.label} onPress={() => onPrompt(p.prompt)} style={({ pressed }) => [styles.prompt, { backgroundColor: pressed ? c.fill : c.surface, borderColor: c.border }]} accessibilityRole="button">
              <Ionicons name={p.icon as 'flash-outline'} size={18} color={c.primary} />
              <Text style={[typography.callout, { color: c.text, fontWeight: '600' }]}>{p.label}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}
    </View>
  );
}

function LocalFallback({ text, offline, needsKey, onDone, onAdd }: { text: string; offline: boolean; needsKey: boolean; onDone: () => void; onAdd: (text: string) => Promise<unknown> }) {
  const theme = useTheme();
  const c = theme.colors;
  const parsed = parseTaskInput(text);
  const [added, setAdded] = useState(false);
  const meta = [
    parsed.dueAt !== null ? format(parsed.dueAt, parsed.isAllDay ? 'EEE, MMM d' : 'EEE, MMM d · HH:mm') : null,
    parsed.rrule ? 'repeats' : null,
    parsed.listName ? `~${parsed.listName}` : null,
    ...parsed.tags.map((t) => `#${t}`),
  ].filter(Boolean);
  return (
    <View style={styles.assistant}>
      <KovaAvatar size={28} />
      <View style={[styles.flex, styles.assistantBubble, { backgroundColor: c.surface, borderColor: c.border, gap: spacing.sm }]}>
        <Text style={[typography.callout, { color: c.textMuted }]}>
          {needsKey ? 'No AI key yet, so I parsed this locally:' : offline ? 'You’re offline, so I parsed this locally:' : 'Here’s what I understood:'}
        </Text>
        <Text style={[typography.bodyStrong, { color: c.text }]}>{parsed.title || text}</Text>
        {meta.length > 0 ? <Text style={[typography.caption, { color: c.textMuted }]}>{meta.join(' · ')}</Text> : null}
        {added ? (
          <Text style={[typography.callout, { color: c.success, fontWeight: '700' }]}>✓ Added to CanDo</Text>
        ) : (
          <View style={styles.noticeButtons}>
            <Button
              label="Add to CanDo"
              icon="add"
              small
              onPress={() =>
                void onAdd(text).then((id) => {
                  if (id) setAdded(true);
                })
              }
            />
            <Button label="Dismiss" variant="ghost" small onPress={onDone} />
          </View>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  center: { textAlign: 'center' },
  full: { alignSelf: 'stretch' },
  pad: { padding: spacing.xl },
  toolbar: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: spacing.lg, paddingVertical: spacing.xs, borderBottomWidth: StyleSheet.hairlineWidth, gap: spacing.xs },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: spacing.md, minHeight: 34, borderRadius: radius.pill, maxWidth: 230 },
  pillDot: { width: 8, height: 8, borderRadius: 4 },
  pillModel: { flexShrink: 1 },
  toolIcon: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  chat: { padding: spacing.lg, gap: spacing.lg, flexGrow: 1 },
  userBubble: { alignSelf: 'flex-end', maxWidth: '85%', borderRadius: radius.lg, borderBottomRightRadius: 6, paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
  assistant: { flexDirection: 'row', gap: spacing.sm, alignItems: 'flex-start' },
  assistantBubble: { borderRadius: radius.lg, borderTopLeftRadius: 6, borderWidth: StyleSheet.hairlineWidth * 2, padding: spacing.md },
  time: { marginTop: 4 },
  thinking: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  notice: { borderRadius: radius.lg, borderWidth: 1, padding: spacing.lg, gap: spacing.sm },
  noticeButtons: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginTop: spacing.xs },
  welcome: { alignItems: 'center', gap: spacing.md, paddingTop: spacing.xl },
  prompts: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, justifyContent: 'center', marginTop: spacing.sm },
  prompt: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, borderWidth: StyleSheet.hairlineWidth * 2, borderRadius: radius.pill, paddingHorizontal: spacing.lg, minHeight: 44 },
  contextRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, paddingHorizontal: spacing.lg, paddingBottom: spacing.xs },
  ctxChip: { flexDirection: 'row', alignItems: 'center', gap: 3, borderWidth: 1, borderRadius: radius.pill, paddingHorizontal: spacing.sm, paddingVertical: 4 },
  composer: { flexDirection: 'row', alignItems: 'flex-end', gap: spacing.sm, padding: spacing.md, borderTopWidth: StyleSheet.hairlineWidth },
  input: { flex: 1, borderRadius: 22, paddingHorizontal: spacing.lg, paddingTop: 11, paddingBottom: 11, minHeight: 44, maxHeight: 140 },
  send: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  sheetFooter: { padding: spacing.lg, gap: spacing.sm, alignItems: 'center' },
});
