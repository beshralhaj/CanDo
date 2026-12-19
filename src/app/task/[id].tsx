import { Ionicons } from '@expo/vector-icons';
import { addDays, addWeeks, startOfDay } from 'date-fns';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { Alert, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { Checkbox } from '@/components/Checkbox';
import { Chip } from '@/components/Chip';
import { EmptyState } from '@/components/EmptyState';
import { ListPickerModal } from '@/components/ListPickerModal';
import { Markdown } from '@/components/Markdown';
import { PromptModal } from '@/components/PromptModal';
import { QuickAddBar } from '@/components/QuickAddBar';
import { RepeatEditor } from '@/components/task/RepeatEditor';
import { TaskExtras } from '@/components/task/TaskExtras';
import { useDateTimePicker } from '@/components/ui/DateTimePicker';
import { useDbQuery } from '@/hooks/useDbQuery';
import { useMutation } from '@/hooks/useMutation';
import { getLists, type TaskList } from '@/features/lists/listRepository';
import { formatDue, formatDuration, formatTimestamp } from '@/features/tasks/format';
import { parseTaskInput } from '@/features/tasks/nlp/parseTaskInput';
import { describeRRule, REPEAT_PRESETS } from '@/features/tasks/recurrence';
import {
  addChecklistItem,
  addComment,
  addTagToTask,
  deleteChecklistItem,
  deleteComment,
  getChecklist,
  getComments,
  getTaskActivity,
  getTaskTags,
  removeTagFromTask,
  renameChecklistItem,
  setChecklistItemDone,
} from '@/features/tasks/taskDetailsRepository';
import {
  completeTask,
  createTaskFromText,
  getAncestors,
  getSubtasks,
  getTask,
  restoreTask,
  trashTask,
  uncompleteTask,
  updateTask,
} from '@/features/tasks/taskRepository';
import {
  PRIORITIES,
  PRIORITY_LABELS,
  type ActivityEntry,
  type ChecklistItem,
  type Comment,
  type Tag,
  type Task,
  type TaskListItem,
} from '@/features/tasks/types';
import { saveTaskAsTemplate } from '@/features/templates/templateRepository';
import { showUndo } from '@/stores/undoStore';
import { fontSize, radius, spacing } from '@/theme/tokens';
import { useTheme } from '@/theme/useTheme';

export default function TaskDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data, loading } = useDbQuery(
    async (db): Promise<TaskDetailData | null> => {
      const task = await getTask(db, id);
      if (!task) return null;
      const [ancestors, subtasks, checklist, tags, comments, activity, lists] = await Promise.all([
        getAncestors(db, id),
        getSubtasks(db, id),
        getChecklist(db, id),
        getTaskTags(db, id),
        getComments(db, id),
        getTaskActivity(db, id),
        getLists(db),
      ]);
      return { task, ancestors, subtasks, checklist, tags, comments, activity, lists };
    },
    [id],
  );

  if (!data) {
    return loading ? null : <EmptyState icon="alert-circle-outline" title="Task not found" message="It may have been deleted permanently." />;
  }
  // key resets local edit state when navigating between tasks
  return <TaskEditor key={data.task.id} {...data} />;
}

interface TaskDetailData {
  task: Task;
  ancestors: { id: string; title: string }[];
  subtasks: TaskListItem[];
  checklist: ChecklistItem[];
  tags: Tag[];
  comments: Comment[];
  activity: ActivityEntry[];
  lists: TaskList[];
}

function TaskEditor({ task, ancestors, subtasks, checklist, tags, comments, activity, lists }: TaskDetailData) {
  const theme = useTheme();
  const mutate = useMutation();
  const picker = useDateTimePicker();
  const c = theme.colors;

  const [title, setTitle] = useState(task.title);
  const [notes, setNotes] = useState(task.notes);
  const [editingNotes, setEditingNotes] = useState(task.notes.trim().length === 0);
  const [dateText, setDateText] = useState('');
  const [tagText, setTagText] = useState('');
  const [checkText, setCheckText] = useState('');
  const [commentText, setCommentText] = useState('');
  const [showActivity, setShowActivity] = useState(false);
  const [pickingList, setPickingList] = useState(false);
  const [namingTemplate, setNamingTemplate] = useState(false);
  const [editingRepeat, setEditingRepeat] = useState(false);

  const done = task.status === 1;
  const due = formatDue(task.dueAt, task.isAllDay);
  const list = lists.find((l) => l.id === task.listId);
  const repeatLabel = describeRRule(task.rrule);
  const trashed = task.deletedAt !== null;

  const save = (patch: Parameters<typeof updateTask>[2]) => mutate((db) => updateTask(db, task.id, patch));

  const toggleDone = async () => {
    if (done) {
      await mutate((db) => uncompleteTask(db, task.id));
      return;
    }
    const result = await mutate((db) => completeTask(db, task.id));
    if (result) {
      showUndo(`Completed “${task.title}”`, async () => {
        await mutate((db) => uncompleteTask(db, task.id, result));
      });
    }
  };

  const setDue = (dueAt: number | null, isAllDay = true, startAt: number | null = null) =>
    save({ dueAt, isAllDay, startAt });

  const pickDue = (mode: 'date' | 'datetime') => {
    const base = task.dueAt !== null ? new Date(task.dueAt) : new Date();
    if (task.dueAt === null || task.isAllDay) base.setHours(9, 0, 0, 0);
    picker.open({
      value: base,
      mode,
      title: mode === 'date' ? 'Due date' : 'Due date & time',
      onPick: (d, withTime) => void setDue(d.getTime(), !withTime),
    });
  };

  const applyDateText = () => {
    const parsed = parseTaskInput(dateText);
    if (parsed.dueAt === null && !parsed.rrule) {
      Alert.alert('Date not recognised', 'Try “friday 5pm”, “in 3 days”, “dec 24” or “every monday”.');
      return;
    }
    void save({
      dueAt: parsed.dueAt,
      isAllDay: parsed.isAllDay,
      startAt: parsed.startAt,
      ...(parsed.rrule ? { rrule: parsed.rrule } : {}),
      ...(parsed.durationMin ? { durationMin: parsed.durationMin } : {}),
    });
    setDateText('');
  };

  const onDelete = async () => {
    const stamp = await mutate((db) => trashTask(db, task.id));
    if (stamp === undefined) return;
    showUndo(`Moved “${task.title}” to Trash`, async () => {
      await mutate((db) => restoreTask(db, task.id, stamp));
    });
    router.back();
  };

  const today = startOfDay(new Date());
  const quickDates: { label: string; value: number | null }[] = [
    { label: 'Today', value: today.getTime() },
    { label: 'Tomorrow', value: addDays(today, 1).getTime() },
    { label: 'Next week', value: addWeeks(today, 1).getTime() },
    { label: 'No date', value: null },
  ];

  return (
    <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Stack.Screen
        options={{
          title: '',
          headerRight: () => (
            <View style={styles.headerActions}>
              <Pressable onPress={() => setNamingTemplate(true)} hitSlop={10} accessibilityLabel="Save as template">
                <Ionicons name="copy-outline" size={22} color={c.text} />
              </Pressable>
              {trashed ? null : (
                <Pressable onPress={() => void onDelete()} hitSlop={10} accessibilityLabel="Delete task">
                  <Ionicons name="trash-outline" size={22} color={c.danger} />
                </Pressable>
              )}
            </View>
          ),
        }}
      />
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        {trashed ? (
          <Pressable onPress={() => void mutate((db) => restoreTask(db, task.id))} style={[styles.banner, { backgroundColor: c.surfaceAlt }]}>
            <Ionicons name="trash-outline" size={16} color={c.danger} />
            <Text style={[styles.bannerText, { color: c.text }]}>In Trash — tap to restore</Text>
          </Pressable>
        ) : null}

        {ancestors.length > 0 ? (
          <View style={styles.breadcrumbs}>
            {ancestors.map((a, i) => (
              <Pressable key={a.id} onPress={() => router.push({ pathname: '/task/[id]', params: { id: a.id } })} hitSlop={6}>
                <Text style={[styles.crumb, { color: c.primary }]} numberOfLines={1}>
                  {i > 0 ? '› ' : ''}
                  {a.title}
                </Text>
              </Pressable>
            ))}
          </View>
        ) : null}

        <View style={styles.titleRow}>
          <View style={styles.titleCheck}>
            <Checkbox checked={done} priority={task.priority} onToggle={() => void toggleDone()} size={26} />
          </View>
          <TextInput
            value={title}
            onChangeText={setTitle}
            onEndEditing={() => (title.trim() ? void save({ title: title.trim() }) : setTitle(task.title))}
            multiline
            submitBehavior="blurAndSubmit"
            style={[styles.title, { color: done ? c.textFaint : c.text }, done && styles.strike]}
            accessibilityLabel="Task title"
          />
        </View>

        <View style={styles.pills}>
          <Pressable onPress={() => setPickingList(true)} style={[styles.pill, { backgroundColor: c.surfaceAlt }]} accessibilityRole="button">
            <Ionicons name={list?.isSystem ? 'file-tray' : 'list'} size={14} color={list?.color ?? c.primary} />
            <Text style={[styles.pillText, { color: c.text }]}>{list?.name ?? 'Inbox'}</Text>
          </Pressable>
          {due ? (
            <View style={[styles.pill, { backgroundColor: c.surfaceAlt }]}>
              <Ionicons name="calendar-outline" size={14} color={due.overdue && !done ? c.danger : c.primary} />
              <Text style={[styles.pillText, { color: due.overdue && !done ? c.danger : c.text }]}>{due.label}</Text>
            </View>
          ) : null}
          {repeatLabel ? (
            <View style={[styles.pill, { backgroundColor: c.surfaceAlt }]}>
              <Ionicons name="repeat" size={14} color={c.primary} />
              <Text style={[styles.pillText, { color: c.text }]}>{repeatLabel}</Text>
            </View>
          ) : null}
          {formatDuration(task.durationMin) ? (
            <View style={[styles.pill, { backgroundColor: c.surfaceAlt }]}>
              <Ionicons name="time-outline" size={14} color={c.primary} />
              <Text style={[styles.pillText, { color: c.text }]}>{formatDuration(task.durationMin)}</Text>
            </View>
          ) : null}
        </View>

        <Section title="Priority">
          <View style={styles.wrapRow}>
            {PRIORITIES.map((p) => (
              <Chip
                key={p}
                label={PRIORITY_LABELS[p]}
                color={theme.priority[p]}
                selected={task.priority === p}
                onPress={() => void save({ priority: p })}
              />
            ))}
          </View>
        </Section>

        <Section title="Due">
          <View style={styles.wrapRow}>
            {quickDates.map((d) => (
              <Chip
                key={d.label}
                label={d.label}
                selected={d.value === null ? task.dueAt === null : task.dueAt === d.value && task.isAllDay}
                onPress={() => void setDue(d.value)}
              />
            ))}
            <Chip label="📅 Pick date" onPress={() => pickDue('date')} />
            <Chip label="🕐 Pick time" selected={task.dueAt !== null && !task.isAllDay} onPress={() => pickDue('datetime')} />
          </View>
          <TextInput
            value={dateText}
            onChangeText={setDateText}
            onSubmitEditing={applyDateText}
            placeholder="Type a date: “fri 5pm”, “in 3 days”, “every monday”"
            placeholderTextColor={c.textFaint}
            returnKeyType="done"
            style={[styles.input, { color: c.text, borderColor: c.border, backgroundColor: c.surface }]}
          />
        </Section>

        <Section title="Repeat">
          <View style={styles.wrapRow}>
            {REPEAT_PRESETS.map((r) => (
              <Chip key={r.label} label={r.label} selected={task.rrule === r.rrule} onPress={() => void save({ rrule: r.rrule })} />
            ))}
            <Chip label="Custom…" selected={task.rrule !== null && !REPEAT_PRESETS.some((r) => r.rrule === task.rrule)} onPress={() => setEditingRepeat(true)} />
          </View>
          {repeatLabel ? <Text style={[styles.repeatHint, { color: c.textMuted }]}>{repeatLabel}</Text> : null}
          {editingRepeat ? (
            <RepeatEditor
              visible
              rrule={task.rrule}
              anchor={task.dueAt ?? startOfDay(new Date()).getTime()}
              onClose={() => setEditingRepeat(false)}
              onSave={(rrule) => {
                setEditingRepeat(false);
                void save({ rrule, ...(task.dueAt === null ? { dueAt: startOfDay(new Date()).getTime(), isAllDay: true } : {}) });
              }}
            />
          ) : null}
        </Section>

        <Section title="Focus estimate">
          <View style={styles.stepper}>
            <Pressable
              onPress={() => void save({ estimatedPomodoros: Math.max(0, task.estimatedPomodoros - 1) })}
              hitSlop={8}
              accessibilityLabel="Fewer pomodoros"
            >
              <Ionicons name="remove-circle-outline" size={28} color={c.primary} />
            </Pressable>
            <Text style={[styles.stepperValue, { color: c.text }]}>
              {task.estimatedPomodoros} 🍅 <Text style={{ color: c.textFaint }}>· {task.actualPomodoros} done</Text>
            </Text>
            <Pressable
              onPress={() => void save({ estimatedPomodoros: task.estimatedPomodoros + 1 })}
              hitSlop={8}
              accessibilityLabel="More pomodoros"
            >
              <Ionicons name="add-circle-outline" size={28} color={c.primary} />
            </Pressable>
          </View>
        </Section>

        <Section title="Tags">
          <View style={styles.wrapRow}>
            {tags.map((tag) => (
              <Chip
                key={tag.id}
                label={tag.name}
                color={tag.color ?? undefined}
                onPress={() => router.push({ pathname: '/tag/[id]', params: { id: tag.id } })}
                onLongPress={() =>
                  Alert.alert(`Remove “${tag.name}” from this task?`, undefined, [
                    { text: 'Cancel', style: 'cancel' },
                    { text: 'Remove', style: 'destructive', onPress: () => void mutate((db) => removeTagFromTask(db, task.id, tag.id)) },
                  ])
                }
              />
            ))}
          </View>
          <TextInput
            value={tagText}
            onChangeText={setTagText}
            onSubmitEditing={() => {
              const name = tagText.trim().replace(/^#/, '');
              if (name) void mutate((db) => addTagToTask(db, task.id, name));
              setTagText('');
            }}
            placeholder="Add tag (tap a tag to open it, hold to remove)"
            placeholderTextColor={c.textFaint}
            autoCapitalize="none"
            returnKeyType="done"
            submitBehavior="submit"
            style={[styles.input, { color: c.text, borderColor: c.border, backgroundColor: c.surface }]}
          />
        </Section>

        <Section
          title="Notes"
          action={
            <Pressable onPress={() => setEditingNotes((e) => !e)} hitSlop={8}>
              <Text style={[styles.sectionAction, { color: c.primary }]}>{editingNotes ? 'Preview' : 'Edit'}</Text>
            </Pressable>
          }
        >
          {editingNotes ? (
            <TextInput
              value={notes}
              onChangeText={setNotes}
              onEndEditing={() => void save({ notes })}
              multiline
              placeholder="Markdown supported: **bold**, - [ ] todo, # heading, `code`"
              placeholderTextColor={c.textFaint}
              textAlignVertical="top"
              style={[styles.input, styles.notes, { color: c.text, borderColor: c.border, backgroundColor: c.surface }]}
            />
          ) : (
            <Pressable onPress={() => setEditingNotes(true)} style={[styles.notesPreview, { backgroundColor: c.surface, borderColor: c.border }]}>
              <Markdown source={notes} />
            </Pressable>
          )}
        </Section>

        <TaskExtras task={task} checklist={checklist} />

        <Section title={`Checklist${checklist.length ? ` · ${checklist.filter((i) => i.isDone).length}/${checklist.length}` : ''}`}>
          {checklist.map((item) => (
            <View key={item.id} style={styles.checkRow}>
              <Checkbox
                round
                size={20}
                checked={item.isDone}
                onToggle={() => void mutate((db) => setChecklistItemDone(db, item.id, !item.isDone))}
              />
              <TextInput
                defaultValue={item.title}
                onEndEditing={(e) => void mutate((db) => renameChecklistItem(db, item.id, e.nativeEvent.text))}
                style={[styles.checkText, { color: item.isDone ? c.textFaint : c.text }, item.isDone && styles.strike]}
              />
              <Pressable onPress={() => void mutate((db) => deleteChecklistItem(db, item.id))} hitSlop={8} accessibilityLabel="Remove item">
                <Ionicons name="close" size={18} color={c.textFaint} />
              </Pressable>
            </View>
          ))}
          <TextInput
            value={checkText}
            onChangeText={setCheckText}
            onSubmitEditing={() => {
              const value = checkText;
              setCheckText('');
              void mutate((db) => addChecklistItem(db, task.id, value));
            }}
            placeholder="Add checklist item"
            placeholderTextColor={c.textFaint}
            returnKeyType="next"
            submitBehavior="submit"
            style={[styles.input, { color: c.text, borderColor: c.border, backgroundColor: c.surface }]}
          />
        </Section>

        <Section title={`Subtasks${subtasks.length ? ` · ${subtasks.filter((s) => s.status === 1).length}/${subtasks.length}` : ''}`}>
          {subtasks.map((sub) => (
            <Pressable
              key={sub.id}
              onPress={() => router.push({ pathname: '/task/[id]', params: { id: sub.id } })}
              style={styles.checkRow}
            >
              <Checkbox
                size={20}
                priority={sub.priority}
                checked={sub.status === 1}
                onToggle={() =>
                  void mutate(async (db) => {
                    if (sub.status === 1) await uncompleteTask(db, sub.id);
                    else await completeTask(db, sub.id);
                  })
                }
              />
              <Text style={[styles.checkText, { color: sub.status === 1 ? c.textFaint : c.text }, sub.status === 1 && styles.strike]} numberOfLines={2}>
                {sub.title}
              </Text>
              {sub.childCount > 0 ? <Text style={[styles.meta, { color: c.textFaint }]}>↳ {sub.childCount}</Text> : null}
              <Ionicons name="chevron-forward" size={16} color={c.textFaint} />
            </Pressable>
          ))}
          <QuickAddBar
            placeholder="Add subtask (NLP works here too)"
            onSubmit={async (text) => void (await mutate((db) => createTaskFromText(db, text, { parentId: task.id })))}
          />
        </Section>

        <Section title="Comments">
          {comments.map((comment) => (
            <Pressable
              key={comment.id}
              onLongPress={() =>
                Alert.alert('Delete comment?', undefined, [
                  { text: 'Cancel', style: 'cancel' },
                  { text: 'Delete', style: 'destructive', onPress: () => void mutate((db) => deleteComment(db, comment.id)) },
                ])
              }
              style={[styles.comment, { backgroundColor: c.surface, borderColor: c.border }]}
            >
              <Text style={[styles.commentBody, { color: c.text }]}>{comment.body}</Text>
              <Text style={[styles.meta, { color: c.textFaint }]}>{formatTimestamp(comment.createdAt)}</Text>
            </Pressable>
          ))}
          <TextInput
            value={commentText}
            onChangeText={setCommentText}
            onSubmitEditing={() => {
              const value = commentText;
              setCommentText('');
              void mutate((db) => addComment(db, task.id, value));
            }}
            placeholder="Write a comment"
            placeholderTextColor={c.textFaint}
            returnKeyType="send"
            style={[styles.input, { color: c.text, borderColor: c.border, backgroundColor: c.surface }]}
          />
        </Section>

        <Section
          title={`Activity · ${activity.length}`}
          action={
            <Pressable onPress={() => setShowActivity((s) => !s)} hitSlop={8}>
              <Text style={[styles.sectionAction, { color: c.primary }]}>{showActivity ? 'Hide' : 'Show'}</Text>
            </Pressable>
          }
        >
          {showActivity
            ? activity.map((entry) => (
                <Text key={entry.id} style={[styles.activity, { color: c.textMuted }]}>
                  <Text style={{ color: c.text, fontWeight: '600' }}>{describeActivity(entry)}</Text> · {formatTimestamp(entry.createdAt)}
                </Text>
              ))
            : null}
          <Text style={[styles.meta, { color: c.textFaint }]}>
            Created {formatTimestamp(task.createdAt)}
            {task.completedAt ? ` · Completed ${formatTimestamp(task.completedAt)}` : ''}
          </Text>
        </Section>
      </ScrollView>

      <ListPickerModal
        visible={pickingList}
        lists={lists}
        selectedId={task.listId}
        title={task.parentId ? 'Move to list (detaches from parent)' : 'Move to list'}
        onClose={() => setPickingList(false)}
        onSelect={(target) => {
          setPickingList(false);
          if (target.id !== task.listId) void save({ listId: target.id, parentId: null });
        }}
      />
      <PromptModal
        visible={namingTemplate}
        title="Save as template"
        initialValue={task.title}
        placeholder="Template name"
        onCancel={() => setNamingTemplate(false)}
        onConfirm={async (name) => {
          setNamingTemplate(false);
          const templateId = await mutate((db) => saveTaskAsTemplate(db, task.id, name));
          if (templateId) Alert.alert('Template saved', `“${name}” is available under Templates.`);
        }}
      />
      {picker.element}
    </KeyboardAvoidingView>
  );
}

function describeActivity(entry: ActivityEntry): string {
  const subject = entry.entityType === 'checklist' ? 'Checklist item' : 'Task';
  const verbs: Record<string, string> = {
    create: 'created',
    update: 'edited',
    move: 'moved',
    complete: 'completed',
    uncomplete: 'reopened',
    delete: 'moved to Trash',
    restore: 'restored',
    purge: 'deleted',
  };
  const fields = entry.action === 'update' && entry.payload ? ` (${Object.keys(entry.payload).join(', ')})` : '';
  return `${subject} ${verbs[entry.action] ?? entry.action}${fields}`;
}

function Section({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  const theme = useTheme();
  return (
    <View style={styles.section}>
      <View style={styles.sectionHeader}>
        <Text style={[styles.sectionTitle, { color: theme.colors.textMuted }]}>{title}</Text>
        {action}
      </View>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  repeatHint: { fontSize: fontSize.sm, marginTop: spacing.xs },
  flex: { flex: 1 },
  content: { padding: spacing.lg, paddingBottom: 160 },
  headerActions: { flexDirection: 'row', gap: spacing.xl },
  banner: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, padding: spacing.md, borderRadius: radius.md, marginBottom: spacing.md },
  bannerText: { fontSize: fontSize.sm, fontWeight: '600' },
  breadcrumbs: { flexDirection: 'row', flexWrap: 'wrap', gap: 4, marginBottom: spacing.sm },
  crumb: { fontSize: fontSize.sm, fontWeight: '600', maxWidth: 200 },
  titleRow: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.md },
  titleCheck: { paddingTop: 6 },
  title: { flex: 1, fontSize: fontSize.xl, fontWeight: '700', paddingVertical: 2 },
  strike: { textDecorationLine: 'line-through' },
  pills: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginTop: spacing.md },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: spacing.md, paddingVertical: 6, borderRadius: radius.pill },
  pillText: { fontSize: fontSize.sm, fontWeight: '600' },
  section: { marginTop: spacing.xl },
  sectionHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: spacing.sm },
  sectionTitle: { fontSize: fontSize.sm, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.6 },
  sectionAction: { fontSize: fontSize.sm, fontWeight: '700' },
  wrapRow: { flexDirection: 'row', flexWrap: 'wrap' },
  input: { borderWidth: 1, borderRadius: radius.md, paddingHorizontal: spacing.md, paddingVertical: spacing.sm + 2, fontSize: fontSize.md, marginTop: spacing.xs },
  notes: { minHeight: 140 },
  notesPreview: { borderWidth: 1, borderRadius: radius.md, padding: spacing.md, minHeight: 60 },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: spacing.lg },
  stepperValue: { fontSize: fontSize.lg, fontWeight: '700' },
  checkRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.sm },
  checkText: { flex: 1, fontSize: fontSize.md, paddingVertical: 2 },
  meta: { fontSize: fontSize.xs, fontWeight: '600', marginTop: 4 },
  comment: { borderWidth: 1, borderRadius: radius.md, padding: spacing.md, marginBottom: spacing.sm },
  commentBody: { fontSize: fontSize.md, lineHeight: 21 },
  activity: { fontSize: fontSize.sm, marginBottom: 6 },
});
