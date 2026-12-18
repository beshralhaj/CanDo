import { differenceInCalendarDays, format, isSameYear, startOfDay } from 'date-fns';

export interface DueLabel {
  label: string;
  overdue: boolean;
  isToday: boolean;
}

/** "Today", "Tomorrow 5:00 PM", "Mon", "Dec 22", "Yesterday" … relative to `reference`. */
export function formatDue(dueAt: number | null, isAllDay: boolean, reference: Date = new Date()): DueLabel | null {
  if (dueAt === null) return null;
  const due = new Date(dueAt);
  const days = differenceInCalendarDays(startOfDay(due), startOfDay(reference));
  let day: string;
  if (days === 0) day = 'Today';
  else if (days === 1) day = 'Tomorrow';
  else if (days === -1) day = 'Yesterday';
  else if (days > 1 && days < 7) day = format(due, 'EEE');
  else day = isSameYear(due, reference) ? format(due, 'MMM d') : format(due, 'MMM d, yyyy');
  const time = isAllDay ? '' : ` ${format(due, 'h:mm a')}`;
  const overdue = isAllDay ? days < 0 : dueAt < reference.getTime();
  return { label: `${day}${time}`, overdue, isToday: days === 0 };
}

export function formatTimestamp(ms: number): string {
  return format(new Date(ms), 'MMM d, yyyy · h:mm a');
}

export function formatDuration(minutes: number | null): string | null {
  if (minutes === null || minutes <= 0) return null;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${m}m`;
  return m === 0 ? `${h}h` : `${h}h ${m}m`;
}
