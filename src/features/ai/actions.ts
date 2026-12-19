import { addDays, startOfDay } from 'date-fns';

import type { SQLiteDatabase } from '@/db/database';
import { getPreference } from '@/db/preferences';
import { findListByName } from '@/features/lists/listRepository';
import { parseTaskInput } from '@/features/tasks/nlp/parseTaskInput';
import { addTagToTask } from '@/features/tasks/taskDetailsRepository';
import { completeTask, createTaskInTransaction, getTask, updateTask } from '@/features/tasks/taskRepository';
import { toPriority, type Priority } from '@/features/tasks/types';

/** What Kova can propose. Parsed from a ```cando-actions fenced JSON block. */
export interface KovaSubtask {
  title: string;
  due: string | null;
  checklist: string[];
  subtasks: KovaSubtask[];
}

export interface AddTaskAction extends KovaSubtask {
  type: 'add_task';
  notes: string | null;
  durationMin: number | null;
  priority: Priority;
  list: string | null;
  tags: string[];
}

export interface RescheduleAction {
  type: 'reschedule';
  ref: string;
  due: string | null;
  durationMin: number | null;
  reason: string | null;
}

/** Mark an existing task done (e.g. the user says they already did it). */
export interface CompleteAction {
  type: 'complete';
  ref: string;
  reason: string | null;
}

/** Change an existing task: rename, re-prioritise, move to a list, add tags, add notes. */
export interface UpdateAction {
  type: 'update';
  ref: string;
  title: string | null;
  priority: Priority | null;
  list: string | null;
  tags: string[];
  notes: string | null;
  reason: string | null;
}

export type KovaAction = AddTaskAction | RescheduleAction | CompleteAction | UpdateAction;

const FENCE = /```(?:cando-actions|json)\s*\n([\s\S]*?)```/g;

const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.round(v) : null);
const strList = (v: unknown, max: number): string[] =>
  Array.isArray(v)
    ? v
        .map(str)
        .filter((s): s is string => s !== null)
        .slice(0, max)
    : [];

function parseSubtasks(v: unknown, depth: number): KovaSubtask[] {
  if (!Array.isArray(v) || depth > 2) return [];
  return v
    .map((item): KovaSubtask | null => {
      if (typeof item !== 'object' || item === null) return null;
      const o = item as Record<string, unknown>;
      const title = str(o.title);
      if (!title) return null;
      return { title, due: str(o.due), checklist: strList(o.checklist, 12), subtasks: parseSubtasks(o.subtasks, depth + 1) };
    })
    .filter((s): s is KovaSubtask => s !== null)
    .slice(0, 15);
}

function parseAction(v: unknown): KovaAction | null {
  if (typeof v !== 'object' || v === null) return null;
  const o = v as Record<string, unknown>;
  if (o.type === 'add_task') {
    const title = str(o.title);
    if (!title) return null;
    return {
      type: 'add_task',
      title,
      due: str(o.due),
      notes: str(o.notes),
      durationMin: num(o.durationMin),
      priority: toPriority(typeof o.priority === 'number' ? o.priority : 0),
      list: str(o.list),
      tags: strList(o.tags, 6).map((t) => t.replace(/^#/, '')),
      checklist: strList(o.checklist, 12),
      subtasks: parseSubtasks(o.subtasks, 1),
    };
  }
  if (o.type === 'complete' || o.type === 'complete_task') {
    const ref = str(o.ref);
    if (!ref) return null;
    return { type: 'complete', ref: ref.replace(/[[\]]/g, ''), reason: str(o.reason) };
  }
  if (o.type === 'update' || o.type === 'update_task') {
    const ref = str(o.ref);
    if (!ref) return null;
    const action: UpdateAction = {
      type: 'update',
      ref: ref.replace(/[[\]]/g, ''),
      title: str(o.title),
      priority: typeof o.priority === 'number' ? toPriority(o.priority) : null,
      list: str(o.list),
      tags: strList(o.tags, 6).map((t) => t.replace(/^#/, '')),
      notes: str(o.notes),
      reason: str(o.reason),
    };
    const changesSomething = action.title || action.priority !== null || action.list || action.tags.length > 0 || action.notes;
    return changesSomething ? action : null;
  }
  if (o.type === 'reschedule' || o.type === 'time_block') {
    const ref = str(o.ref);
    if (!ref) return null;
    return { type: 'reschedule', ref: ref.replace(/[[\]]/g, ''), due: str(o.due) ?? str(o.start), durationMin: num(o.durationMin), reason: str(o.reason) };
  }
  return null;
}

/** Splits a reply into display text and actions. Malformed blocks are left visible as text. */
export function extractActions(reply: string): { text: string; actions: KovaAction[] } {
  const actions: KovaAction[] = [];
  const text = reply.replace(FENCE, (block, body: string) => {
    try {
      const parsed: unknown = JSON.parse(body);
      const list = Array.isArray(parsed) ? parsed : typeof parsed === 'object' && parsed !== null ? (parsed as { actions?: unknown }).actions : null;
      if (!Array.isArray(list)) return block;
      for (const item of list.slice(0, 20)) {
        const action = parseAction(item);
        if (action) actions.push(action);
      }
      return '';
    } catch {
      return block;
    }
  });
  return { text: text.trim(), actions };
}

export interface ParsedWhen {
  at: number;
  allDay: boolean;
}

/** "2026-12-19T14:00", "2026-12-19", or natural language ("tomorrow 3pm") → local time. */
export function parseWhen(value: string | null, reference: Date = new Date()): ParsedWhen | null {
  if (!value) return null;
  const iso = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?/.exec(value.trim());
  if (iso) {
    const [, y, mo, d, h, mi] = iso;
    if (h === undefined) return { at: new Date(Number(y), Number(mo) - 1, Number(d)).getTime(), allDay: true };
    return { at: new Date(Number(y), Number(mo) - 1, Number(d), Number(h), Number(mi)).getTime(), allDay: false };
  }
  const parsed = parseTaskInput(`x ${value}`, reference);
  if (parsed.dueAt === null) return null;
  return { at: parsed.dueAt, allDay: parsed.isAllDay };
}

/** Finds the task a short ref points at. */
export async function resolveRef(db: SQLiteDatabase, ref: string): Promise<{ id: string; title: string; dueAt: number | null } | null> {
  const clean = ref.toLowerCase().replace(/[^0-9a-f]/g, '');
  if (clean.length < 6) return null;
  const rows = await db.getAllAsync<{ id: string; title: string; due_at: number | null }>(
    "SELECT id, title, due_at FROM tasks WHERE deleted_at IS NULL AND replace(id, '-', '') LIKE ? LIMIT 2",
    `${clean}%`,
  );
  if (rows.length !== 1) return null;
  return { id: rows[0].id, title: rows[0].title, dueAt: rows[0].due_at };
}

export function countTasks(action: AddTaskAction): number {
  const walk = (s: KovaSubtask[]): number => s.reduce((n, x) => n + 1 + walk(x.subtasks), 0);
  return 1 + walk(action.subtasks);
}

/** Creates the task tree in one transaction. Returns the new parent task id. */
export async function applyAddTask(db: SQLiteDatabase, action: AddTaskAction): Promise<string> {
  const list = action.list ? await findListByName(db, action.list) : null;
  const listId = list?.id ?? getPreference('defaultListId');
  let rootId = '';
  await db.withTransactionAsync(async () => {
    const when = parseWhen(action.due);
    rootId = await createTaskInTransaction(db, {
      title: action.title,
      listId,
      notes: action.notes ?? '',
      priority: action.priority,
      dueAt: when?.at ?? null,
      isAllDay: when?.allDay ?? true,
      durationMin: action.durationMin,
      tags: action.tags,
      checklist: action.checklist,
    });
    const addChildren = async (parentId: string, children: KovaSubtask[]) => {
      for (const child of children) {
        const childWhen = parseWhen(child.due);
        const id = await createTaskInTransaction(db, {
          title: child.title,
          parentId,
          dueAt: childWhen?.at ?? null,
          isAllDay: childWhen?.allDay ?? true,
          checklist: child.checklist,
        });
        await addChildren(id, child.subtasks);
      }
    };
    await addChildren(rootId, action.subtasks);
  });
  return rootId;
}

/** Applies a reschedule / time block. Returns the task id it changed. */
export async function applyReschedule(db: SQLiteDatabase, action: RescheduleAction): Promise<string> {
  const target = await resolveRef(db, action.ref);
  if (!target) throw new Error('Kova referred to a task that no longer exists.');
  const task = await getTask(db, target.id);
  if (!task) throw new Error('That task no longer exists.');
  const when = parseWhen(action.due);
  if (when && !when.allDay && when.at < startOfDay(addDays(new Date(), -1)).getTime()) {
    throw new Error('That time is already in the past.');
  }
  await updateTask(db, target.id, {
    dueAt: when?.at ?? null,
    isAllDay: when?.allDay ?? true,
    durationMin: action.durationMin ?? task.durationMin,
  });
  return target.id;
}

/** Marks a task done (recurring tasks spawn their next occurrence as usual). Returns its id. */
export async function applyComplete(db: SQLiteDatabase, action: CompleteAction): Promise<string> {
  const target = await resolveRef(db, action.ref);
  if (!target) throw new Error('Kova referred to a task that no longer exists.');
  await completeTask(db, target.id);
  return target.id;
}

/** Applies an update: title, priority, list, extra tags, appended notes. Returns the task id. */
export async function applyUpdate(db: SQLiteDatabase, action: UpdateAction): Promise<string> {
  const target = await resolveRef(db, action.ref);
  if (!target) throw new Error('Kova referred to a task that no longer exists.');
  const task = await getTask(db, target.id);
  if (!task) throw new Error('That task no longer exists.');
  const list = action.list ? await findListByName(db, action.list) : null;
  if (action.list && !list) throw new Error(`There is no list called “${action.list}”.`);
  await updateTask(db, task.id, {
    title: action.title ?? undefined,
    priority: action.priority ?? undefined,
    listId: list?.id,
    notes: action.notes ? (task.notes.trim() ? `${task.notes.trim()}\n\n${action.notes}` : action.notes) : undefined,
  });
  for (const tag of action.tags) await addTagToTask(db, task.id, tag);
  return task.id;
}

/** Applies any Kova action. Returns the id of the task it created or changed. */
export async function applyAction(db: SQLiteDatabase, action: KovaAction): Promise<string> {
  switch (action.type) {
    case 'add_task':
      return applyAddTask(db, action);
    case 'reschedule':
      return applyReschedule(db, action);
    case 'complete':
      return applyComplete(db, action);
    case 'update':
      return applyUpdate(db, action);
  }
}
