import { Ionicons } from '@expo/vector-icons';
import { format } from 'date-fns';
import { router } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { Alert, Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import { Chip } from '@/components/Chip';
import { Button } from '@/components/ui/Button';
import { useDateTimePicker } from '@/components/ui/DateTimePicker';
import { AudioNotes } from './AudioNotes';
import { PlaceReminderSheet } from './PlaceReminderSheet';
import { ReminderOptionsSheet } from './ReminderOptionsSheet';
import { IconButton } from '@/components/ui/IconButton';
import { TextField } from '@/components/ui/TextField';
import { useDbQuery } from '@/hooks/useDbQuery';
import { useMutation } from '@/hooks/useMutation';
import { useNow } from '@/hooks/useNow';
import { parseWhen } from '@/features/ai/actions';
import { formatBytes, getAttachments, iconForMime } from '@/features/attachments/attachmentRepository';
import { openAttachment, pickAndAttach, removeAttachment } from '@/features/attachments/attachmentFiles';
import { useFocusStore } from '@/features/focus/focusStore';
import { hasNotificationPermission, requestNotificationPermission } from '@/features/reminders/notifications';
import {
  addChecklistReminder,
  addLocationReminder,
  addTaskReminder,
  deleteReminder,
  describeOptions,
  describeReminder,
  getTaskReminders,
  reminderFireTime,
  REMINDER_PRESETS,
  setReminderOptions,
  type Reminder,
} from '@/features/reminders/reminderRepository';
import type { ChecklistItem, Task } from '@/features/tasks/types';
import { radius, spacing, typography } from '@/theme/tokens';
import { useTheme } from '@/theme/useTheme';

function Section({ title, children, action }: { title: string; children: ReactNode; action?: ReactNode }) {
  const theme = useTheme();
  return (
    <View style={styles.section}>
      <View style={styles.sectionHeader}>
        <Text style={[typography.overline, { color: theme.colors.textMuted }]}>{title}</Text>
        {action}
      </View>
      {children}
    </View>
  );
}

/** Reminders, attachments and focus — the Phase 3/4 additions to the task screen. */
export function TaskExtras({ task, checklist }: { task: Task; checklist: ChecklistItem[] }) {
  const theme = useTheme();
  const c = theme.colors;
  const mutate = useMutation();
  const setFocusTask = useFocusStore((s) => s.setTask);
  const focusStatus = useFocusStore((s) => s.status);
  const picker = useDateTimePicker();
  const [custom, setCustom] = useState('');
  const [checklistTarget, setChecklistTarget] = useState<string | null>(null);
  const [attaching, setAttaching] = useState(false);
  const [placing, setPlacing] = useState(false);
  const [editing, setEditing] = useState<Reminder | null>(null);
  const { data } = useDbQuery(
    async (db) => ({
      reminders: await getTaskReminders(db, task.id),
      attachments: await getAttachments(db, task.id),
      permitted: await hasNotificationPermission(),
    }),
    [task.id],
  );
  const now = useNow();
  const parsed = parseWhen(custom.trim() || null, new Date(now));
  const customValid = parsed !== null && (parsed.allDay ? parsed.at + 9 * 3600000 : parsed.at) > now;

  const ensurePermission = async () => {
    if (data?.permitted) return;
    const ok = await requestNotificationPermission();
    if (!ok) Alert.alert('Notifications are off', 'Allow notifications for CanDo in system settings to get reminders.');
  };

  const addPreset = (offsetMin: number) => {
    void ensurePermission();
    void mutate((db) => addTaskReminder(db, task.id, { kind: 'relative', offsetMin }));
  };

  const addCustom = () => {
    if (!parsed || !customValid) return;
    const at = parsed.allDay ? parsed.at + 9 * 3600000 : parsed.at;
    void ensurePermission();
    void mutate((db) => (checklistTarget ? addChecklistReminder(db, checklistTarget, at) : addTaskReminder(db, task.id, { kind: 'absolute', fireAt: at })));
    setCustom('');
    setChecklistTarget(null);
  };

  /** Native picker → add an exact-time reminder (for the task or the selected checklist item). */
  const pickReminder = () => {
    const base = new Date(now + 3600000);
    base.setMinutes(0, 0, 0);
    picker.open({
      value: base,
      mode: 'datetime',
      title: 'Remind me at',
      minimumDate: new Date(now),
      onPick: (d) => {
        const at = d.getTime();
        if (at <= Date.now()) {
          Alert.alert('That time has passed', 'Pick a moment in the future.');
          return;
        }
        void ensurePermission();
        const target = checklistTarget;
        void mutate((db) => (target ? addChecklistReminder(db, target, at) : addTaskReminder(db, task.id, { kind: 'absolute', fireAt: at })));
        setChecklistTarget(null);
      },
    });
  };

  const attach = async () => {
    setAttaching(true);
    await mutate((db) => pickAndAttach(db, task.id));
    setAttaching(false);
  };

  const reminders = data?.reminders ?? [];
  const attachments = data?.attachments ?? [];

  return (
    <>
      <Section title="Reminders">
        {reminders.map((r) => {
          const fire = reminderFireTime(r.spec, task.dueAt, task.isAllDay);
          const past = fire !== null && fire < now;
          return (
            <Pressable
              key={r.id}
              onPress={() => setEditing(r)}
              style={[styles.row, { borderColor: c.border }]}
              accessibilityRole="button"
              accessibilityHint="Opens delivery options: keep reminding, or send to a webhook"
            >
              <Ionicons
                name={
                  r.options.channel === 'webhook'
                    ? 'globe-outline'
                    : r.spec.kind === 'location'
                      ? 'location-outline'
                      : r.checklistItemId
                        ? 'list-outline'
                        : r.options.repeatEverySec
                          ? 'alarm-outline'
                          : 'notifications-outline'
                }
                size={18}
                color={past ? c.textFaint : c.primary}
              />
              <View style={styles.flex}>
                <Text style={[typography.callout, { color: past ? c.textFaint : c.text }]}>
                  {describeReminder(r.spec)}
                  <Text style={{ color: c.textMuted }}>{describeOptions(r.options)}</Text>
                </Text>
                <Text style={[typography.caption, { color: c.textMuted }]} numberOfLines={1}>
                  {r.checklistTitle
                    ? `Checklist: ${r.checklistTitle}`
                    : r.spec.kind === 'location'
                      ? 'Place reminder · until the task is done'
                      : fire === null
                        ? 'Set a due date for this to fire'
                        : past
                          ? 'Already fired'
                          : format(fire, 'EEE, MMM d · HH:mm')}
                </Text>
              </View>
              <Pressable onPress={() => void mutate((db) => deleteReminder(db, r.id))} hitSlop={10} accessibilityLabel="Remove reminder">
                <Ionicons name="close-circle" size={20} color={c.textFaint} />
              </Pressable>
            </Pressable>
          );
        })}
        {task.dueAt !== null ? (
          <View style={styles.wrap}>
            {REMINDER_PRESETS.map((p) => (
              <Chip key={p.label} label={p.label} small onPress={() => addPreset(p.offsetMin)} />
            ))}
          </View>
        ) : (
          <Text style={[typography.caption, { color: c.textFaint }]}>Add a due date to use “before due” reminders, or pick an exact time below.</Text>
        )}
        {checklist.filter((i) => !i.isDone).length > 0 ? (
          <View style={styles.wrap}>
            <Chip label="Whole task" small selected={checklistTarget === null} onPress={() => setChecklistTarget(null)} />
            {checklist
              .filter((i) => !i.isDone)
              .slice(0, 8)
              .map((i) => (
                <Chip key={i.id} label={`☐ ${i.title.slice(0, 24)}`} small selected={checklistTarget === i.id} onPress={() => setChecklistTarget(i.id)} />
              ))}
          </View>
        ) : null}
        <View style={styles.customRow}>
          <View style={styles.flex}>
            <TextField
              value={custom}
              onChangeText={setCustom}
              onSubmitEditing={addCustom}
              placeholder={checklistTarget ? 'Remind me about this item… e.g. today 6pm' : 'Exact time… e.g. tomorrow 8:30am'}
              hint={
                parsed ? (customValid ? format(parsed.allDay ? parsed.at + 9 * 3600000 : parsed.at, 'EEE, MMM d · HH:mm') : 'That time has passed') : undefined
              }
              returnKeyType="done"
              submitBehavior="blurAndSubmit"
            />
          </View>
          <IconButton icon="calendar-outline" onPress={pickReminder} accessibilityLabel="Pick reminder date and time" />
          <Button label="Add" small variant="soft" disabled={!customValid} onPress={addCustom} />
        </View>
        <Button label="Remind me at a place" icon="location-outline" small variant="ghost" onPress={() => setPlacing(true)} />
        <PlaceReminderSheet
          visible={placing}
          onClose={() => setPlacing(false)}
          onSave={(place) => {
            setPlacing(false);
            void ensurePermission();
            void mutate((db) => addLocationReminder(db, task.id, place));
          }}
        />
        {editing ? (
          <ReminderOptionsSheet
            reminder={editing}
            onClose={() => setEditing(null)}
            onSave={(options) => {
              const id = editing.id;
              setEditing(null);
              void mutate((db) => setReminderOptions(db, id, options)).catch((e: unknown) =>
                Alert.alert('Couldn’t save', e instanceof Error ? e.message : String(e)),
              );
            }}
          />
        ) : null}
        {picker.element}
        {data && !data.permitted && reminders.length > 0 ? (
          <Pressable
            onPress={() => void ensurePermission().then(() => undefined)}
            style={[styles.warn, { backgroundColor: c.fill }]}
            accessibilityRole="button"
          >
            <Ionicons name="warning-outline" size={16} color={c.warning} />
            <Text style={[typography.caption, styles.flex, { color: c.textMuted }]}>Notifications aren’t allowed yet — tap to enable.</Text>
          </Pressable>
        ) : null}
      </Section>

      {/* Voice notes and attachments keep files on the phone; the desktop app leaves them out. */}
      {Platform.OS === 'web' ? null : (
        <>
          <Section title="Voice notes">
            <AudioNotes taskId={task.id} />
          </Section>

          <Section
            title={`Attachments${attachments.length ? ` · ${attachments.length}` : ''}`}
            action={
              <Pressable onPress={() => void attach()} disabled={attaching} hitSlop={10} accessibilityRole="button" accessibilityLabel="Attach a file">
                <Ionicons name="attach" size={22} color={c.primary} />
              </Pressable>
            }
          >
            {attachments.length === 0 ? (
              <Pressable onPress={() => void attach()} style={[styles.dropzone, { borderColor: c.border }]} accessibilityRole="button">
                <Ionicons name="cloud-upload-outline" size={20} color={c.textMuted} />
                <Text style={[typography.callout, { color: c.textMuted }]}>{attaching ? 'Attaching…' : 'Attach files — PDFs, images, docs'}</Text>
              </Pressable>
            ) : (
              attachments.map((a) => (
                <Pressable
                  key={a.id}
                  onPress={() =>
                    void openAttachment(a.uri, a.mimeType).catch((e: unknown) => Alert.alert('Can’t open file', e instanceof Error ? e.message : String(e)))
                  }
                  onLongPress={() =>
                    Alert.alert('Remove attachment?', a.name, [
                      { text: 'Cancel', style: 'cancel' },
                      { text: 'Remove', style: 'destructive', onPress: () => void mutate((db) => removeAttachment(db, a.id)) },
                    ])
                  }
                  style={({ pressed }) => [styles.row, { borderColor: c.border }, pressed && { backgroundColor: c.fill }]}
                  accessibilityRole="button"
                  accessibilityHint="Opens the file. Long press to remove."
                >
                  <Ionicons name={iconForMime(a.mimeType, a.name) as 'document-outline'} size={20} color={c.primary} />
                  <View style={styles.flex}>
                    <Text style={[typography.callout, { color: c.text }]} numberOfLines={1}>
                      {a.name}
                    </Text>
                    <Text style={[typography.caption, { color: c.textMuted }]}>
                      {formatBytes(a.sizeBytes)} · {format(a.createdAt, 'MMM d')}
                    </Text>
                  </View>
                  <Ionicons name="open-outline" size={16} color={c.textFaint} />
                </Pressable>
              ))
            )}
          </Section>
        </>
      )}

      {task.status === 0 && task.deletedAt === null ? (
        <Button
          label={focusStatus === 'idle' ? 'Focus on this task' : 'Link to running timer'}
          icon="timer-outline"
          variant="soft"
          onPress={() => {
            setFocusTask(task.id, task.title);
            router.navigate('/focus');
          }}
          style={styles.focusBtn}
        />
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  section: { marginTop: spacing.xl, gap: spacing.sm },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.xs,
    borderBottomWidth: StyleSheet.hairlineWidth,
    minHeight: 48,
  },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  customRow: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
  warn: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, padding: spacing.md, borderRadius: radius.md },
  dropzone: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderRadius: radius.md,
    minHeight: 56,
  },
  focusBtn: { marginTop: spacing.xl },
});
