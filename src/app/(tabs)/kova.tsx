import { Ionicons } from '@expo/vector-icons';
import { useNetworkState } from 'expo-network';
import { router } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import Storage from 'expo-sqlite/kv-store';
import { useEffect, useRef, useState } from 'react';
import {
  Alert,
  Animated,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type ScrollViewInstance,
} from 'react-native';

import { Markdown } from '@/components/Markdown';
import { MicButton } from '@/components/MicButton';
import { ActionCards } from '@/components/kova/ActionCards';
import { Button } from '@/components/ui/Button';
import { ListItem } from '@/components/ui/ListItem';
import { Sheet } from '@/components/ui/Sheet';
import { ThemedSwitch } from '@/components/ui/ThemedSwitch';
import { getPreference } from '@/db/preferences';
import { useDbQuery } from '@/hooks/useDbQuery';
import { useMutation } from '@/hooks/useMutation';
import { KovaAvatar } from '@/features/ai/KovaAvatar';
import { extractActions } from '@/features/ai/actions';
import { useAiPrefsStore } from '@/features/ai/aiPrefsStore';
import { AiError, sendChat, type ChatMessage } from '@/features/ai/client';
import { buildContext } from '@/features/ai/context';
import {
  addMessage,
  createConversation,
  deleteAllConversations,
  deleteConversation,
  getConversations,
  getMessages,
} from '@/features/ai/conversationRepository';
import { getApiKey, useAiKeysStore } from '@/features/ai/keyStore';
import { FOLLOW_UPS, kovaSystemPrompt, QUICK_PROMPTS } from '@/features/ai/prompts';
import { getFocusSummary } from '@/features/focus/focusRepository';
import { PROVIDER_ORDER, PROVIDERS } from '@/features/ai/providers';
import { parseTaskInput } from '@/features/tasks/nlp/parseTaskInput';
import { createTaskFromText, getSmartListCounts } from '@/features/tasks/taskRepository';
import { useVoiceCapture } from '@/features/voice/useVoiceCapture';
import { addDays, format, startOfDay } from 'date-fns';
import { invalidateData } from '@/stores/dataStore';
import { alpha } from '@/theme/color';
import { borderWidth, radius, size, spacing, typography } from '@/theme/tokens';
import { haptic } from '@/components/ui/haptics';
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
        return {
          title: 'Can’t reach the AI provider',
          message: 'Check your connection and try again. You can still add tasks locally below.',
          settings: false,
        };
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
  // Web (desktop): a textarea doesn't grow by itself, so track its content height.
  const [webInputHeight, setWebInputHeight] = useState<number>(size.tap);
  const voice = useVoiceCapture((spoken) => setInput((t) => (t.trim() ? `${t.trim()} ${spoken}` : spoken)));
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<{ title: string; message: string; settings: boolean; retryText: string } | null>(null);
  const [fallback, setFallback] = useState<string | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [providerOpen, setProviderOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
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
        <Pressable
          onPress={() => setProviderOpen(true)}
          style={[styles.pill, { backgroundColor: c.fill }]}
          accessibilityRole="button"
          accessibilityLabel={`Provider ${PROVIDERS[provider].name}, model ${model}. Change`}
        >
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

      <ScrollView
        ref={scrollRef}
        contentContainerStyle={styles.chat}
        keyboardShouldPersistTaps="handled"
        onContentSizeChange={() => scrollRef.current?.scrollToEnd({ animated: true })}
      >
        {list.length === 0 && !fallback ? (
          <Welcome
            ready={canChat}
            offline={offline}
            needsKey={keysLoaded && !hasKey}
            onPrompt={(p) => (p.endsWith(': ') || p.endsWith('\n') ? setInput(p) : void send(p))}
          />
        ) : null}

        {list.map((m, i) =>
          m.role === 'user' ? (
            <View key={m.id} style={[styles.userBubble, { backgroundColor: c.fill }]}>
              <Text style={[typography.body, { color: c.text }]} selectable>
                {m.content}
              </Text>
            </View>
          ) : (
            <AssistantMessage
              key={m.id}
              id={m.id}
              content={m.content}
              createdAt={m.createdAt}
              applied={applied}
              onApplied={markApplied}
              followUps={i === list.length - 1 && !sending && canChat ? FOLLOW_UPS : null}
              onFollowUp={(t) => void send(t)}
            />
          ),
        )}

        {sending ? (
          <View style={styles.thinking}>
            <KovaAvatar size={28} />
            <View style={[styles.thinkingBubble, { backgroundColor: c.surface }]}>
              <TypingDots />
            </View>
            <View style={styles.flex} />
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

        {fallback ? (
          <LocalFallback
            text={fallback}
            offline={offline}
            needsKey={!hasKey}
            onDone={() => setFallback(null)}
            onAdd={(t) => mutate((d) => createTaskFromText(d, t, { listId: getPreference('defaultListId') }))}
          />
        ) : null}
      </ScrollView>

      <View style={styles.contextRow}>
        <Pressable
          onPress={() => setShareOpen(true)}
          style={[styles.ctxChip, { borderColor: c.border }]}
          accessibilityRole="button"
          accessibilityHint="Choose what Kova can see"
        >
          <Ionicons name={context.tasks || context.lists || context.habits ? 'eye-outline' : 'eye-off-outline'} size={13} color={c.textMuted} />
          <Text style={[typography.caption, { color: c.textMuted, fontWeight: '600' }]}>
            {(['tasks', 'lists', 'habits'] as const).filter((k) => context[k]).length === 0
              ? 'Kova can’t see your data'
              : `Kova sees: ${(['tasks', 'lists', 'habits'] as const)
                  .filter((k) => context[k])
                  .map((k) => (k === 'lists' ? 'lists & tags' : k))
                  .join(', ')}`}
          </Text>
          <Ionicons name="chevron-down" size={12} color={c.textFaint} />
        </Pressable>
      </View>

      <View style={[styles.composer, { backgroundColor: c.background }]}>
        <View style={[styles.composerPill, { backgroundColor: c.surface, borderColor: c.border }]}>
          <MicButton voice={voice} style={styles.mic} />
          <TextInput
            value={voice.listening && voice.partial ? `${input}${input ? ' ' : ''}${voice.partial}` : input}
            editable={!voice.listening}
            onChangeText={setInput}
            placeholder={voice.listening ? 'Listening…' : canChat ? 'Ask Kova anything…' : 'Type a task to add…'}
            placeholderTextColor={c.textFaint}
            multiline
            style={[typography.body, styles.input, { color: c.text }, Platform.OS === 'web' && { height: Math.min(styles.input.maxHeight, webInputHeight) }]}
            accessibilityLabel="Message Kova"
            maxLength={4000}
            {...(Platform.OS === 'web'
              ? {
                  rows: 1,
                  onContentSizeChange: (e: { nativeEvent: { contentSize: { height: number } } }) =>
                    setWebInputHeight(Math.max(size.tap, e.nativeEvent.contentSize.height)),
                  // Desktop chat convention: Enter sends, Shift+Enter adds a line.
                  onKeyPress: (e: { nativeEvent: { key: string; shiftKey?: boolean }; preventDefault: () => void }) => {
                    if (e.nativeEvent.key !== 'Enter' || e.nativeEvent.shiftKey) return;
                    e.preventDefault();
                    if (input.trim() && !sending) void send(input);
                  },
                }
              : {})}
          />
          <Pressable
            onPress={() => {
              haptic.tap();
              void send(input);
            }}
            disabled={!input.trim() || sending}
            style={[styles.send, { backgroundColor: input.trim() && !sending ? c.primary : c.fill }]}
            accessibilityRole="button"
            accessibilityLabel="Send"
          >
            <Ionicons name="arrow-up" size={20} color={input.trim() && !sending ? c.primaryText : c.textFaint} />
          </Pressable>
        </View>
      </View>

      <Sheet visible={shareOpen} title="What Kova can see" onClose={() => setShareOpen(false)}>
        <Text style={[typography.callout, styles.sheetIntro, { color: c.textMuted }]}>
          Only what you switch on is sent to your AI provider with each message. Nothing else leaves your phone.
        </Text>
        {(
          [
            ['tasks', 'Tasks', 'Overdue, today, next 7 days, unscheduled, done today, calendar events'],
            ['lists', 'Lists & tags', 'List names, tags and your notes on each tag'],
            ['habits', 'Habits', 'Today’s habits and streaks'],
          ] as const
        ).map(([k, title, subtitle], i) => (
          <ListItem
            key={k}
            title={title}
            subtitle={subtitle}
            last={i === 2}
            right={<ThemedSwitch value={context[k]} onValueChange={(v) => setContext({ [k]: v })} accessibilityLabel={`Share ${title} with Kova`} />}
          />
        ))}
      </Sheet>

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
    <Pressable
      onPress={onPress}
      hitSlop={6}
      style={({ pressed }) => [styles.toolIcon, pressed && { backgroundColor: theme.colors.fill }]}
      accessibilityRole="button"
      accessibilityLabel={label}
    >
      <Ionicons name={icon} size={22} color={theme.colors.text} />
    </Pressable>
  );
}

function AssistantMessage({
  id,
  content,
  createdAt,
  applied,
  onApplied,
  followUps,
  onFollowUp,
}: {
  id: string;
  content: string;
  createdAt: number;
  applied: Record<string, string>;
  onApplied: (key: string, taskId: string) => void;
  followUps: readonly string[] | null;
  onFollowUp: (text: string) => void;
}) {
  const theme = useTheme();
  const c = theme.colors;
  const { text, actions } = extractActions(content);
  return (
    <View style={styles.assistant}>
      <KovaAvatar size={28} />
      <View style={styles.flex}>
        {text ? (
          <View style={styles.assistantText}>
            <Markdown source={text} />
          </View>
        ) : null}
        {actions.length > 0 ? <ActionCards messageId={id} actions={actions} applied={applied} onApplied={onApplied} /> : null}
        <Text style={[typography.caption, styles.time, { color: c.textFaint }]}>{format(createdAt, 'HH:mm')}</Text>
        {followUps ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.followUps}>
            {followUps.map((f) => (
              <Pressable
                key={f}
                onPress={() => onFollowUp(f)}
                style={({ pressed }) => [styles.followUp, { borderColor: alpha(c.primary, 0.35), backgroundColor: pressed ? c.primarySoft : 'transparent' }]}
                accessibilityRole="button"
              >
                <Text style={[typography.caption, { color: c.primary, fontWeight: '700' }]}>{f}</Text>
              </Pressable>
            ))}
          </ScrollView>
        ) : null}
      </View>
    </View>
  );
}

/** Three pulsing dots while Kova replies. */
function TypingDots() {
  const c = useTheme().colors;
  const [dots] = useState(() => [0, 1, 2].map(() => new Animated.Value(0.3)));
  useEffect(() => {
    const loops = dots.map((v, i) =>
      Animated.loop(
        Animated.sequence([
          Animated.delay(i * 160),
          Animated.timing(v, { toValue: 1, duration: 320, useNativeDriver: true }),
          Animated.timing(v, { toValue: 0.3, duration: 320, useNativeDriver: true }),
          Animated.delay((2 - i) * 160),
        ]),
      ),
    );
    loops.forEach((l) => l.start());
    return () => loops.forEach((l) => l.stop());
  }, [dots]);
  return (
    <View style={styles.dots} accessibilityLabel="Kova is thinking">
      {dots.map((v, i) => (
        <Animated.View key={i} style={[styles.dot, { backgroundColor: c.primary, opacity: v }]} />
      ))}
    </View>
  );
}

function greetingFor(hour: number): string {
  if (hour < 5) return 'Up late?';
  if (hour < 12) return 'Good morning';
  if (hour < 18) return 'Good afternoon';
  return 'Good evening';
}

function Welcome({ ready, offline, needsKey, onPrompt }: { ready: boolean; offline: boolean; needsKey: boolean; onPrompt: (prompt: string) => void }) {
  const theme = useTheme();
  const c = theme.colors;
  // Today at a glance, computed on the phone (no AI call).
  const { data: glance } = useDbQuery(async (db) => {
    const start = startOfDay(new Date()).getTime();
    const counts = await getSmartListCounts(db, ['today']);
    const overdue = await db.getFirstAsync<{ n: number }>('SELECT COUNT(*) AS n FROM tasks WHERE status = 0 AND deleted_at IS NULL AND due_at < ?', start);
    const done = await db.getFirstAsync<{ n: number }>('SELECT COUNT(*) AS n FROM tasks WHERE status = 1 AND deleted_at IS NULL AND completed_at >= ?', start);
    const focus = await getFocusSummary(db, start, addDays(new Date(start), 1).getTime());
    return { today: counts.today ?? 0, overdue: overdue?.n ?? 0, done: done?.n ?? 0, focusMin: Math.round(focus.focusSec / 60) };
  }, []);
  const stats = [
    { label: 'Today', value: glance?.today ?? 0, color: c.primary },
    { label: 'Overdue', value: glance?.overdue ?? 0, color: (glance?.overdue ?? 0) > 0 ? c.danger : c.textMuted },
    { label: 'Done', value: glance?.done ?? 0, color: c.success },
    { label: 'Focus min', value: glance?.focusMin ?? 0, color: c.accent },
  ];
  return (
    <View style={styles.welcome}>
      <View style={styles.hello}>
        <KovaAvatar size={52} />
        <View style={styles.flex}>
          <Text style={[typography.title, { color: c.text }]}>{greetingFor(new Date().getHours())}</Text>
          <Text style={[typography.callout, { color: c.textMuted }]}>I’m Kova. I plan, prioritise and schedule with you.</Text>
        </View>
      </View>

      <View style={[styles.glance, { backgroundColor: c.surface, borderColor: c.border }]}>
        {stats.map((st) => (
          <View key={st.label} style={styles.glanceItem}>
            <Text style={[typography.title, { color: st.color }]}>{st.value}</Text>
            <Text style={[typography.caption, { color: c.textMuted }]}>{st.label}</Text>
          </View>
        ))}
      </View>

      {needsKey ? (
        <View style={[styles.notice, styles.full, { backgroundColor: c.surface, borderColor: c.border }]}>
          <Text style={[typography.bodyStrong, { color: c.text }]}>Connect an AI provider</Text>
          <Text style={[typography.callout, { color: c.textMuted }]}>
            Kova uses your own API key (Gemini, OpenAI or Anthropic). It’s stored only in this device’s secure keystore. Until then, anything you type is added
            as a task with local smart parsing.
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
            <Pressable
              key={p.label}
              onPress={() => onPrompt(p.prompt)}
              style={({ pressed }) => [styles.prompt, { backgroundColor: pressed ? c.fill : c.surface, borderColor: c.border }]}
              accessibilityRole="button"
              accessibilityHint={p.hint}
            >
              <View style={[styles.promptIcon, { backgroundColor: c.primarySoft }]}>
                <Ionicons name={p.icon as 'flash-outline'} size={17} color={c.primary} />
              </View>
              <Text style={[typography.callout, { color: c.text, fontWeight: '700' }]} numberOfLines={1}>
                {p.label}
              </Text>
              <Text style={[typography.caption, { color: c.textMuted }]} numberOfLines={2}>
                {p.hint}
              </Text>
            </Pressable>
          ))}
        </View>
      ) : null}
    </View>
  );
}

function LocalFallback({
  text,
  offline,
  needsKey,
  onDone,
  onAdd,
}: {
  text: string;
  offline: boolean;
  needsKey: boolean;
  onDone: () => void;
  onAdd: (text: string) => Promise<unknown>;
}) {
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
  toolbar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.xs,
    borderBottomWidth: borderWidth.hairline,
    gap: spacing.xs,
  },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs + spacing.xxs,
    paddingHorizontal: spacing.md,
    minHeight: size.controlSmall,
    borderRadius: radius.pill,
    maxWidth: 230,
  },
  pillDot: { width: spacing.sm, height: spacing.sm, borderRadius: radius.pill },
  pillModel: { flexShrink: 1 },
  toolIcon: { width: size.tap - 4, height: size.tap - 4, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  chat: { padding: spacing.lg, gap: spacing.xl, flexGrow: 1 },
  userBubble: {
    alignSelf: 'flex-end',
    maxWidth: '85%',
    borderRadius: radius.lg,
    borderBottomRightRadius: radius.xs,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  assistant: { flexDirection: 'row', gap: spacing.sm, alignItems: 'flex-start' },
  assistantBubble: { borderRadius: radius.lg, borderTopLeftRadius: radius.xs, borderWidth: borderWidth.card, padding: spacing.md },
  /** Kova's replies read as plain text beside the avatar, without a bubble. */
  assistantText: { paddingTop: spacing.xxs },
  followUps: { gap: spacing.xs, paddingTop: spacing.sm },
  followUp: { borderWidth: borderWidth.card, borderRadius: radius.pill, paddingHorizontal: spacing.md, paddingVertical: spacing.xs + spacing.xxs },
  thinkingBubble: { borderRadius: radius.lg, borderTopLeftRadius: radius.xs, paddingHorizontal: spacing.md, paddingVertical: spacing.md },
  dots: { flexDirection: 'row', gap: spacing.xs },
  dot: { width: 7, height: 7, borderRadius: radius.pill },
  hello: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, alignSelf: 'stretch' },
  glance: { flexDirection: 'row', alignSelf: 'stretch', borderWidth: borderWidth.card, borderRadius: radius.lg, paddingVertical: spacing.md },
  glanceItem: { flex: 1, alignItems: 'center', gap: spacing.xxs },
  promptIcon: { width: size.pill, height: size.pill, borderRadius: radius.sm, alignItems: 'center', justifyContent: 'center', marginBottom: spacing.xxs },
  sheetIntro: { paddingHorizontal: spacing.lg, paddingBottom: spacing.sm },
  composerPill: {
    flex: 1,
    flexDirection: 'row',
    // Every child is the same height, so one line sits centred and longer text grows upward with the buttons at the bottom.
    alignItems: 'flex-end',
    gap: spacing.xs,
    borderWidth: borderWidth.card,
    borderRadius: radius.xl + spacing.xs,
    padding: spacing.xs,
  },
  time: { marginTop: spacing.xs },
  thinking: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  notice: { borderRadius: radius.lg, borderWidth: borderWidth.card, padding: spacing.lg, gap: spacing.sm },
  noticeButtons: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginTop: spacing.xs },
  welcome: { alignItems: 'center', gap: spacing.lg, paddingTop: spacing.md },
  prompts: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, alignSelf: 'stretch' },
  prompt: { flexBasis: '47%', flexGrow: 1, gap: spacing.xxs, borderWidth: borderWidth.card, borderRadius: radius.lg, padding: spacing.md },
  contextRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', paddingHorizontal: spacing.lg, paddingTop: spacing.xs },
  ctxChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    borderWidth: borderWidth.card,
    borderRadius: radius.pill,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
  },
  composer: { flexDirection: 'row', alignItems: 'flex-end', paddingHorizontal: spacing.md, paddingTop: spacing.sm, paddingBottom: spacing.md },
  input: {
    flex: 1,
    paddingHorizontal: spacing.xs,
    // One line of body text sits exactly in the middle of a tap-height row on both platforms.
    paddingVertical: (size.tap - typography.body.lineHeight) / 2,
    minHeight: size.tap,
    maxHeight: 140,
    textAlignVertical: 'center',
    includeFontPadding: false,
  },
  mic: { width: size.tap, height: size.tap, borderRadius: radius.pill },
  send: { width: size.tap, height: size.tap, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  sheetFooter: { padding: spacing.lg, gap: spacing.sm, alignItems: 'center' },
});
