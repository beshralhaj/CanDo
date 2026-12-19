import type { SQLiteDatabase } from '@/db/database';
import { addSubscription, deleteSubscription, eventWindow, getSubscriptions, registerFeedProvider, storeEvents } from '@/features/calendar/calendarRepository';

import { googleFetch } from './googleAuth';
import { parseGoogleEvents, type GoogleEvent } from './googleCalendarParse';

/** Google calendars are stored as calendar subscriptions with this address prefix, so every calendar view shows them. */
export const GOOGLE_PREFIX = 'google://calendar/';
const API = 'https://www.googleapis.com/calendar/v3';

export interface GoogleCalendarInfo {
  id: string;
  name: string;
  color: string | null;
  primary: boolean;
}

export async function listGoogleCalendars(): Promise<GoogleCalendarInfo[]> {
  const res = await googleFetch(`${API}/users/me/calendarList?minAccessRole=reader&maxResults=250`);
  const body = (await res.json()) as { items?: { id: string; summary?: string; summaryOverride?: string; backgroundColor?: string; primary?: boolean }[] };
  return (body.items ?? []).map((c) => ({
    id: c.id,
    name: c.summaryOverride ?? c.summary ?? c.id,
    color: c.backgroundColor ?? null,
    primary: c.primary === true,
  }));
}

async function fetchEvents(calendarId: string): Promise<GoogleEvent[]> {
  const { from, to } = eventWindow();
  const items: GoogleEvent[] = [];
  let pageToken: string | undefined;
  do {
    const q = new URLSearchParams({
      singleEvents: 'true',
      orderBy: 'startTime',
      maxResults: '2500',
      timeMin: new Date(from).toISOString(),
      timeMax: new Date(to).toISOString(),
    });
    if (pageToken) q.set('pageToken', pageToken);
    const res = await googleFetch(`${API}/calendars/${encodeURIComponent(calendarId)}/events?${q.toString()}`);
    const body = (await res.json()) as { items?: GoogleEvent[]; nextPageToken?: string };
    items.push(...(body.items ?? []));
    pageToken = body.nextPageToken;
  } while (pageToken && items.length < 10000);
  return items;
}

registerFeedProvider(GOOGLE_PREFIX, async (db, subscriptionId, url) => {
  const calendarId = decodeURIComponent(url.slice(GOOGLE_PREFIX.length));
  return storeEvents(db, subscriptionId, parseGoogleEvents(await fetchEvents(calendarId)), null, null);
});

/** Shows (adds) or hides (removes) one Google calendar. */
export async function setGoogleCalendarShown(db: SQLiteDatabase, cal: GoogleCalendarInfo, shown: boolean): Promise<void> {
  const url = GOOGLE_PREFIX + encodeURIComponent(cal.id);
  const existing = (await getSubscriptions(db)).find((s) => s.url === url);
  if (shown && !existing) await addSubscription(db, { name: cal.name, url, color: cal.color ?? '#4285F4' });
  if (!shown && existing) await deleteSubscription(db, existing.id);
}

/** Removes every Google calendar (used when signing out). */
export async function removeGoogleCalendars(db: SQLiteDatabase): Promise<void> {
  for (const s of await getSubscriptions(db)) if (s.url.startsWith(GOOGLE_PREFIX)) await deleteSubscription(db, s.id);
}
