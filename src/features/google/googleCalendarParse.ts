import type { StoredEventInput } from '@/features/calendar/calendarRepository';

/** The parts of a Google Calendar API event that CanDo uses. */
export interface GoogleEvent {
  id: string;
  status?: string;
  summary?: string;
  description?: string;
  location?: string;
  start?: { date?: string; dateTime?: string };
  end?: { date?: string; dateTime?: string };
}

const localDate = (ymd: string): number => {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(y, m - 1, d).getTime();
};

/**
 * Google events → stored events. Requests use singleEvents=true, so repeats arrive already expanded.
 * All-day events use local midnight (Google's end date is exclusive, so a one-day event has no end here).
 */
export function parseGoogleEvents(items: GoogleEvent[]): StoredEventInput[] {
  const out: StoredEventInput[] = [];
  for (const e of items) {
    if (e.status === 'cancelled' || !e.start) continue;
    let startAt: number;
    let endAt: number | null = null;
    let isAllDay = false;
    if (e.start.date) {
      isAllDay = true;
      startAt = localDate(e.start.date);
      if (e.end?.date) {
        const end = localDate(e.end.date) - 86400000;
        endAt = end > startAt ? end : null;
      }
    } else if (e.start.dateTime) {
      startAt = Date.parse(e.start.dateTime);
      endAt = e.end?.dateTime ? Date.parse(e.end.dateTime) : null;
    } else continue;
    if (Number.isNaN(startAt)) continue;
    out.push({
      uid: e.id,
      title: e.summary?.trim() || '(No title)',
      description: e.description ?? null,
      location: e.location ?? null,
      startAt,
      endAt: endAt !== null && !Number.isNaN(endAt) ? endAt : null,
      isAllDay,
      rrule: null,
    });
  }
  return out;
}
