export const PRIORITIES = [0, 1, 2, 3] as const;
export type Priority = (typeof PRIORITIES)[number];

export const PRIORITY_LABELS: Record<Priority, string> = {
  0: 'None',
  1: 'Low',
  2: 'Medium',
  3: 'High',
};

export const TASK_STATUS = { open: 0, done: 1, wontDo: 2 } as const;
export type TaskStatus = (typeof TASK_STATUS)[keyof typeof TASK_STATUS];

/** Raw `tasks` row as stored in SQLite. */
export interface TaskRow {
  id: string;
  list_id: string;
  parent_id: string | null;
  section_id: string | null;
  title: string;
  notes: string;
  priority: number;
  status: number;
  start_at: number | null;
  due_at: number | null;
  is_all_day: number;
  duration_min: number | null;
  rrule: string | null;
  recurrence_parent_id: string | null;
  estimated_pomodoros: number;
  actual_pomodoros: number;
  actual_focus_sec: number;
  sort_order: number;
  completed_at: number | null;
  created_at: number;
  updated_at: number;
  deleted_at: number | null;
}

/** Row plus aggregates selected by list queries. */
export interface TaskListRow extends TaskRow {
  tag_names: string | null;
  tag_colors: string | null;
  child_count: number;
  child_done_count: number;
  checklist_count: number;
  checklist_done_count: number;
  list_name: string;
  list_color: string | null;
}

export interface Tag {
  id: string;
  name: string;
  color: string | null;
}

/** A tag with its notes and usage, for the Tags section and tag pages. */
export interface TagDetail extends Tag {
  description: string;
  /** Open (not done, not deleted) tasks with this tag. */
  openCount: number;
}

export interface Task {
  id: string;
  listId: string;
  parentId: string | null;
  sectionId: string | null;
  title: string;
  notes: string;
  priority: Priority;
  status: TaskStatus;
  startAt: number | null;
  dueAt: number | null;
  isAllDay: boolean;
  durationMin: number | null;
  rrule: string | null;
  estimatedPomodoros: number;
  actualPomodoros: number;
  actualFocusSec: number;
  sortOrder: number;
  completedAt: number | null;
  createdAt: number;
  updatedAt: number;
  deletedAt: number | null;
}

export interface TaskListItem extends Task {
  tags: Tag[];
  childCount: number;
  childDoneCount: number;
  checklistCount: number;
  checklistDoneCount: number;
  listName: string;
  listColor: string | null;
}

export interface ChecklistItem {
  id: string;
  taskId: string;
  title: string;
  isDone: boolean;
  sortOrder: number;
  completedAt: number | null;
}

export interface Comment {
  id: string;
  taskId: string;
  body: string;
  createdAt: number;
}

export interface ActivityEntry {
  id: string;
  entityType: string;
  entityId: string;
  action: string;
  payload: Record<string, unknown> | null;
  createdAt: number;
}

/** Fields accepted when creating a task. Everything but title is optional. */
export interface NewTaskInput {
  title: string;
  listId?: string;
  parentId?: string | null;
  notes?: string;
  priority?: Priority;
  startAt?: number | null;
  dueAt?: number | null;
  isAllDay?: boolean;
  durationMin?: number | null;
  rrule?: string | null;
  estimatedPomodoros?: number;
  tags?: string[];
  checklist?: string[];
}

/** Editable task fields. */
export type TaskPatch = Partial<
  Pick<
    Task,
    | 'title'
    | 'notes'
    | 'priority'
    | 'startAt'
    | 'dueAt'
    | 'isAllDay'
    | 'durationMin'
    | 'rrule'
    | 'estimatedPomodoros'
    | 'listId'
    | 'parentId'
    | 'sectionId'
    | 'sortOrder'
  >
>;

export function toPriority(value: number): Priority {
  return value >= 3 ? 3 : value <= 0 ? 0 : (Math.round(value) as Priority);
}

export function toStatus(value: number): TaskStatus {
  return value === 1 ? 1 : value === 2 ? 2 : 0;
}

export function mapTaskRow(row: TaskRow): Task {
  return {
    id: row.id,
    listId: row.list_id,
    parentId: row.parent_id,
    sectionId: row.section_id,
    title: row.title,
    notes: row.notes,
    priority: toPriority(row.priority),
    status: toStatus(row.status),
    startAt: row.start_at,
    dueAt: row.due_at,
    isAllDay: row.is_all_day === 1,
    durationMin: row.duration_min,
    rrule: row.rrule,
    estimatedPomodoros: row.estimated_pomodoros,
    actualPomodoros: row.actual_pomodoros,
    actualFocusSec: row.actual_focus_sec,
    sortOrder: row.sort_order,
    completedAt: row.completed_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    deletedAt: row.deleted_at,
  };
}

const TAG_SEPARATOR = '\u001f';
export const SQL_TAG_SEPARATOR = TAG_SEPARATOR;

export function mapTaskListRow(row: TaskListRow): TaskListItem {
  const names = row.tag_names ? row.tag_names.split(TAG_SEPARATOR) : [];
  const colors = row.tag_colors ? row.tag_colors.split(TAG_SEPARATOR) : [];
  return {
    ...mapTaskRow(row),
    tags: names.map((name, i) => ({ id: name, name, color: colors[i] ? colors[i] : null })),
    childCount: row.child_count,
    childDoneCount: row.child_done_count,
    checklistCount: row.checklist_count,
    checklistDoneCount: row.checklist_done_count,
    listName: row.list_name,
    listColor: row.list_color,
  };
}
