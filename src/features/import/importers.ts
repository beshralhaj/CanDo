import type { Priority } from '@/features/tasks/types';
import { parseTaskInput } from '@/features/tasks/nlp/parseTaskInput';

import { csvRecords, parseCsv } from './csv';

/**
 * Parsers for exports from other apps. Pure functions (no database) so they're testable in Node.
 * Formats:
 * - Todoist: project CSV ("Export as template") — TYPE, CONTENT, DESCRIPTION, PRIORITY (1 = highest), INDENT, DATE.
 * - TickTick: Settings → Backup CSV — a few preamble lines, then "Folder Name", "List Name", "Title", "Tags",
 *   "Content", "Is Check list", "Start Date", "Due Date", "Repeat", "Priority" (0/1/3/5), "Status" (1/2 = done),
 *   "Completed Time", "Is All Day", "taskId", "parentId".
 * - Notion: database CSV export — user-named columns, matched by common names (Name, Status, Due, Tags, Priority…).
 * - Markdown: "- [ ] task" / "- [x] done" checklists (Notion page exports, Obsidian, plain notes).
 */
export type ImportSource = 'todoist' | 'ticktick' | 'notion' | 'markdown';

export interface ImportedTask {
  title: string;
  notes: string;
  list: string | null;
  folder: string | null;
  dueAt: number | null;
  startAt: number | null;
  isAllDay: boolean;
  rrule: string | null;
  priority: Priority;
  tags: string[];
  done: boolean;
  completedAt: number | null;
  checklist: string[];
  children: ImportedTask[];
}

export interface ImportPreview {
  source: ImportSource;
  tasks: ImportedTask[];
  /** Lines or rows that couldn't be read. */
  skipped: number;
}

const blank = (title: string, list: string | null): ImportedTask => ({
  title,
  notes: '',
  list,
  folder: null,
  dueAt: null,
  startAt: null,
  isAllDay: true,
  rrule: null,
  priority: 0,
  tags: [],
  done: false,
  completedAt: null,
  checklist: [],
  children: [],
});

/** Natural-language or ISO date text → due time / all-day / repeat (reuses the quick-add parser). */
function parseDateText(text: string, reference: Date): { dueAt: number | null; isAllDay: boolean; rrule: string | null } {
  const value = text.trim();
  if (!value) return { dueAt: null, isAllDay: true, rrule: null };
  const iso = parseIsoish(value);
  if (iso) return { ...iso, rrule: null };
  const parsed = parseTaskInput(`x ${value}`, reference);
  return { dueAt: parsed.dueAt, isAllDay: parsed.isAllDay, rrule: parsed.rrule };
}

/** "2026-12-20", "2026-12-20T10:00:00+0000", "2026-12-20 10:00", "December 20, 2026 10:00 AM" (Notion). */
function parseIsoish(value: string): { dueAt: number; isAllDay: boolean } | null {
  const first = value.split(/\s+→\s+/)[0].trim(); // Notion date ranges: "start → end"
  const iso = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?(Z|[+-]\d{2}:?\d{2})?)?$/.exec(first);
  if (iso) {
    const [, y, mo, d, h, mi, sec, zone] = iso;
    if (h === undefined) return { dueAt: new Date(Number(y), Number(mo) - 1, Number(d)).getTime(), isAllDay: true };
    if (zone) {
      const norm = zone === 'Z' ? 'Z' : `${zone.slice(0, 3)}:${zone.slice(-2)}`;
      const ms = Date.parse(`${y}-${mo}-${d}T${h}:${mi}:${sec ?? '00'}${norm}`);
      return Number.isNaN(ms) ? null : { dueAt: ms, isAllDay: false };
    }
    return { dueAt: new Date(Number(y), Number(mo) - 1, Number(d), Number(h), Number(mi)).getTime(), isAllDay: false };
  }
  const notion = /^([A-Z][a-z]+) (\d{1,2}), (\d{4})(?: (\d{1,2}):(\d{2}) ?(AM|PM)?)?(?: \(.+\))?$/.exec(first);
  if (notion) {
    const [, monthName, d, y, h, mi, ampm] = notion;
    const month = MONTHS.indexOf(monthName.slice(0, 3).toLowerCase());
    if (month < 0) return null;
    if (h === undefined) return { dueAt: new Date(Number(y), month, Number(d)).getTime(), isAllDay: true };
    let hour = Number(h) % 12;
    if (ampm === 'PM') hour += 12;
    if (!ampm) hour = Number(h);
    return { dueAt: new Date(Number(y), month, Number(d), hour, Number(mi)).getTime(), isAllDay: false };
  }
  return null;
}
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

const splitTags = (v: string) =>
  v
    .split(/[,;]/)
    .map((t) => t.trim().replace(/^#/, ''))
    .filter(Boolean);

// ───────────── Todoist ─────────────

export function parseTodoistCsv(text: string, projectName: string | null, reference: Date = new Date()): ImportPreview {
  const records = csvRecords(parseCsv(text));
  const roots: ImportedTask[] = [];
  const stack: { indent: number; task: ImportedTask }[] = [];
  let section: string | null = null;
  let skipped = 0;
  let last: ImportedTask | null = null;
  for (const r of records) {
    const type = (r.TYPE ?? '').toLowerCase();
    const content = r.CONTENT ?? '';
    if (type === 'section') {
      section = content || null;
      stack.length = 0;
      continue;
    }
    if (type === 'note') {
      if (last && content) last.notes = last.notes ? `${last.notes}\n\n${content}` : content;
      continue;
    }
    if (type !== 'task' || !content) {
      if (type) skipped += 1;
      continue;
    }
    // Todoist titles carry inline labels like "Buy milk @errands".
    const labels = [...content.matchAll(/(?:^|\s)@([\p{L}\p{N}_-]+)/gu)].map((m) => m[1]);
    const title = content.replace(/(?:^|\s)@[\p{L}\p{N}_-]+/gu, '').trim() || content;
    const task = blank(title, projectName);
    task.notes = r.DESCRIPTION ?? '';
    task.tags = section ? [...labels, section] : labels;
    const p = Number(r.PRIORITY);
    task.priority = p === 1 ? 3 : p === 2 ? 2 : p === 3 ? 1 : 0;
    Object.assign(task, parseDateText(r.DATE ?? '', reference));
    const indent = Math.max(1, Number(r.INDENT) || 1);
    while (stack.length > 0 && stack[stack.length - 1].indent >= indent) stack.pop();
    const parent = stack[stack.length - 1];
    if (parent) parent.task.children.push(task);
    else roots.push(task);
    stack.push({ indent, task });
    last = task;
  }
  return { source: 'todoist', tasks: roots, skipped };
}

// ───────────── TickTick ─────────────

export function isTickTickCsv(rows: string[][]): number {
  return rows.findIndex((r) => r.includes('Title') && r.includes('List Name'));
}

export function parseTickTickCsv(text: string): ImportPreview {
  const rows = parseCsv(text);
  const headerIndex = isTickTickCsv(rows);
  if (headerIndex < 0) return { source: 'ticktick', tasks: [], skipped: rows.length };
  const records = csvRecords(rows, headerIndex);
  const byId = new Map<string, ImportedTask>();
  const parentOf = new Map<string, string>();
  const order: string[] = [];
  let skipped = 0;
  records.forEach((r, i) => {
    const title = r.Title;
    if (!title) {
      skipped += 1;
      return;
    }
    const task = blank(title, r['List Name'] || null);
    task.folder = r['Folder Name'] || null;
    task.tags = splitTags(r.Tags ?? '');
    const content = (r.Content ?? '').replace(/\r/g, '\n');
    if ((r['Is Check list'] ?? '').toUpperCase() === 'Y') {
      // Checklist items are "▫item" (open) / "▪item" (done), one per line.
      task.checklist = content
        .split('\n')
        .map((l) => l.replace(/^[▫▪]\s*/, '').trim())
        .filter(Boolean);
    } else task.notes = content;
    const allDay = (r['Is All Day'] ?? '').toLowerCase() === 'true';
    const due = parseIsoish(r['Due Date'] ?? '');
    const start = parseIsoish(r['Start Date'] ?? '');
    task.dueAt = due?.dueAt ?? start?.dueAt ?? null;
    task.startAt = due && start && start.dueAt < due.dueAt ? start.dueAt : null;
    task.isAllDay = task.dueAt === null || allDay || (due?.isAllDay ?? start?.isAllDay ?? true);
    if (task.isAllDay && task.dueAt !== null) task.dueAt = new Date(new Date(task.dueAt).setHours(0, 0, 0, 0)).getTime();
    const repeat = (r.Repeat ?? '').split('\n')[0].trim();
    task.rrule = repeat ? repeat.replace(/^RRULE:/i, '') : null;
    const pr = Number(r.Priority);
    task.priority = pr >= 5 ? 3 : pr >= 3 ? 2 : pr >= 1 ? 1 : 0;
    task.done = r.Status === '1' || r.Status === '2';
    task.completedAt = task.done ? (parseIsoish(r['Completed Time'] ?? '')?.dueAt ?? null) : null;
    const id = r.taskId || `row-${i}`;
    byId.set(id, task);
    order.push(id);
    if (r.parentId) parentOf.set(id, r.parentId);
  });
  const roots: ImportedTask[] = [];
  for (const id of order) {
    const task = byId.get(id);
    if (!task) continue;
    const parent = parentOf.get(id);
    const parentTask = parent ? byId.get(parent) : undefined;
    if (parentTask && parentTask !== task) parentTask.children.push(task);
    else roots.push(task);
  }
  return { source: 'ticktick', tasks: roots, skipped };
}

// ───────────── Notion ─────────────

const pick = (r: Record<string, string>, names: string[]): string | undefined => {
  const keys = Object.keys(r);
  for (const n of names) {
    const k = keys.find((key) => key.toLowerCase().replace(/[^a-z]/g, '') === n);
    if (k !== undefined && r[k] !== '') return r[k];
  }
  return undefined;
};

export function parseNotionCsv(text: string, databaseName: string | null, reference: Date = new Date()): ImportPreview {
  const rows = parseCsv(text);
  const records = csvRecords(rows);
  const titleKey = rows[0]?.[0]?.replace(/^\uFEFF/, '').trim();
  let skipped = 0;
  const tasks: ImportedTask[] = [];
  for (const r of records) {
    const title = pick(r, ['name', 'title', 'task', 'todo', 'tasks']) ?? (titleKey ? r[titleKey] : undefined);
    if (!title) {
      skipped += 1;
      continue;
    }
    const task = blank(title, databaseName);
    const status = (pick(r, ['status', 'done', 'completed', 'complete', 'checkbox', 'state']) ?? '').toLowerCase();
    task.done = ['yes', 'true', 'done', 'complete', 'completed', 'finished', '✅'].includes(status);
    const date = pick(r, ['due', 'duedate', 'deadline', 'date', 'when', 'scheduled', 'dodate']);
    if (date) Object.assign(task, parseDateText(date, reference));
    const prio = (pick(r, ['priority', 'importance', 'urgency']) ?? '').toLowerCase();
    task.priority = /high|urgent|p1|critical/.test(prio) ? 3 : /med|normal|p2/.test(prio) ? 2 : /low|p3/.test(prio) ? 1 : 0;
    task.tags = splitTags(pick(r, ['tags', 'tag', 'labels', 'label', 'category', 'categories', 'type', 'area', 'project']) ?? '');
    task.notes = pick(r, ['notes', 'note', 'description', 'details', 'summary', 'comments']) ?? '';
    tasks.push(task);
  }
  return { source: 'notion', tasks, skipped };
}

// ───────────── Markdown checklists ─────────────

export function parseMarkdownTasks(text: string, listName: string | null, reference: Date = new Date()): ImportPreview {
  const tasks: ImportedTask[] = [];
  const stack: { indent: number; task: ImportedTask }[] = [];
  let heading: string | null = null;
  for (const raw of text.split(/\r?\n/)) {
    const h = /^#{1,6}\s+(.+)$/.exec(raw);
    if (h) {
      heading = h[1].trim();
      stack.length = 0;
      continue;
    }
    const m = /^(\s*)[-*+]\s+\[( |x|X)\]\s+(.+)$/.exec(raw);
    if (!m) continue;
    const indent = m[1].replace(/\t/g, '  ').length;
    const parsed = parseTaskInput(m[3], reference);
    const task = blank(parsed.title || m[3].trim(), listName);
    task.done = m[2].toLowerCase() === 'x';
    task.dueAt = parsed.dueAt;
    task.isAllDay = parsed.isAllDay;
    task.rrule = parsed.rrule;
    task.priority = parsed.priority ?? 0;
    task.tags = heading ? [...parsed.tags, heading] : parsed.tags;
    while (stack.length > 0 && stack[stack.length - 1].indent >= indent) stack.pop();
    const parent = stack[stack.length - 1];
    if (parent) parent.task.children.push(task);
    else tasks.push(task);
    stack.push({ indent, task });
  }
  return { source: 'markdown', tasks, skipped: 0 };
}

// ───────────── Detection ─────────────

/** Guesses the format of one exported file and parses it. `fileName` names the list (Todoist project, Notion database). */
export function parseExportFile(fileName: string, text: string, reference: Date = new Date()): ImportPreview | null {
  const base = fileName.replace(/^.*[\\/]/, '').replace(/\.(csv|md|markdown|txt)$/i, '');
  // Notion appends a 32-hex id to exported names: "Tasks 1a2b…".
  const name =
    base
      .replace(/_all$/i, '')
      .replace(/\s+[0-9a-f]{32}$/i, '')
      .trim() || null;
  if (/\.(md|markdown|txt)$/i.test(fileName)) {
    const md = parseMarkdownTasks(text, name, reference);
    return md.tasks.length > 0 ? md : null;
  }
  const rows = parseCsv(text);
  if (rows.length === 0) return null;
  if (isTickTickCsv(rows) >= 0) return parseTickTickCsv(text);
  const header = rows[0].map((h) =>
    h
      .replace(/^\uFEFF/, '')
      .trim()
      .toUpperCase(),
  );
  if (header.includes('TYPE') && header.includes('CONTENT')) return parseTodoistCsv(text, name, reference);
  return parseNotionCsv(text, name, reference);
}

// ───────────── Whole exports ─────────────

export const READABLE = /\.(csv|md|markdown|txt)$/i;

/** Parses every readable file in a picked export (.csv / .md, or a .zip of them, as Todoist and Notion produce). */
export function readExport(entries: { name: string; text: string }[]): { sources: ImportSource[]; tasks: ImportedTask[]; files: number; skipped: number } {
  const tasks: ImportedTask[] = [];
  const sources = new Set<ImportSource>();
  let files = 0;
  let skipped = 0;
  for (const entry of entries) {
    if (!READABLE.test(entry.name) || /(^|\/)(__MACOSX|\.)/.test(entry.name)) continue;
    const preview = parseExportFile(entry.name, entry.text);
    if (!preview || preview.tasks.length === 0) continue;
    files += 1;
    skipped += preview.skipped;
    sources.add(preview.source);
    tasks.push(...preview.tasks);
  }
  return { sources: [...sources], tasks, files, skipped };
}

export function countImported(tasks: ImportedTask[]): number {
  return tasks.reduce((n, t) => n + 1 + countImported(t.children), 0);
}
