import { Ionicons } from '@expo/vector-icons';
import { format } from 'date-fns';
import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Button } from '@/components/ui/Button';
import { useDbQuery } from '@/hooks/useDbQuery';
import { useMutation } from '@/hooks/useMutation';
import {
  applyAction,
  countTasks,
  parseWhen,
  resolveRef,
  type AddTaskAction,
  type CompleteAction,
  type KovaAction,
  type KovaSubtask,
  type RescheduleAction,
  type UpdateAction,
} from '@/features/ai/actions';
import { PRIORITY_LABELS } from '@/features/tasks/types';
import { alpha } from '@/theme/color';
import { radius, spacing, typography } from '@/theme/tokens';
import { useTheme } from '@/theme/useTheme';

const BUTTON_ICON = { 'add-circle': 'add', time: 'calendar', 'checkmark-circle': 'checkmark', create: 'create-outline' } as const;

function whenLabel(value: string | null): string | null {
  const when = parseWhen(value);
  if (!when) return null;
  return format(when.at, when.allDay ? 'EEE, MMM d' : 'EEE, MMM d · HH:mm');
}

interface ActionCardsProps {
  /** Unique per message, used to remember which actions were applied. */
  messageId: string;
  actions: KovaAction[];
  applied: Record<string, string>;
  onApplied: (key: string, taskId: string) => void;
}

/** One-tap cards for the actions Kova proposed in a reply. */
export function ActionCards({ messageId, actions, applied, onApplied }: ActionCardsProps) {
  const mutate = useMutation();
  const [busy, setBusy] = useState(false);
  const keyFor = (i: number) => `${messageId}:${i}`;
  const pending = actions.map((a, i) => ({ a, i })).filter(({ i }) => !applied[keyFor(i)]);

  const apply = async (action: KovaAction, i: number) => {
    const id = await mutate((db) => applyAction(db, action));
    if (id) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      onApplied(keyFor(i), id);
    }
    return id;
  };

  const applyAll = async () => {
    setBusy(true);
    for (const { a, i } of pending) {
      const id = await apply(a, i);
      if (!id) break;
    }
    setBusy(false);
  };

  return (
    <View style={styles.wrap}>
      {actions.map((a, i) => {
        const props = { appliedId: applied[keyFor(i)], onApply: () => void apply(a, i) };
        switch (a.type) {
          case 'add_task':
            return <AddTaskCard key={i} action={a} {...props} />;
          case 'reschedule':
            return <RescheduleCard key={i} action={a} {...props} />;
          case 'complete':
            return <CompleteCard key={i} action={a} {...props} />;
          case 'update':
            return <UpdateCard key={i} action={a} {...props} />;
        }
      })}
      {pending.length > 1 ? (
        <Button label={`Apply all ${pending.length}`} icon="checkmark-done" variant="soft" loading={busy} onPress={() => void applyAll()} />
      ) : null}
    </View>
  );
}

function SubtaskTree({ items, depth }: { items: KovaSubtask[]; depth: number }) {
  const theme = useTheme();
  const c = theme.colors;
  return (
    <>
      {items.slice(0, 8).map((s, i) => (
        <View key={i} style={{ paddingLeft: depth * 14 }}>
          <View style={styles.subRow}>
            <Ionicons name="return-down-forward" size={13} color={c.textFaint} />
            <Text style={[typography.callout, styles.flex, { color: c.text }]} numberOfLines={2}>
              {s.title}
              {s.due ? <Text style={{ color: c.textMuted }}>{`  · ${whenLabel(s.due) ?? s.due}`}</Text> : null}
            </Text>
          </View>
          {s.checklist.length > 0 ? (
            <Text style={[typography.caption, styles.checklist, { color: c.textMuted }]} numberOfLines={2}>
              ☐ {s.checklist.join('  ☐ ')}
            </Text>
          ) : null}
          {s.subtasks.length > 0 ? <SubtaskTree items={s.subtasks} depth={depth + 1} /> : null}
        </View>
      ))}
      {items.length > 8 ? <Text style={[typography.caption, { color: c.textFaint, paddingLeft: depth * 14 }]}>+{items.length - 8} more</Text> : null}
    </>
  );
}

type CardIcon = 'add-circle' | 'time' | 'checkmark-circle' | 'create';

function CardShell({
  icon,
  tint,
  children,
  appliedId,
  applyLabel,
  appliedLabel,
  onApply,
}: {
  icon: CardIcon;
  tint: string;
  children: ReactNode;
  appliedId?: string;
  applyLabel: string;
  appliedLabel: string;
  onApply: () => void;
}) {
  const theme = useTheme();
  const c = theme.colors;
  return (
    <View style={[styles.card, { backgroundColor: c.surface, borderColor: alpha(tint, 0.35) }]}>
      <View style={styles.cardBody}>
        <View style={[styles.cardIcon, { backgroundColor: alpha(tint, 0.14) }]}>
          <Ionicons name={icon} size={18} color={tint} />
        </View>
        <View style={styles.flex}>{children}</View>
      </View>
      {appliedId ? (
        <Pressable
          onPress={() => router.push({ pathname: '/task/[id]', params: { id: appliedId } })}
          style={[styles.applied, { backgroundColor: alpha(c.success, 0.12) }]}
          accessibilityRole="button"
        >
          <Ionicons name="checkmark-circle" size={18} color={c.success} />
          <Text style={[typography.callout, styles.flex, { color: c.success, fontWeight: '700' }]}>{appliedLabel}</Text>
          <Text style={[typography.callout, { color: c.success }]}>Open</Text>
        </Pressable>
      ) : (
        <Button label={applyLabel} icon={BUTTON_ICON[icon]} small onPress={onApply} />
      )}
    </View>
  );
}

function AddTaskCard({ action, appliedId, onApply }: { action: AddTaskAction; appliedId?: string; onApply: () => void }) {
  const theme = useTheme();
  const c = theme.colors;
  const count = countTasks(action);
  const meta = [
    whenLabel(action.due),
    action.durationMin ? `${action.durationMin} min` : null,
    action.priority > 0 ? `${PRIORITY_LABELS[action.priority]} priority` : null,
    action.list ? `In ${action.list}` : null,
    action.tags.length > 0 ? `Tags: ${action.tags.join(', ')}` : null,
  ].filter(Boolean);
  return (
    <CardShell
      icon="add-circle"
      tint={c.primary}
      appliedId={appliedId}
      applyLabel={count > 1 ? `Add to CanDo (${count} tasks)` : 'Add to CanDo'}
      appliedLabel={count > 1 ? `Added ${count} tasks` : 'Added to CanDo'}
      onApply={onApply}
    >
      <Text style={[typography.bodyStrong, { color: c.text }]}>{action.title}</Text>
      {meta.length > 0 ? <Text style={[typography.caption, { color: c.textMuted }]}>{meta.join(' · ')}</Text> : null}
      {action.notes ? (
        <Text style={[typography.caption, { color: c.textMuted }]} numberOfLines={3}>
          {action.notes}
        </Text>
      ) : null}
      {action.checklist.length > 0 ? (
        <Text style={[typography.caption, styles.checklist, { color: c.textMuted }]} numberOfLines={3}>
          ☐ {action.checklist.join('  ☐ ')}
        </Text>
      ) : null}
      {action.subtasks.length > 0 ? (
        <View style={styles.tree}>
          <SubtaskTree items={action.subtasks} depth={0} />
        </View>
      ) : null}
    </CardShell>
  );
}

function RescheduleCard({ action, appliedId, onApply }: { action: RescheduleAction; appliedId?: string; onApply: () => void }) {
  const theme = useTheme();
  const c = theme.colors;
  const { data: target } = useDbQuery((db) => resolveRef(db, action.ref), [action.ref]);
  const to = whenLabel(action.due);
  return (
    <CardShell
      icon="time"
      tint={c.accent}
      appliedId={appliedId}
      applyLabel={action.due ? 'Reschedule' : 'Clear date'}
      appliedLabel="Rescheduled"
      onApply={onApply}
    >
      <Text style={[typography.bodyStrong, { color: target === null ? c.danger : c.text }]}>
        {target === undefined ? '…' : target === null ? 'Task not found' : target.title}
      </Text>
      <Text style={[typography.caption, { color: c.textMuted }]}>
        {target?.dueAt ? `${format(target.dueAt, 'EEE, MMM d HH:mm')} → ` : '→ '}
        <Text style={{ color: c.text, fontWeight: '700' }}>{to ?? 'No date'}</Text>
        {action.durationMin ? ` · ${action.durationMin} min` : ''}
      </Text>
      {action.reason ? <Text style={[typography.caption, { color: c.textMuted }]}>{action.reason}</Text> : null}
    </CardShell>
  );
}

function TargetTitle({ refId }: { refId: string }) {
  const c = useTheme().colors;
  const { data: target } = useDbQuery((db) => resolveRef(db, refId), [refId]);
  return (
    <Text style={[typography.bodyStrong, { color: target === null ? c.danger : c.text }]}>
      {target === undefined ? '…' : target === null ? 'Task not found' : target.title}
    </Text>
  );
}

function CompleteCard({ action, appliedId, onApply }: { action: CompleteAction; appliedId?: string; onApply: () => void }) {
  const c = useTheme().colors;
  return (
    <CardShell icon="checkmark-circle" tint={c.success} appliedId={appliedId} applyLabel="Mark done" appliedLabel="Marked done" onApply={onApply}>
      <TargetTitle refId={action.ref} />
      {action.reason ? <Text style={[typography.caption, { color: c.textMuted }]}>{action.reason}</Text> : null}
    </CardShell>
  );
}

function UpdateCard({ action, appliedId, onApply }: { action: UpdateAction; appliedId?: string; onApply: () => void }) {
  const c = useTheme().colors;
  const changes = [
    action.title ? `Rename to “${action.title}”` : null,
    action.priority !== null ? `${PRIORITY_LABELS[action.priority]} priority` : null,
    action.list ? `Move to ${action.list}` : null,
    action.tags.length > 0 ? `Tag ${action.tags.join(', ')}` : null,
    action.notes ? 'Add notes' : null,
  ].filter(Boolean);
  return (
    <CardShell icon="create" tint={c.warning} appliedId={appliedId} applyLabel="Apply change" appliedLabel="Updated" onApply={onApply}>
      <TargetTitle refId={action.ref} />
      <Text style={[typography.caption, { color: c.text, fontWeight: '600' }]}>{changes.join(' · ')}</Text>
      {action.notes ? (
        <Text style={[typography.caption, { color: c.textMuted }]} numberOfLines={3}>
          {action.notes}
        </Text>
      ) : null}
      {action.reason ? <Text style={[typography.caption, { color: c.textMuted }]}>{action.reason}</Text> : null}
    </CardShell>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  wrap: { gap: spacing.sm, marginTop: spacing.sm },
  card: { borderRadius: radius.lg, borderWidth: 1, padding: spacing.md, gap: spacing.md },
  cardBody: { flexDirection: 'row', gap: spacing.md },
  cardIcon: { width: 32, height: 32, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  tree: { marginTop: spacing.xs, gap: 4 },
  subRow: { flexDirection: 'row', gap: 6, alignItems: 'flex-start' },
  checklist: { marginLeft: 19 },
  applied: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, borderRadius: radius.md, paddingHorizontal: spacing.md, minHeight: 40 },
});
