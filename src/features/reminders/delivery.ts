import { now, type SQLiteDatabase } from '@/db/database';

import { isValidWebhookUrl, reminderFireTime, type ReminderSpec } from './reminderRepository';

/**
 * Webhook reminders. CanDo has no server, so the phone itself POSTs to the URL the user chose
 * (ntfy, Home Assistant, IFTTT / Zapier / Make — which can forward to email — Discord, Slack…).
 * Due reminders are sent while the app is open (every minute) and, in the APK, by a periodic
 * background task (Android runs it about every 15 minutes, so webhooks can arrive late).
 */
const SEND_TIMEOUT_MS = 10_000;
/** Reminders more than a day overdue are marked sent without posting (avoids a burst after a long time offline). */
const STALE_MS = 24 * 3600 * 1000;

let sending = false;

interface DueRow {
  id: string;
  trigger_type: 'absolute' | 'relative';
  fire_at: number | null;
  offset_min: number | null;
  channel_target: string | null;
  last_sent_at: number | null;
  task_id: string;
  title: string;
  due_at: number | null;
  is_all_day: number;
  checklist_title: string | null;
}

export interface WebhookPayload {
  /** Discord uses `content`, Slack uses `text`; generic receivers read the structured fields. */
  content: string;
  text: string;
  title: string;
  message: string;
  app: 'CanDo';
  taskId: string;
  dueAt: string | null;
  firedAt: string;
}

export function buildWebhookPayload(
  row: { task_id: string; title: string; checklist_title: string | null; due_at: number | null },
  firedAt: number,
): WebhookPayload {
  const title = row.checklist_title ?? row.title;
  const message = row.checklist_title ? `Checklist item in “${row.title}”` : row.due_at ? `Due ${new Date(row.due_at).toLocaleString()}` : 'Reminder';
  return {
    content: `⏰ ${title} — ${message}`,
    text: `⏰ ${title} — ${message}`,
    title,
    message,
    app: 'CanDo',
    taskId: row.task_id,
    dueAt: row.due_at ? new Date(row.due_at).toISOString() : null,
    firedAt: new Date(firedAt).toISOString(),
  };
}

/** Sends every webhook reminder that is due and not yet sent. Returns how many were delivered. */
export async function deliverDueWebhooks(db: SQLiteDatabase, fetcher: typeof fetch = fetch): Promise<number> {
  if (sending) return 0;
  sending = true;
  let delivered = 0;
  try {
    const rows = await db.getAllAsync<DueRow>(
      `SELECT r.id, r.trigger_type, r.fire_at, r.offset_min, r.channel_target, r.last_sent_at, t.id AS task_id, t.title, t.due_at, t.is_all_day, NULL AS checklist_title
         FROM reminders r JOIN tasks t ON t.id = r.task_id
        WHERE r.channel = 'webhook' AND r.trigger_type IN ('absolute', 'relative') AND t.status = 0 AND t.deleted_at IS NULL
       UNION ALL
       SELECT r.id, r.trigger_type, r.fire_at, r.offset_min, r.channel_target, r.last_sent_at, t.id, t.title, t.due_at, t.is_all_day, ci.title
         FROM reminders r JOIN checklist_items ci ON ci.id = r.checklist_item_id JOIN tasks t ON t.id = ci.task_id
        WHERE r.channel = 'webhook' AND r.trigger_type IN ('absolute', 'relative') AND ci.is_done = 0 AND t.status = 0 AND t.deleted_at IS NULL`,
    );
    const t = now();
    for (const r of rows) {
      const spec: ReminderSpec | null =
        r.trigger_type === 'absolute' && r.fire_at !== null
          ? { kind: 'absolute', fireAt: r.fire_at }
          : r.offset_min !== null
            ? { kind: 'relative', offsetMin: r.offset_min }
            : null;
      const fireAt = spec ? reminderFireTime(spec, r.due_at, r.is_all_day === 1) : null;
      // Not due yet, or already sent for this fire time (a changed due date re-arms it).
      if (fireAt === null || fireAt > t || (r.last_sent_at !== null && r.last_sent_at >= fireAt)) continue;
      if (t - fireAt > STALE_MS || !r.channel_target || !isValidWebhookUrl(r.channel_target)) {
        await db.runAsync('UPDATE reminders SET last_sent_at = ? WHERE id = ?', t, r.id);
        continue;
      }
      if (await post(fetcher, r.channel_target, buildWebhookPayload(r, fireAt))) {
        await db.runAsync('UPDATE reminders SET last_sent_at = ? WHERE id = ?', t, r.id);
        delivered += 1;
      }
    }
  } finally {
    sending = false;
  }
  return delivered;
}

/** Sends a test message to a webhook URL (from the reminder editor). */
export async function testWebhook(url: string, fetcher: typeof fetch = fetch): Promise<boolean> {
  if (!isValidWebhookUrl(url)) return false;
  return post(fetcher, url.trim(), buildWebhookPayload({ task_id: 'test', title: 'CanDo test reminder', checklist_title: null, due_at: null }, Date.now()));
}

async function post(fetcher: typeof fetch, url: string, payload: WebhookPayload): Promise<boolean> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SEND_TIMEOUT_MS);
  try {
    const res = await fetcher(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    return res.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}
