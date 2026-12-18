import { addDays, startOfDay } from 'date-fns';

import type { TaskListItem } from '@/features/tasks/types';

import type { CalendarEvent } from './calendarRepository';

/** One thing to draw on the calendar: a CanDo task or an event from a subscribed feed. */
export type CalendarEntry =
  | { kind: 'task'; id: string; title: string; start: number; end: number; allDay: boolean; color: string | null; task: TaskListItem }
  | { kind: 'event'; id: string; title: string; start: number; end: number; allDay: boolean; color: string | null; event: CalendarEvent };

const DEFAULT_TIMED_MIN = 30;

export function taskEntry(task: TaskListItem): CalendarEntry | null {
  const due = task.dueAt ?? task.startAt;
  if (due === null) return null;
  if (task.isAllDay) {
    const start = startOfDay(task.startAt ?? due).getTime();
    return { kind: 'task', id: task.id, title: task.title, start, end: addDays(startOfDay(due), 1).getTime(), allDay: true, color: task.listColor, task };
  }
  const start = task.startAt !== null && task.startAt < due ? task.startAt : due;
  const end = task.startAt !== null && task.startAt < due ? due : due + (task.durationMin ?? DEFAULT_TIMED_MIN) * 60000;
  return { kind: 'task', id: task.id, title: task.title, start, end, allDay: false, color: task.listColor, task };
}

export function eventEntry(event: CalendarEvent): CalendarEntry {
  const end = event.endAt ?? (event.isAllDay ? addDays(startOfDay(event.startAt), 1).getTime() : event.startAt + 3600000);
  return { kind: 'event', id: event.id, title: event.title, start: event.startAt, end: Math.max(end, event.startAt + 60000), allDay: event.isAllDay, color: event.color, event };
}

export function buildEntries(tasks: TaskListItem[], events: CalendarEvent[]): CalendarEntry[] {
  const out: CalendarEntry[] = [];
  for (const t of tasks) {
    const e = taskEntry(t);
    if (e) out.push(e);
  }
  for (const ev of events) out.push(eventEntry(ev));
  return out.sort((a, b) => (a.allDay === b.allDay ? a.start - b.start : a.allDay ? -1 : 1));
}

/** Entries touching the local day that starts at `dayStart`. */
export function entriesForDay(entries: CalendarEntry[], dayStart: number): CalendarEntry[] {
  const dayEnd = addDays(new Date(dayStart), 1).getTime();
  return entries.filter((e) => e.start < dayEnd && e.end > dayStart);
}

export interface PlacedEntry {
  entry: CalendarEntry;
  /** Minutes from the day's start, clamped to the day. */
  top: number;
  height: number;
  lane: number;
  lanes: number;
}

/** Lays out timed entries of one day into side-by-side lanes where they overlap. */
export function layoutDay(entries: CalendarEntry[], dayStart: number): PlacedEntry[] {
  const timed = entries.filter((e) => !e.allDay).sort((a, b) => a.start - b.start || b.end - a.end);
  const placed: PlacedEntry[] = [];
  let cluster: PlacedEntry[] = [];
  let clusterEnd = -Infinity;
  const laneEnds: number[] = [];
  const flush = () => {
    const lanes = Math.max(1, ...cluster.map((p) => p.lane + 1));
    for (const p of cluster) p.lanes = lanes;
    placed.push(...cluster);
    cluster = [];
    laneEnds.length = 0;
  };
  for (const entry of timed) {
    const top = Math.max(0, (entry.start - dayStart) / 60000);
    const bottom = Math.min(24 * 60, (entry.end - dayStart) / 60000);
    if (entry.start >= clusterEnd && cluster.length > 0) flush();
    let lane = laneEnds.findIndex((end) => end <= entry.start);
    if (lane < 0) {
      lane = laneEnds.length;
      laneEnds.push(entry.end);
    } else laneEnds[lane] = entry.end;
    cluster.push({ entry, top, height: Math.max(20, bottom - top), lane, lanes: 1 });
    clusterEnd = Math.max(clusterEnd, entry.end);
  }
  if (cluster.length > 0) flush();
  return placed;
}
