import type { SQLiteDatabase } from '@/db/database';
import { getPreference } from '@/db/preferences';
import { googleAccount } from '@/features/google/googleAuth';
import { invalidateData } from '@/stores/dataStore';

import { syncNow } from './driveSync';
import { pendingChangeCount } from './outbox';

const MIN_GAP_MS = 2 * 60_000;

/**
 * Background sync, quietly: on launch / return to the app (`pull`: at most every 2 minutes) and after local
 * edits (only when there's something to send). Errors are ignored here; Settings → Google shows them on "Sync now".
 */
export async function autoSync(db: SQLiteDatabase, pull: boolean): Promise<void> {
  if (!getPreference('googleSync') || !googleAccount()) return;
  try {
    if (pull ? Date.now() - getPreference('lastSyncAt') < MIN_GAP_MS : (await pendingChangeCount(db)) === 0) return;
    const r = await syncNow(db);
    if (r.added + r.updated + r.deleted > 0) invalidateData();
  } catch {
    // offline, signed out elsewhere, etc. — the next trigger tries again
  }
}
