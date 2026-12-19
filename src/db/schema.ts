/**
 * CanDo SQLite schema.
 *
 * Conventions
 * - Primary keys are TEXT UUIDs (expo-crypto randomUUID) so rows can be synced/merged later.
 * - Timestamps are INTEGER Unix epoch milliseconds (UTC). Calendar days are TEXT 'YYYY-MM-DD'.
 * - Booleans are INTEGER 0/1.
 * - Soft delete via `deleted_at` (Trash smart list); hard delete only when emptying Trash.
 * - Every migration is append-only. Never edit a shipped migration: add a new one.
 *
 * DATABASE.md documents this file; keep them in sync.
 */

export const DATABASE_NAME = 'cando.db';

/** Statements run on every open, outside of migrations. */
export const CONNECTION_PRAGMAS = `
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
PRAGMA busy_timeout = 5000;
`;

/** Well-known row ids seeded by migration 1. */
export const SYSTEM_IDS = {
  inboxList: 'inbox',
  meUser: 'me',
} as const;

const MIGRATION_1_CORE = `
-- ───────────── Organisation ─────────────
CREATE TABLE IF NOT EXISTS folders (
  id          TEXT PRIMARY KEY NOT NULL,
  name        TEXT NOT NULL,
  color       TEXT,
  icon        TEXT,
  sort_order  REAL NOT NULL DEFAULT 0,
  is_collapsed INTEGER NOT NULL DEFAULT 0 CHECK (is_collapsed IN (0, 1)),
  created_at  INTEGER NOT NULL,
  updated_at  INTEGER NOT NULL,
  deleted_at  INTEGER
);

CREATE TABLE IF NOT EXISTS lists (
  id          TEXT PRIMARY KEY NOT NULL,
  folder_id   TEXT REFERENCES folders(id) ON DELETE SET NULL,
  name        TEXT NOT NULL,
  color       TEXT,
  icon        TEXT,
  view_mode   TEXT NOT NULL DEFAULT 'list' CHECK (view_mode IN ('list', 'kanban', 'timeline')),
  is_system   INTEGER NOT NULL DEFAULT 0 CHECK (is_system IN (0, 1)),
  sort_order  REAL NOT NULL DEFAULT 0,
  share_id    TEXT,
  created_at  INTEGER NOT NULL,
  updated_at  INTEGER NOT NULL,
  deleted_at  INTEGER
);
CREATE INDEX IF NOT EXISTS idx_lists_folder ON lists(folder_id);

-- Kanban columns (Phase 2)
CREATE TABLE IF NOT EXISTS sections (
  id          TEXT PRIMARY KEY NOT NULL,
  list_id     TEXT NOT NULL REFERENCES lists(id) ON DELETE CASCADE,
  name        TEXT NOT NULL,
  sort_order  REAL NOT NULL DEFAULT 0,
  created_at  INTEGER NOT NULL,
  updated_at  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sections_list ON sections(list_id);

-- ───────────── Tasks ─────────────
CREATE TABLE IF NOT EXISTS tasks (
  id                  TEXT PRIMARY KEY NOT NULL,
  list_id             TEXT NOT NULL REFERENCES lists(id) ON DELETE CASCADE,
  parent_id           TEXT REFERENCES tasks(id) ON DELETE CASCADE,
  section_id          TEXT REFERENCES sections(id) ON DELETE SET NULL,
  title               TEXT NOT NULL,
  notes               TEXT NOT NULL DEFAULT '',
  priority            INTEGER NOT NULL DEFAULT 0 CHECK (priority BETWEEN 0 AND 3),
  status              INTEGER NOT NULL DEFAULT 0 CHECK (status IN (0, 1, 2)), -- 0 open, 1 done, 2 won't do
  start_at            INTEGER,
  due_at              INTEGER,
  is_all_day          INTEGER NOT NULL DEFAULT 1 CHECK (is_all_day IN (0, 1)),
  duration_min        INTEGER CHECK (duration_min IS NULL OR duration_min >= 0),
  rrule               TEXT,
  recurrence_parent_id TEXT REFERENCES tasks(id) ON DELETE SET NULL,
  estimated_pomodoros INTEGER NOT NULL DEFAULT 0 CHECK (estimated_pomodoros >= 0),
  actual_pomodoros    INTEGER NOT NULL DEFAULT 0 CHECK (actual_pomodoros >= 0),
  actual_focus_sec    INTEGER NOT NULL DEFAULT 0 CHECK (actual_focus_sec >= 0),
  sort_order          REAL NOT NULL DEFAULT 0,
  completed_at        INTEGER,
  created_at          INTEGER NOT NULL,
  updated_at          INTEGER NOT NULL,
  deleted_at          INTEGER
);
CREATE INDEX IF NOT EXISTS idx_tasks_list      ON tasks(list_id, status, deleted_at);
CREATE INDEX IF NOT EXISTS idx_tasks_parent    ON tasks(parent_id);
CREATE INDEX IF NOT EXISTS idx_tasks_due       ON tasks(due_at) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_tasks_completed ON tasks(completed_at) WHERE status = 1;
CREATE INDEX IF NOT EXISTS idx_tasks_priority  ON tasks(priority) WHERE status = 0 AND deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS tags (
  id          TEXT PRIMARY KEY NOT NULL,
  name        TEXT NOT NULL UNIQUE COLLATE NOCASE,
  color       TEXT,
  parent_id   TEXT REFERENCES tags(id) ON DELETE SET NULL,
  created_at  INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS task_tags (
  task_id     TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  tag_id      TEXT NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
  PRIMARY KEY (task_id, tag_id)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS idx_task_tags_tag ON task_tags(tag_id);

CREATE TABLE IF NOT EXISTS checklist_items (
  id           TEXT PRIMARY KEY NOT NULL,
  task_id      TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  title        TEXT NOT NULL,
  is_done      INTEGER NOT NULL DEFAULT 0 CHECK (is_done IN (0, 1)),
  sort_order   REAL NOT NULL DEFAULT 0,
  completed_at INTEGER,
  created_at   INTEGER NOT NULL,
  updated_at   INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_checklist_task ON checklist_items(task_id);

CREATE TABLE IF NOT EXISTS comments (
  id          TEXT PRIMARY KEY NOT NULL,
  task_id     TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  author_id   TEXT NOT NULL DEFAULT 'me',
  body        TEXT NOT NULL,
  created_at  INTEGER NOT NULL,
  updated_at  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_comments_task ON comments(task_id, created_at);

CREATE TABLE IF NOT EXISTS activity_log (
  id          TEXT PRIMARY KEY NOT NULL,
  entity_type TEXT NOT NULL CHECK (entity_type IN ('task', 'list', 'folder', 'tag', 'checklist', 'habit', 'template', 'smart_list', 'matrix_view', 'countdown')),
  entity_id   TEXT NOT NULL,
  action      TEXT NOT NULL CHECK (action IN ('create', 'update', 'move', 'complete', 'uncomplete', 'delete', 'restore', 'purge')),
  payload     TEXT, -- JSON: changed fields { field: [before, after] }
  created_at  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_activity_entity ON activity_log(entity_type, entity_id, created_at);

CREATE TABLE IF NOT EXISTS templates (
  id          TEXT PRIMARY KEY NOT NULL,
  name        TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  payload     TEXT NOT NULL, -- JSON TemplatePayload (task tree + checklist + tags)
  created_at  INTEGER NOT NULL,
  updated_at  INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS attachments (
  id          TEXT PRIMARY KEY NOT NULL,
  task_id     TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  uri         TEXT NOT NULL, -- expo-file-system document directory URI
  name        TEXT NOT NULL,
  mime_type   TEXT,
  size_bytes  INTEGER,
  created_at  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_attachments_task ON attachments(task_id);

-- ───────────── Views & filters ─────────────
CREATE TABLE IF NOT EXISTS smart_lists (
  id          TEXT PRIMARY KEY NOT NULL,
  name        TEXT NOT NULL,
  icon        TEXT,
  color       TEXT,
  rules       TEXT NOT NULL, -- JSON FilterRuleGroup, compiled to parameterised SQL
  sort_order  REAL NOT NULL DEFAULT 0,
  created_at  INTEGER NOT NULL,
  updated_at  INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS matrix_views (
  id          TEXT PRIMARY KEY NOT NULL,
  name        TEXT NOT NULL,
  quadrants   TEXT NOT NULL, -- JSON [q1, q2, q3, q4] each { title, color, rules: FilterRuleGroup }
  sort_order  REAL NOT NULL DEFAULT 0,
  created_at  INTEGER NOT NULL,
  updated_at  INTEGER NOT NULL
);

-- ───────────── Reminders ─────────────
CREATE TABLE IF NOT EXISTS reminders (
  id                  TEXT PRIMARY KEY NOT NULL,
  task_id             TEXT REFERENCES tasks(id) ON DELETE CASCADE,
  checklist_item_id   TEXT REFERENCES checklist_items(id) ON DELETE CASCADE,
  trigger_type        TEXT NOT NULL CHECK (trigger_type IN ('absolute', 'relative', 'location')),
  fire_at             INTEGER,  -- absolute trigger
  offset_min          INTEGER,  -- relative to due_at (negative = before)
  is_persistent       INTEGER NOT NULL DEFAULT 0 CHECK (is_persistent IN (0, 1)),
  repeat_every_sec    INTEGER,  -- persistent re-fire interval until acknowledged
  latitude            REAL,
  longitude           REAL,
  radius_m            REAL,
  geofence_event      TEXT CHECK (geofence_event IS NULL OR geofence_event IN ('enter', 'exit')),
  channel             TEXT NOT NULL DEFAULT 'push' CHECK (channel IN ('push', 'email', 'webhook')),
  channel_target      TEXT,     -- email address / webhook URL
  notification_id     TEXT,     -- expo-notifications identifier
  acknowledged_at     INTEGER,
  created_at          INTEGER NOT NULL,
  CHECK ((task_id IS NOT NULL) + (checklist_item_id IS NOT NULL) = 1)
);
CREATE INDEX IF NOT EXISTS idx_reminders_task ON reminders(task_id);
CREATE INDEX IF NOT EXISTS idx_reminders_checklist ON reminders(checklist_item_id);
CREATE INDEX IF NOT EXISTS idx_reminders_fire ON reminders(fire_at) WHERE acknowledged_at IS NULL;

-- ───────────── Habits & countdowns ─────────────
CREATE TABLE IF NOT EXISTS habits (
  id            TEXT PRIMARY KEY NOT NULL,
  name          TEXT NOT NULL,
  icon          TEXT,
  color         TEXT,
  rrule         TEXT NOT NULL DEFAULT 'FREQ=DAILY',
  goal_per_day  INTEGER NOT NULL DEFAULT 1 CHECK (goal_per_day >= 1),
  unit          TEXT,
  reminder_time TEXT, -- 'HH:mm'
  start_date    TEXT NOT NULL,
  sort_order    REAL NOT NULL DEFAULT 0,
  archived_at   INTEGER,
  created_at    INTEGER NOT NULL,
  updated_at    INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS habit_logs (
  id          TEXT PRIMARY KEY NOT NULL,
  habit_id    TEXT NOT NULL REFERENCES habits(id) ON DELETE CASCADE,
  day         TEXT NOT NULL, -- 'YYYY-MM-DD'
  status      TEXT NOT NULL CHECK (status IN ('done', 'partial', 'skipped', 'missed')),
  count       INTEGER NOT NULL DEFAULT 1,
  note        TEXT,
  created_at  INTEGER NOT NULL,
  UNIQUE (habit_id, day)
);

CREATE TABLE IF NOT EXISTS countdowns (
  id          TEXT PRIMARY KEY NOT NULL,
  title       TEXT NOT NULL,
  target_at   INTEGER NOT NULL,
  is_all_day  INTEGER NOT NULL DEFAULT 1 CHECK (is_all_day IN (0, 1)),
  rrule       TEXT, -- e.g. FREQ=YEARLY for birthdays
  color       TEXT,
  icon        TEXT,
  pinned      INTEGER NOT NULL DEFAULT 0 CHECK (pinned IN (0, 1)),
  created_at  INTEGER NOT NULL,
  updated_at  INTEGER NOT NULL
);

-- ───────────── Focus, stats, gamification ─────────────
CREATE TABLE IF NOT EXISTS focus_sessions (
  id           TEXT PRIMARY KEY NOT NULL,
  task_id      TEXT REFERENCES tasks(id) ON DELETE SET NULL,
  mode         TEXT NOT NULL CHECK (mode IN ('pomodoro', 'stopwatch')),
  phase        TEXT NOT NULL DEFAULT 'work' CHECK (phase IN ('work', 'short_break', 'long_break')),
  started_at   INTEGER NOT NULL,
  ended_at     INTEGER,
  duration_sec INTEGER NOT NULL DEFAULT 0,
  completed    INTEGER NOT NULL DEFAULT 0 CHECK (completed IN (0, 1)),
  note         TEXT
);
CREATE INDEX IF NOT EXISTS idx_focus_started ON focus_sessions(started_at);
CREATE INDEX IF NOT EXISTS idx_focus_task ON focus_sessions(task_id);

CREATE TABLE IF NOT EXISTS xp_events (
  id          TEXT PRIMARY KEY NOT NULL,
  source      TEXT NOT NULL CHECK (source IN ('task', 'habit', 'focus', 'streak', 'achievement')),
  source_id   TEXT,
  points      INTEGER NOT NULL,
  created_at  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_xp_created ON xp_events(created_at);

CREATE TABLE IF NOT EXISTS achievements (
  key         TEXT PRIMARY KEY NOT NULL, -- e.g. 'first_task', 'streak_7'
  progress    INTEGER NOT NULL DEFAULT 0,
  unlocked_at INTEGER
);

-- ───────────── External calendars ─────────────
CREATE TABLE IF NOT EXISTS calendar_subscriptions (
  id                   TEXT PRIMARY KEY NOT NULL,
  name                 TEXT NOT NULL,
  url                  TEXT NOT NULL UNIQUE,
  color                TEXT,
  enabled              INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
  refresh_interval_min INTEGER NOT NULL DEFAULT 360,
  etag                 TEXT,
  last_synced_at       INTEGER,
  last_error           TEXT,
  created_at           INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS calendar_events (
  id              TEXT PRIMARY KEY NOT NULL,
  subscription_id TEXT NOT NULL REFERENCES calendar_subscriptions(id) ON DELETE CASCADE,
  uid             TEXT NOT NULL,
  title           TEXT NOT NULL,
  description     TEXT,
  location        TEXT,
  start_at        INTEGER NOT NULL,
  end_at          INTEGER,
  is_all_day      INTEGER NOT NULL DEFAULT 0 CHECK (is_all_day IN (0, 1)),
  rrule           TEXT,
  UNIQUE (subscription_id, uid, start_at)
);
CREATE INDEX IF NOT EXISTS idx_events_range ON calendar_events(start_at, end_at);

-- ───────────── AI suite ─────────────
CREATE TABLE IF NOT EXISTS ai_conversations (
  id          TEXT PRIMARY KEY NOT NULL,
  title       TEXT NOT NULL,
  provider    TEXT NOT NULL CHECK (provider IN ('gemini', 'openai', 'anthropic', 'local')),
  model       TEXT,
  created_at  INTEGER NOT NULL,
  updated_at  INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS ai_messages (
  id              TEXT PRIMARY KEY NOT NULL,
  conversation_id TEXT NOT NULL REFERENCES ai_conversations(id) ON DELETE CASCADE,
  role            TEXT NOT NULL CHECK (role IN ('system', 'user', 'assistant', 'tool')),
  content         TEXT NOT NULL,
  created_at      INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ai_messages_conv ON ai_messages(conversation_id, created_at);

CREATE TABLE IF NOT EXISTS audio_recordings (
  id          TEXT PRIMARY KEY NOT NULL,
  task_id     TEXT REFERENCES tasks(id) ON DELETE SET NULL,
  uri         TEXT NOT NULL,
  duration_ms INTEGER NOT NULL DEFAULT 0,
  transcript  TEXT,
  summary     TEXT,
  created_at  INTEGER NOT NULL
);

-- ───────────── Collaboration & sync (architecture-ready) ─────────────
CREATE TABLE IF NOT EXISTS collaborators (
  id          TEXT PRIMARY KEY NOT NULL,
  list_id     TEXT NOT NULL REFERENCES lists(id) ON DELETE CASCADE,
  display_name TEXT NOT NULL,
  email       TEXT,
  role        TEXT NOT NULL DEFAULT 'editor' CHECK (role IN ('owner', 'editor', 'viewer')),
  remote_user_id TEXT,
  invited_at  INTEGER NOT NULL,
  accepted_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_collaborators_list ON collaborators(list_id);

CREATE TABLE IF NOT EXISTS sync_outbox (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  entity_type TEXT NOT NULL,
  entity_id   TEXT NOT NULL,
  op          TEXT NOT NULL CHECK (op IN ('upsert', 'delete')),
  payload     TEXT, -- JSON row snapshot
  created_at  INTEGER NOT NULL,
  synced_at   INTEGER
);
CREATE INDEX IF NOT EXISTS idx_outbox_pending ON sync_outbox(created_at) WHERE synced_at IS NULL;
`;

/** Seed rows required for the app to work (system Inbox list). Uses one bound param: now. */
const MIGRATION_1_SEED = `
INSERT OR IGNORE INTO lists (id, name, icon, is_system, sort_order, created_at, updated_at)
VALUES ('${SYSTEM_IDS.inboxList}', 'Inbox', 'inbox', 1, -1, $now, $now);
`;

/**
 * Migration 2 — FTS5 full-text search (used by Global Search, Phase 4).
 * Requires the `enableFTS` expo-sqlite plugin option (default true). Applied best-effort:
 * if the SQLite build lacks FTS5 the app records `fts_available = false` and search falls back to LIKE.
 */
const MIGRATION_2_FTS = `
CREATE VIRTUAL TABLE IF NOT EXISTS tasks_fts USING fts5(
  title, notes, content='tasks', content_rowid='rowid', tokenize='unicode61 remove_diacritics 2'
);
CREATE TRIGGER IF NOT EXISTS tasks_fts_ai AFTER INSERT ON tasks BEGIN
  INSERT INTO tasks_fts(rowid, title, notes) VALUES (new.rowid, new.title, new.notes);
END;
CREATE TRIGGER IF NOT EXISTS tasks_fts_ad AFTER DELETE ON tasks BEGIN
  INSERT INTO tasks_fts(tasks_fts, rowid, title, notes) VALUES ('delete', old.rowid, old.title, old.notes);
END;
CREATE TRIGGER IF NOT EXISTS tasks_fts_au AFTER UPDATE OF title, notes ON tasks BEGIN
  INSERT INTO tasks_fts(tasks_fts, rowid, title, notes) VALUES ('delete', old.rowid, old.title, old.notes);
  INSERT INTO tasks_fts(rowid, title, notes) VALUES (new.rowid, new.title, new.notes);
END;
CREATE VIRTUAL TABLE IF NOT EXISTS comments_fts USING fts5(
  body, content='comments', content_rowid='rowid', tokenize='unicode61 remove_diacritics 2'
);
CREATE TRIGGER IF NOT EXISTS comments_fts_ai AFTER INSERT ON comments BEGIN
  INSERT INTO comments_fts(rowid, body) VALUES (new.rowid, new.body);
END;
CREATE TRIGGER IF NOT EXISTS comments_fts_ad AFTER DELETE ON comments BEGIN
  INSERT INTO comments_fts(comments_fts, rowid, body) VALUES ('delete', old.rowid, old.body);
END;
CREATE TRIGGER IF NOT EXISTS comments_fts_au AFTER UPDATE OF body ON comments BEGIN
  INSERT INTO comments_fts(comments_fts, rowid, body) VALUES ('delete', old.rowid, old.body);
  INSERT INTO comments_fts(rowid, body) VALUES (new.rowid, new.body);
END;
INSERT INTO tasks_fts(tasks_fts) VALUES ('rebuild');
INSERT INTO comments_fts(comments_fts) VALUES ('rebuild');
`;

/** Phase 3+: a human-readable place name for location reminders ("Home", "Gym", an address). */
const MIGRATION_3_PLACES = `
ALTER TABLE reminders ADD COLUMN place_name TEXT;
CREATE INDEX IF NOT EXISTS idx_reminders_location ON reminders(trigger_type) WHERE trigger_type = 'location';
`;

/**
 * Per-list task order: 'smart' (status → due → priority) or 'manual' (drag order, `tasks.sort_order`).
 * Plus `reminders.last_sent_at`: when a webhook reminder was delivered (so it is sent once).
 */
const MIGRATION_4_ORDERING = `
ALTER TABLE reminders ADD COLUMN last_sent_at INTEGER;
ALTER TABLE lists ADD COLUMN task_order TEXT NOT NULL DEFAULT 'smart' CHECK (task_order IN ('smart', 'manual'));
CREATE INDEX IF NOT EXISTS idx_tasks_manual_order ON tasks(list_id, parent_id, status, sort_order) WHERE deleted_at IS NULL;
`;

/** Tables whose changes are recorded in `sync_outbox` (see `src/features/sync/outbox.ts`). */
export const SYNCED_TABLES = [
  'folders',
  'lists',
  'sections',
  'tasks',
  'tags',
  'task_tags',
  'checklist_items',
  'comments',
  'templates',
  'attachments',
  'smart_lists',
  'matrix_views',
  'reminders',
  'habits',
  'habit_logs',
  'countdowns',
  'audio_recordings',
] as const;
export type SyncedTable = (typeof SYNCED_TABLES)[number];

/** task_tags has a composite key; every other synced table has `id`. */
const syncKey = (table: SyncedTable, row: 'NEW' | 'OLD') => (table === 'task_tags' ? `${row}.task_id || ':' || ${row}.tag_id` : `${row}.id`);

function outboxTriggers(table: SyncedTable): string {
  const write = (row: 'NEW' | 'OLD', op: 'upsert' | 'delete') => `
  DELETE FROM sync_outbox WHERE synced_at IS NULL AND entity_type = '${table}' AND entity_id = ${syncKey(table, row)};
  INSERT INTO sync_outbox (entity_type, entity_id, op, created_at) VALUES ('${table}', ${syncKey(table, row)}, '${op}', CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));`;
  return `
CREATE TRIGGER IF NOT EXISTS sync_${table}_ai AFTER INSERT ON ${table} BEGIN${write('NEW', 'upsert')}
END;
CREATE TRIGGER IF NOT EXISTS sync_${table}_au AFTER UPDATE ON ${table} BEGIN${write('NEW', 'upsert')}
END;
CREATE TRIGGER IF NOT EXISTS sync_${table}_ad AFTER DELETE ON ${table} BEGIN${write('OLD', 'delete')}
END;`;
}

/**
 * Change tracking for future sync: every insert / update / delete on a synced table leaves one
 * pending row per entity in `sync_outbox` (older pending rows for the same entity are replaced,
 * so the outbox never grows past the number of changed records). Payloads are read at sync time.
 */
const MIGRATION_5_OUTBOX = `
CREATE INDEX IF NOT EXISTS idx_outbox_entity ON sync_outbox(entity_type, entity_id) WHERE synced_at IS NULL;
${SYNCED_TABLES.map(outboxTriggers).join('\n')}
`;

/**
 * Performance pass (50k tasks, scripts/perf-check.ts). Most tasks have no parent, so after ANALYZE
 * SQLite judged idx_tasks_parent useless and scanned the whole table for every row's subtask count.
 * A partial index over subtasks only is tiny and always selective.
 */
const MIGRATION_6_PERF = `
CREATE INDEX IF NOT EXISTS idx_tasks_children ON tasks(parent_id, deleted_at, status) WHERE parent_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_checklist_task_done ON checklist_items(task_id, is_done);
CREATE INDEX IF NOT EXISTS idx_tasks_start ON tasks(start_at) WHERE start_at IS NOT NULL AND deleted_at IS NULL;
`;

/** Tags get a description (notes / subtext shown on the tag's page) and a manual order. */
const MIGRATION_7_TAG_NOTES = `
ALTER TABLE tags ADD COLUMN description TEXT NOT NULL DEFAULT '';
ALTER TABLE tags ADD COLUMN updated_at INTEGER;
`;

export interface Migration {
  version: number;
  name: string;
  /** DDL run with execAsync (no params). */
  sql: string;
  /** Optional parameterised seed statement run after `sql`; receives `$now`. */
  seed?: string;
  /** When true a failure is logged and skipped instead of aborting startup. */
  optional?: boolean;
}

export const MIGRATIONS: readonly Migration[] = [
  { version: 1, name: 'core', sql: MIGRATION_1_CORE, seed: MIGRATION_1_SEED },
  { version: 2, name: 'fts5_search', sql: MIGRATION_2_FTS, optional: true },
  { version: 3, name: 'reminder_places', sql: MIGRATION_3_PLACES },
  { version: 4, name: 'ordering_and_delivery', sql: MIGRATION_4_ORDERING },
  { version: 5, name: 'sync_outbox_triggers', sql: MIGRATION_5_OUTBOX },
  { version: 6, name: 'perf_indexes', sql: MIGRATION_6_PERF },
  { version: 7, name: 'tag_notes', sql: MIGRATION_7_TAG_NOTES },
];

export const LATEST_SCHEMA_VERSION = MIGRATIONS[MIGRATIONS.length - 1].version;
