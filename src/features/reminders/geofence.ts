import * as Location from 'expo-location';
import Storage from 'expo-sqlite/kv-store';
import { Platform } from 'react-native';

import type { SQLiteDatabase } from '@/db/database';

import { distanceM } from './geo';
import { isExpoGo, presentNow } from './notifications';
import { getActivePlaceReminders, getPlaceReminder, type ActivePlaceReminder, type GeofenceEvent } from './reminderRepository';

/**
 * Location ("place") reminders.
 *
 * - APK / dev build: real OS geofencing via `Location.startGeofencingAsync` — fires in the
 *   background, even when CanDo is closed (needs "Allow all the time" location access).
 * - Expo Go (no background location): places are checked whenever CanDo comes to the
 *   foreground, using the current position. Arrive/leave transitions are tracked in kv-store.
 */
export const GEOFENCE_TASK = 'cando-geofence';

/** Don't repeat the same place alert more often than this. */
const COOLDOWN_MS = 30 * 60 * 1000;
const insideKey = (id: string) => `geo.inside.${id}`;
const firedKey = (id: string) => `geo.fired.${id}`;

export const backgroundGeofencingSupported = !isExpoGo && Platform.OS !== 'web';

/** Registers the OS geofences to match the database (APK only; a no-op in Expo Go). */
export async function syncGeofences(db: SQLiteDatabase): Promise<void> {
  if (!backgroundGeofencingSupported) return;
  try {
    const places = await getActivePlaceReminders(db);
    const started = await Location.hasStartedGeofencingAsync(GEOFENCE_TASK);
    if (places.length === 0) {
      if (started) await Location.stopGeofencingAsync(GEOFENCE_TASK);
      return;
    }
    const bg = await Location.getBackgroundPermissionsAsync();
    if (!bg.granted) return;
    await Location.startGeofencingAsync(
      GEOFENCE_TASK,
      places.map((p) => ({
        identifier: p.id,
        latitude: p.latitude,
        longitude: p.longitude,
        radius: p.radiusM,
        notifyOnEnter: p.event === 'enter',
        notifyOnExit: p.event === 'exit',
      })),
    );
  } catch {
    // Location services off or permission revoked — the foreground check still works.
  }
}

/** Called by the background geofence task with the region that changed. */
export async function handleGeofenceEvent(db: SQLiteDatabase, reminderId: string, event: GeofenceEvent): Promise<void> {
  const place = await getPlaceReminder(db, reminderId);
  if (!place || place.event !== event) return;
  Storage.setItemSync(insideKey(place.id), event === 'enter' ? '1' : '0');
  await fire(place);
}

/**
 * Foreground fallback (and Expo Go's only mode): compares the current position with every
 * active place and fires on an arrive / leave transition since the last check.
 */
export async function checkPlacesNow(db: SQLiteDatabase): Promise<void> {
  try {
    const places = await getActivePlaceReminders(db);
    if (places.length === 0) return;
    const perm = await Location.getForegroundPermissionsAsync();
    if (!perm.granted) return;
    const pos =
      (await Location.getLastKnownPositionAsync({ maxAge: 5 * 60 * 1000 })) ??
      (await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }));
    for (const p of places) {
      const inside = distanceM(pos.coords, p) <= p.radiusM;
      const before = Storage.getItemSync(insideKey(p.id));
      Storage.setItemSync(insideKey(p.id), inside ? '1' : '0');
      if (before === null) {
        // First check after creating the reminder: "arrive" fires only if we're already there.
        if (inside && p.event === 'enter') await fire(p);
        continue;
      }
      const wasInside = before === '1';
      if ((p.event === 'enter' && inside && !wasInside) || (p.event === 'exit' && !inside && wasInside)) await fire(p);
    }
  } catch {
    // No fix available — try again next time the app opens.
  }
}

async function fire(place: ActivePlaceReminder): Promise<void> {
  const last = Number(Storage.getItemSync(firedKey(place.id)) ?? 0);
  const nowMs = Date.now();
  if (nowMs - last < COOLDOWN_MS) return;
  Storage.setItemSync(firedKey(place.id), String(nowMs));
  await presentNow({
    title: place.title,
    body: place.event === 'enter' ? `You're at ${place.placeName}` : `You left ${place.placeName}`,
    kind: 'reminder',
    url: `/task/${place.taskId}`,
    taskId: place.taskId,
  });
}

export interface PlaceResult {
  latitude: number;
  longitude: number;
  name: string;
}

/** Foreground permission + current position, with a readable place name. */
export async function currentPlace(): Promise<PlaceResult | { error: string }> {
  try {
    const perm = await Location.requestForegroundPermissionsAsync();
    if (!perm.granted) return { error: 'Location permission is off. Allow it in system settings to use place reminders.' };
    if (!(await Location.hasServicesEnabledAsync())) return { error: 'Turn on location services and try again.' };
    const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
    return { latitude: pos.coords.latitude, longitude: pos.coords.longitude, name: await placeName(pos.coords) };
  } catch {
    return { error: 'Could not get your location. Try again outdoors or near a window.' };
  }
}

/** Address search using the platform geocoder (no API key). */
export async function searchPlace(query: string): Promise<PlaceResult | { error: string }> {
  const q = query.trim();
  if (!q) return { error: 'Type an address or place name.' };
  try {
    const perm = await Location.requestForegroundPermissionsAsync();
    if (!perm.granted) return { error: 'Location permission is needed to look up addresses.' };
    const [hit] = await Location.geocodeAsync(q);
    if (!hit) return { error: `No place found for “${q}”.` };
    return { latitude: hit.latitude, longitude: hit.longitude, name: q };
  } catch {
    return { error: 'Address lookup is unavailable right now. Try “Use current location”.' };
  }
}

async function placeName(coords: { latitude: number; longitude: number }): Promise<string> {
  try {
    const [a] = await Location.reverseGeocodeAsync(coords);
    if (!a) return 'Current location';
    return (
      [a.name && a.name !== a.streetNumber ? a.name : [a.streetNumber, a.street].filter(Boolean).join(' '), a.city].filter(Boolean).join(', ') ||
      'Current location'
    );
  } catch {
    return 'Current location';
  }
}

/**
 * Asks for "Allow all the time" so geofences fire with CanDo closed. APK only; returns false
 * (and the foreground check is used) when refused or unsupported.
 */
export async function requestBackgroundLocation(): Promise<boolean> {
  if (!backgroundGeofencingSupported) return false;
  try {
    const bg = await Location.requestBackgroundPermissionsAsync();
    return bg.granted;
  } catch {
    return false;
  }
}
