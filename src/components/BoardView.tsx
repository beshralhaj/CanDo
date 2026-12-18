import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { useRef, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View, type ScrollViewInstance, type ViewInstance } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';

import { useDbQuery } from '@/hooks/useDbQuery';
import { useMutation } from '@/hooks/useMutation';
import {
  createSection,
  deleteSection,
  getBoard,
  getBoardMode,
  moveSection,
  moveTaskToColumn,
  renameSection,
  setBoardMode,
  type BoardColumn,
  type BoardMode,
} from '@/features/board/boardRepository';
import { formatDue } from '@/features/tasks/format';
import { getListTaskOrder, reorderTask } from '@/features/tasks/ordering';
import { completeTask, createTaskFromText, uncompleteTask, updateTask } from '@/features/tasks/taskRepository';
import type { Priority, TaskListItem } from '@/features/tasks/types';
import { radius, spacing, typography } from '@/theme/tokens';
import { useTheme } from '@/theme/useTheme';

import { Checkbox } from './Checkbox';
import { PromptModal } from './PromptModal';
import { ListItem } from './ui/ListItem';
import { SegmentedControl } from './ui/SegmentedControl';
import { Sheet } from './ui/Sheet';

const MODES = [
  { value: 'section', label: 'Sections' },
  { value: 'priority', label: 'Priority' },
  { value: 'status', label: 'Status' },
] as const;

type Prompt = { kind: 'newSection' } | { kind: 'rename'; column: BoardColumn } | null;

/** Live drag state, kept in a ref: it changes every frame and must not re-render the board. */
interface DragState {
  task: TaskListItem;
  from: number;
  rootX: number;
  rootY: number;
  grabX: number;
  grabY: number;
  startX: number;
  startY: number;
  lastX: number;
  lastY: number;
  lastPage: number;
  /** Window y of each column's card list, measured when the drag starts. */
  colTops: Map<number, number>;
}

const EDGE = 40;
/** Wall clock for throttling edge paging (event-handler only). */
const clock = () => Date.now();
const PAGE_DELAY_MS = 650;

/**
 * Kanban board for one list. Swipe between columns; long-press a card and drag it onto another
 * column to move it. Long-press without dragging (or the ◀ ▶ arrows) remains the accessible path.
 */
export function BoardView({ listId }: { listId: string }) {
  const theme = useTheme();
  const c = theme.colors;
  const mutate = useMutation();
  const { width } = useWindowDimensions();
  const columnWidth = Math.min(340, Math.round(width * 0.84));
  const [mode, setMode] = useState<BoardMode>(() => getBoardMode(listId));
  const [moving, setMoving] = useState<TaskListItem | null>(null);
  const [prompt, setPrompt] = useState<Prompt>(null);
  const { data: columns } = useDbQuery((db) => getBoard(db, listId, mode), [listId, mode]);
  const cols = columns ?? [];
  const pageWidth = columnWidth + spacing.md;

  // ── Drag and drop ────────────────────────────────────────────────────────────
  const rootRef = useRef<ViewInstance>(null);
  const scrollRef = useRef<ScrollViewInstance>(null);
  const scrollX = useRef(0);
  const drag = useRef<DragState | null>(null);
  const [dragging, setDragging] = useState<TaskListItem | null>(null);
  const [dragFrom, setDragFrom] = useState<number | null>(null);
  const [hover, setHover] = useState<number | null>(null);
  /** Where the card would land: before card `index` of column `col` (index = length → end). */
  const [insertAt, setInsertAt] = useState<{ col: number; index: number } | null>(null);
  const colLists = useRef(new Map<number, ScrollViewInstance | null>());
  const colScroll = useRef(new Map<number, number>());
  const cardLayout = useRef(new Map<string, { y: number; h: number }>());
  const ghostX = useSharedValue(0);
  const ghostY = useSharedValue(0);
  const ghostScale = useSharedValue(1);
  const ghostStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: ghostX.get() }, { translateY: ghostY.get() }, { scale: ghostScale.get() }],
  }));

  /** Column index under a window x-coordinate. */
  const columnAt = (absoluteX: number, rootX: number) => {
    const x = absoluteX - rootX + scrollX.current - spacing.lg;
    const i = Math.floor(x / pageWidth);
    return i >= 0 && i < cols.length && x - i * pageWidth <= columnWidth ? i : null;
  };

  /** Insertion index inside column `col` for a window y (the dragged card itself is skipped). */
  const indexAt = (col: number, absoluteY: number, d: DragState): number => {
    const top = d.colTops.get(col);
    const cards = (cols[col]?.tasks ?? []).filter((t) => t.id !== d.task.id);
    if (top === undefined) return cards.length;
    const y = absoluteY - top + (colScroll.current.get(col) ?? 0);
    const i = cards.findIndex((t) => {
      const l = cardLayout.current.get(t.id);
      return l !== undefined && l.y + l.h / 2 > y;
    });
    return i === -1 ? cards.length : i;
  };

  const startDrag = (task: TaskListItem, from: number, e: { x: number; y: number; absoluteX: number; absoluteY: number }) => {
    const colTops = new Map<number, number>();
    colLists.current.forEach((list, i) => list?.measureInWindow((_x, y) => colTops.set(i, y)));
    rootRef.current?.measureInWindow((rootX, rootY) => {
      drag.current = {
        colTops,
        task,
        from,
        rootX,
        rootY,
        grabX: e.x,
        grabY: e.y,
        startX: e.absoluteX,
        startY: e.absoluteY,
        lastX: e.absoluteX,
        lastY: e.absoluteY,
        lastPage: 0,
      };
      ghostX.set(e.absoluteX - rootX - e.x);
      ghostY.set(e.absoluteY - rootY - e.y);
      ghostScale.set(withSpring(1.04));
      setDragging(task);
      setDragFrom(from);
      setHover(from);
    });
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
  };

  const updateDrag = (absoluteX: number, absoluteY: number) => {
    const d = drag.current;
    if (!d) return;
    d.lastX = absoluteX;
    d.lastY = absoluteY;
    ghostX.set(absoluteX - d.rootX - d.grabX);
    ghostY.set(absoluteY - d.rootY - d.grabY);
    // Near a screen edge → page to the neighbouring column.
    const now = clock();
    if (now - d.lastPage > PAGE_DELAY_MS && (absoluteX < EDGE || absoluteX > width - EDGE)) {
      d.lastPage = now;
      const page = Math.round(scrollX.current / pageWidth) + (absoluteX < EDGE ? -1 : 1);
      const clamped = Math.max(0, Math.min(cols.length - 1, page));
      scrollX.current = clamped * pageWidth;
      scrollRef.current?.scrollTo({ x: scrollX.current, animated: true });
    }
    const over = columnAt(absoluteX, d.rootX);
    if (over !== hover) {
      if (over !== null) void Haptics.selectionAsync();
      setHover(over);
    }
    const index = over === null ? null : indexAt(over, absoluteY, d);
    if (over === null || index === null) {
      if (insertAt !== null) setInsertAt(null);
    } else if (insertAt?.col !== over || insertAt.index !== index) setInsertAt({ col: over, index });
  };

  const endDrag = (canceled: boolean) => {
    const d = drag.current;
    drag.current = null;
    setDragging(null);
    setHover(null);
    setInsertAt(null);
    ghostScale.set(1);
    if (!d || canceled) return;
    const moved = Math.hypot(d.lastX - d.startX, d.lastY - d.startY) > 12;
    const target = columnAt(d.lastX, d.rootX);
    if (!moved) {
      setMoving(d.task); // long-press without a drag → the accessible "Move to…" sheet
      return;
    }
    if (target === null) return;
    const others = cols[target].tasks.filter((t) => t.id !== d.task.id);
    const index = indexAt(target, d.lastY, d);
    const above = others[index - 1]?.id ?? null;
    const below = others[index]?.id ?? null;
    const original = cols[d.from].tasks;
    const pos = original.findIndex((t) => t.id === d.task.id);
    const unchanged = target === d.from && (original[pos - 1]?.id ?? null) === above && (original[pos + 1]?.id ?? null) === below;
    if (unchanged) return;
    void Haptics.selectionAsync();
    const task = d.task;
    const columnKey = cols[target].key;
    const changeColumn = target !== d.from;
    void mutate(async (db) => {
      if (changeColumn) await moveTaskToColumn(db, task, mode, columnKey);
      // Same-column drops are explicit reorders (switch to manual); cross-column drops keep a smart order.
      if (!changeColumn || (await getListTaskOrder(db, listId)) === 'manual') await reorderTask(db, task.id, above, below);
    });
  };

  const changeMode = (m: BoardMode) => {
    setBoardMode(listId, m);
    setMode(m);
  };

  const move = (task: TaskListItem, key: string) => {
    void Haptics.selectionAsync();
    void mutate((db) => moveTaskToColumn(db, task, mode, key));
  };

  const columnMenu = (column: BoardColumn) => {
    Alert.alert(column.title, undefined, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete section',
        style: 'destructive',
        onPress: () =>
          Alert.alert('Delete section?', `Its ${column.tasks.length} task(s) move to “No section”. No tasks are deleted.`, [
            { text: 'Cancel', style: 'cancel' },
            {
              text: 'Delete',
              style: 'destructive',
              onPress: () => void mutate((db) => deleteSection(db, column.key)),
            },
          ]),
      },
      {
        text: 'Move right',
        onPress: () => void mutate((db) => moveSection(db, listId, column.key, 1)),
      },
      {
        text: 'Move left',
        onPress: () => void mutate((db) => moveSection(db, listId, column.key, -1)),
      },
      { text: 'Rename', onPress: () => setPrompt({ kind: 'rename', column }) },
    ]);
  };

  const addCard = (column: BoardColumn, text: string) =>
    mutate(async (db) => {
      const priority = mode === 'priority' ? (Number(column.key.slice(1)) as Priority) : undefined;
      const id = await createTaskFromText(db, text, {
        listId,
        defaults: priority !== undefined ? { priority } : undefined,
      });
      if (id && mode === 'section' && column.key) await updateTask(db, id, { sectionId: column.key });
    });

  return (
    <View ref={rootRef} style={styles.flex} collapsable={false}>
      <View style={styles.modeBar}>
        <SegmentedControl segments={MODES} value={mode} onChange={changeMode} />
      </View>
      <ScrollView
        ref={scrollRef}
        horizontal
        scrollEnabled={dragging === null}
        onScroll={(e) => {
          scrollX.current = e.nativeEvent.contentOffset.x;
        }}
        scrollEventThrottle={32}
        snapToInterval={pageWidth}
        decelerationRate="fast"
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.columns}
      >
        {cols.map((column, index) => (
          <View
            key={column.key || 'none'}
            style={[
              styles.column,
              { width: columnWidth, backgroundColor: c.surfaceAlt },
              dragging &&
                hover === index &&
                index !== dragFrom && {
                  backgroundColor: c.primarySoft,
                  borderColor: c.primary,
                },
            ]}
          >
            <Pressable
              onLongPress={column.editable ? () => columnMenu(column) : undefined}
              style={styles.columnHeader}
              accessibilityRole="header"
              accessibilityHint={column.editable ? 'Long press for section options' : undefined}
            >
              {column.color ? <View style={[styles.dot, { backgroundColor: column.color }]} /> : null}
              <Text style={[typography.headline, styles.flex, { color: c.text }]} numberOfLines={1}>
                {column.title}
              </Text>
              <Text style={[typography.callout, { color: c.textFaint }]}>{column.tasks.length}</Text>
              {column.editable ? (
                <Pressable onPress={() => columnMenu(column)} hitSlop={10} accessibilityLabel={`${column.title} options`}>
                  <Ionicons name="ellipsis-horizontal" size={18} color={c.textMuted} />
                </Pressable>
              ) : null}
            </Pressable>
            <ScrollView
              ref={(r) => {
                colLists.current.set(index, r);
              }}
              onScroll={(e) => {
                colScroll.current.set(index, e.nativeEvent.contentOffset.y);
              }}
              scrollEventThrottle={32}
              style={styles.flex}
              contentContainerStyle={styles.cards}
              nestedScrollEnabled
              scrollEnabled={dragging === null}
            >
              {column.tasks.map((task, taskIndex) => (
                <BoardCard
                  dropBefore={
                    insertAt?.col === index &&
                    insertAt.index === column.tasks.filter((t) => t.id !== dragging?.id).findIndex((t) => t.id === task.id) &&
                    !(
                      index === dragFrom &&
                      (taskIndex === insertAt.index || taskIndex === insertAt.index + 1) &&
                      column.tasks[insertAt.index]?.id === dragging?.id
                    )
                  }
                  onMeasure={(y, h) => cardLayout.current.set(task.id, { y, h })}
                  key={task.id}
                  task={task}
                  canLeft={index > 0}
                  canRight={index < cols.length - 1}
                  onLeft={() => move(task, cols[index - 1].key)}
                  onRight={() => move(task, cols[index + 1].key)}
                  dimmed={dragging?.id === task.id}
                  onDragStart={(e) => startDrag(task, index, e)}
                  onDragMove={updateDrag}
                  onDragEnd={endDrag}
                  onToggle={() => void mutate(async (db) => void (task.status === 1 ? await uncompleteTask(db, task.id) : await completeTask(db, task.id)))}
                />
              ))}
              {insertAt?.col === index && insertAt.index >= column.tasks.filter((t) => t.id !== dragging?.id).length ? (
                <View style={[styles.dropLine, { backgroundColor: c.primary }]} />
              ) : null}
              {mode !== 'status' || column.key === 's0' ? <AddCard onAdd={(text) => addCard(column, text)} /> : null}
            </ScrollView>
          </View>
        ))}
        {mode === 'section' ? (
          <Pressable
            onPress={() => setPrompt({ kind: 'newSection' })}
            style={[styles.addColumn, { width: columnWidth * 0.6, borderColor: c.borderStrong }]}
            accessibilityRole="button"
          >
            <Ionicons name="add" size={22} color={c.primary} />
            <Text style={[typography.bodyStrong, { color: c.primary }]}>Add section</Text>
          </Pressable>
        ) : null}
      </ScrollView>

      {dragging ? (
        <Animated.View
          pointerEvents="none"
          style={[
            styles.ghost,
            {
              width: columnWidth - spacing.sm * 2,
              backgroundColor: c.surface,
              borderLeftColor: theme.priority[dragging.priority],
              shadowColor: c.shadow,
            },
            ghostStyle,
          ]}
        >
          <Text style={[typography.body, { color: c.text }]} numberOfLines={2}>
            {dragging.title}
          </Text>
          <Text style={[typography.caption, { color: c.textMuted }]}>{hover !== null && cols[hover] ? `→ ${cols[hover].title}` : 'Drop on a column'}</Text>
        </Animated.View>
      ) : null}

      <Sheet visible={moving !== null} title={moving ? `Move “${moving.title}”` : undefined} onClose={() => setMoving(null)} scroll>
        {cols.map((col, i) => (
          <ListItem
            key={col.key || 'none'}
            title={col.title}
            dot={col.color ?? c.primary}
            value={String(col.tasks.length)}
            last={i === cols.length - 1}
            onPress={() => {
              const task = moving;
              setMoving(null);
              if (task) move(task, col.key);
            }}
          />
        ))}
      </Sheet>

      <PromptModal
        visible={prompt !== null}
        title={prompt?.kind === 'rename' ? 'Rename section' : 'New section'}
        initialValue={prompt?.kind === 'rename' ? prompt.column.title : ''}
        placeholder="e.g. In progress"
        confirmLabel={prompt?.kind === 'rename' ? 'Save' : 'Add'}
        onCancel={() => setPrompt(null)}
        onConfirm={(name) => {
          const current = prompt;
          setPrompt(null);
          if (current?.kind === 'rename') void mutate((db) => renameSection(db, current.column.key, name));
          else void mutate((db) => createSection(db, listId, name));
        }}
      />
    </View>
  );
}

interface BoardCardProps {
  task: TaskListItem;
  canLeft: boolean;
  canRight: boolean;
  onLeft: () => void;
  onRight: () => void;
  dimmed: boolean;
  /** Show the drop indicator above this card. */
  dropBefore: boolean;
  onMeasure: (y: number, height: number) => void;
  onDragStart: (e: { x: number; y: number; absoluteX: number; absoluteY: number }) => void;
  onDragMove: (absoluteX: number, absoluteY: number) => void;
  onDragEnd: (canceled: boolean) => void;
  onToggle: () => void;
}

function BoardCard({ task, canLeft, canRight, onLeft, onRight, dimmed, dropBefore, onMeasure, onDragStart, onDragMove, onDragEnd, onToggle }: BoardCardProps) {
  const theme = useTheme();
  const c = theme.colors;
  const due = formatDue(task.dueAt, task.isAllDay);
  const done = task.status !== 0;
  // Long-press (300 ms) lifts the card; callbacks run on the JS thread, the ghost moves via shared values.
  const pan = usePanGesture({
    activateAfterLongPress: 300,
    runOnJS: true,
    onActivate: (e) => onDragStart(e),
    onUpdate: (e) => {
      if ('absoluteX' in e) onDragMove(e.absoluteX, e.absoluteY);
    },
    onDeactivate: (e) => onDragEnd(e.canceled),
  });
  return (
    <View onLayout={(e) => onMeasure(e.nativeEvent.layout.y, e.nativeEvent.layout.height)}>
      {dropBefore ? <View style={[styles.dropLine, { backgroundColor: c.primary }]} /> : null}
      <GestureDetector gesture={pan}>
        <Pressable
          onPress={() => router.push({ pathname: '/task/[id]', params: { id: task.id } })}
          style={({ pressed }) => [
            styles.card,
            {
              backgroundColor: pressed ? c.fill : c.surface,
              borderColor: c.border,
              borderLeftColor: theme.priority[task.priority],
            },
            dimmed && styles.dimmed,
          ]}
          accessibilityRole="button"
          accessibilityHint="Long press and drag to another column, or long press to choose where to move it"
        >
          <View style={styles.cardTop}>
            <Checkbox
              checked={task.status === 1}
              priority={task.priority}
              onToggle={onToggle}
              size={20}
              accessibilityLabel={task.status === 1 ? 'Mark as not done' : 'Mark as done'}
            />
            <Text style={[typography.body, styles.flex, { color: done ? c.textFaint : c.text }, done && styles.strike]} numberOfLines={3}>
              {task.title}
            </Text>
          </View>
          <View style={styles.cardMeta}>
            {due ? <Text style={[typography.caption, { color: due.overdue && !done ? c.danger : c.textMuted }]}>{due.label}</Text> : null}
            {task.childCount > 0 ? (
              <Text style={[typography.caption, { color: c.textFaint }]}>
                ↳ {task.childDoneCount}/{task.childCount}
              </Text>
            ) : null}
            {task.tags.slice(0, 2).map((t) => (
              <Text key={t.id} style={[typography.caption, { color: t.color ?? c.primary }]}>
                #{t.name}
              </Text>
            ))}
            <View style={styles.flex} />
            <Pressable onPress={onLeft} disabled={!canLeft} hitSlop={8} accessibilityLabel="Move to previous column" style={!canLeft && styles.hidden}>
              <Ionicons name="chevron-back-circle-outline" size={22} color={c.textMuted} />
            </Pressable>
            <Pressable onPress={onRight} disabled={!canRight} hitSlop={8} accessibilityLabel="Move to next column" style={!canRight && styles.hidden}>
              <Ionicons name="chevron-forward-circle-outline" size={22} color={c.textMuted} />
            </Pressable>
          </View>
        </Pressable>
      </GestureDetector>
    </View>
  );
}

function AddCard({ onAdd }: { onAdd: (text: string) => Promise<unknown> }) {
  const theme = useTheme();
  const c = theme.colors;
  const [text, setText] = useState('');
  const submit = async () => {
    const value = text.trim();
    if (!value) return;
    setText('');
    await onAdd(value);
  };
  return (
    <View style={[styles.addCard, { backgroundColor: c.fill }]}>
      <Ionicons name="add" size={18} color={c.textMuted} />
      <TextInput
        value={text}
        onChangeText={setText}
        onSubmitEditing={() => void submit()}
        placeholder="Add a card"
        placeholderTextColor={c.textFaint}
        returnKeyType="done"
        submitBehavior="submit"
        style={[typography.callout, styles.flex, { color: c.text }]}
        accessibilityLabel="Add a card"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  modeBar: { paddingHorizontal: spacing.lg, paddingBottom: spacing.md },
  columns: {
    paddingHorizontal: spacing.lg,
    gap: spacing.md,
    paddingBottom: spacing.xl,
  },
  column: {
    borderRadius: radius.lg,
    padding: spacing.sm,
    maxHeight: '100%',
    borderWidth: 1.5,
    borderColor: 'transparent',
  },
  ghost: {
    position: 'absolute',
    left: 0,
    top: 0,
    borderRadius: radius.md,
    borderLeftWidth: 3,
    padding: spacing.md,
    gap: spacing.xs,
    elevation: 12,
    shadowOpacity: 0.25,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 8 },
  },
  dimmed: { opacity: 0.35 },
  dropLine: { height: 3, borderRadius: 2, marginBottom: spacing.sm },
  columnHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.sm,
  },
  dot: { width: 10, height: 10, borderRadius: 5 },
  cards: { gap: spacing.sm, paddingBottom: spacing.sm },
  card: {
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth * 2,
    borderLeftWidth: 3,
    padding: spacing.md,
    gap: spacing.sm,
  },
  cardTop: { flexDirection: 'row', gap: spacing.sm, alignItems: 'flex-start' },
  cardMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    flexWrap: 'wrap',
  },
  strike: { textDecorationLine: 'line-through' },
  hidden: { opacity: 0 },
  addCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    minHeight: 44,
  },
  addColumn: {
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderRadius: radius.lg,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
    height: 120,
  },
});
