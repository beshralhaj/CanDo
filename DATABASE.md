# CanDo — SQLite Schema

The source of truth is [`src/db/schema.ts`](src/db/schema.ts). The SQL below is generated from it
(`npx tsx scripts/print-schema.ts`), and `npm run check:db` runs it against a real SQLite engine.

## Conventions

| Concern | Rule |
|---|---|
| Primary keys | `TEXT` UUID v4 (`expo-crypto`), safe for merge and sync |
| Timestamps | `INTEGER` epoch **milliseconds**, UTC instant |
| All-day dates | `due_at` = local midnight + `is_all_day = 1` |
| Calendar days | `TEXT 'YYYY-MM-DD'` (habit logs) |
| Booleans | `INTEGER` 0/1 with `CHECK` |
| Ordering | `sort_order REAL`, so a drag-reorder inserts at the midpoint without renumbering |
| Deletes | Soft: `deleted_at` (one shared stamp for a whole subtree). Hard delete only from Trash |
| JSON columns | `payload`, `rules`, `quadrants`: validated in TypeScript before use |
| Connection | `PRAGMA journal_mode = WAL; foreign_keys = ON; busy_timeout = 5000` on every open |
| Versioning | `PRAGMA user_version`; append-only migrations, each in its own transaction |
| Preferences | Not in this DB. Stored in `expo-sqlite/kv-store` (`src/db/preferences.ts`) |

## Entity map

```
folders 1─* lists 1─* tasks ─┬─* tasks (parent_id: infinite nesting)
            │   │            ├─* checklist_items 1─* reminders
            │   │            ├─* reminders
            │   │            ├─* comments
            │   │            ├─* attachments
            │   │            ├─* task_tags *─1 tags (self-nesting parent_id)
            │   │            ├─* focus_sessions
            │   │            └─* audio_recordings
            │   ├─* sections (Kanban columns, tasks.section_id)
            │   └─* collaborators
smart_lists · matrix_views · templates   (JSON rule/payload documents)
habits 1─* habit_logs · countdowns
calendar_subscriptions 1─* calendar_events
ai_conversations 1─* ai_messages
xp_events · achievements · activity_log · sync_outbox
tasks_fts / comments_fts (FTS5, external content)
```

## Tables by feature

| Feature | Tables | Phase |
|---|---|---|
| Folders, lists, Kanban columns | `folders`, `lists`, `sections` | 1 / 2 |
| Tasks, subtasks, recurrence, durations, pomodoro estimates | `tasks` | 1 |
| Tags, checklist, comments, activity history | `tags`, `task_tags`, `checklist_items`, `comments`, `activity_log` | 1 |
| Templates | `templates` (JSON task tree) | 1 |
| Custom smart lists, Eisenhower views | `smart_lists`, `matrix_views` | 2 |
| `.ics` subscriptions | `calendar_subscriptions`, `calendar_events` | 2 |
| Reminders (multiple, persistent, checklist, location, email/webhook) | `reminders` | 3 |
| Habits, countdowns | `habits`, `habit_logs`, `countdowns` | 3 |
| Focus sessions, stats, XP | `focus_sessions`, `xp_events`, `achievements` | 3 |
| Search | `tasks_fts`, `comments_fts` | 4 |
| AI chat, recordings | `ai_conversations`, `ai_messages`, `audio_recordings` | 4 |
| Attachments | `attachments` | 4 |
| Collaboration and sync | `collaborators`, `sync_outbox` | 5+ |

## Notes & invariants

- **Inbox** is a seeded system list (`id = 'inbox'`, `is_system = 1`). It cannot be deleted.
- **Subtasks** always share their root's `list_id`. Moving a task moves its subtree. A task can never become its own ancestor (a recursive CTE guards this in `updateTask`).
- **Recurring completion:** the finished row keeps its history and loses its `rrule`. A new row carries the rule forward with `recurrence_parent_id` set to the finished one.
- **Reminders** target exactly one of `task_id` / `checklist_item_id` (a table `CHECK` enforces this).
- **FTS5** uses external-content tables keyed on the implicit `rowid`. After a `VACUUM`, run
  `INSERT INTO tasks_fts(tasks_fts) VALUES('rebuild')` (and the same for `comments_fts`), because `VACUUM` may renumber rowids.
  If the SQLite build lacks FTS5, migration 2 is skipped and recorded in kv-store, and search falls back to `LIKE`.
- **Smart-list queries** (`src/features/tasks/smartLists.ts`) compute day boundaries in local time in JS and pass them as parameters, so every SQL comparison is a plain integer range that the indexes cover.

### How Phases 2–5 use the schema

- **Board:** columns come from `sections` (per list, `sort_order`), `tasks.priority` or `tasks.status`. The chosen grouping is a kv-store preference (`board.mode.<listId>`); the per-list view (`list` / `kanban` / `timeline`) is `lists.view_mode`.
- **Matrix:** one `matrix_views` row; `quadrants` is JSON `[{title, color, filter}]` × 4, where `filter = {priorities, due, tags, listIds}`.
- **Calendar feeds:** recurring ICS events are expanded at sync time into concrete `calendar_events` rows (window −90 … +400 days); a refresh replaces a subscription's rows in one transaction. `etag`, `last_synced_at` and `last_error` live on `calendar_subscriptions`.
- **Reminders:** `trigger_type = 'relative'` stores `offset_min` against `tasks.due_at` (all-day tasks anchor at 09:00); `'absolute'` stores `fire_at`. Scheduled OS notifications are derived state and are rebuilt from these rows, never stored.
- **Migration 3 (`reminder_places`):** adds `reminders.place_name` (and a partial index on location reminders). Place reminders use `trigger_type = 'location'` with `latitude`, `longitude`, `radius_m` (≥ 100) and `geofence_event` (`enter` / `exit`); they stay active until the task is done. Arrive/leave state and cooldowns for the foreground check live in kv-store (`geo.inside.<id>`, `geo.fired.<id>`).
- **Snooze:** a snoozed reminder becomes a new `absolute` reminder row, so rescheduling keeps it. Handled action keys are de-duplicated in kv-store (`notifications.handledActions`).
- **Custom smart lists:** `smart_lists.rules` is JSON `{ priorities, due, tags, listIds, status: 'open'|'done'|'all', sort: 'due'|'priority'|'created'|'title' }`; status, lists and priorities become SQL, tags and the due window use the shared filter engine.
- **Migration 4 (`ordering_and_delivery`):** `lists.task_order` (`'smart'` = status → due → priority, `'manual'` = `tasks.sort_order`). Reordering inserts at the midpoint between neighbours and renumbers siblings (step 1024) when the gap gets too small; switching to manual first freezes the current smart order. Also adds `reminders.last_sent_at` for webhook delivery.
- **Persistent reminders:** `is_persistent = 1` + `repeat_every_sec` schedule the first fire plus up to 6 re-fires; any interaction with the notification sets `acknowledged_at`, and the next reschedule drops the rest.
- **Webhook reminders:** `channel = 'webhook'`, `channel_target` = https URL (http only for LAN / localhost). Sent when due if `last_sent_at` is older than the fire time, so a new due date re-arms it; more than 24 h overdue is marked sent without posting. `'email'` stays in the CHECK constraint for a future server; the app doesn't use it.
- **Repeat COUNT:** `COUNT=n` means n occurrences left including this one; each spawned instance carries `COUNT=n−1`, `COUNT=1` spawns nothing, and undo restores n.
- **Migration 5 (`sync_outbox_triggers`):** `AFTER INSERT/UPDATE/DELETE` triggers on 17 user tables (`SYNCED_TABLES` in `schema.ts`) delete any pending outbox row for the same entity and insert a new one. `task_tags` uses `task_id:tag_id` as its entity id. Payloads are read at sync time (`features/sync/outbox.ts`). A JSON restore clears trigger noise and restores the backup's own outbox.
- **Migration 6 (`perf_indexes`):** partial `idx_tasks_children(parent_id, deleted_at, status) WHERE parent_id IS NOT NULL`, `idx_checklist_task_done`, and partial `idx_tasks_start`. Found by `npm run check:perf` (50k tasks).
- **Voice notes:** `audio_recordings(task_id, uri, duration_ms, transcript)`; files live in `documents/audio/`. Rows whose task was purged (FK → NULL) and unreferenced files are swept at launch.
- **Habits:** `habits.rrule` is `FREQ=DAILY` or `FREQ=WEEKLY;BYDAY=…`; `habit_logs` is unique per `(habit_id, day)` with `day` as local `YYYY-MM-DD`.
- **XP:** `xp_events (source, source_id)` makes awards idempotent and revocable (e.g. un-completing a task deletes its `task` event). Level is derived from the sum, never stored.
- **Kova:** `ai_conversations` / `ai_messages` hold chat history; API keys are **not** in the database. Which Action Cards were applied is remembered in kv-store (`kova.applied`).
- **Backup:** exports every table (27, FK order) as JSON rows; restore runs in one transaction with `PRAGMA defer_foreign_keys = ON`, keeps only columns the current schema knows, re-seeds Inbox, then rebuilds FTS.

## Full DDL

```sql
-- ═════ Migration 1: core ═════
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

-- seed ($now = Date.now())
INSERT OR IGNORE INTO lists (id, name, icon, is_system, sort_order, created_at, updated_at)
VALUES ('inbox', 'Inbox', 'inbox', 1, -1, $now, $now);

-- ═════ Migration 2: fts5_search (optional) ═════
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

```

### Migration 3 — `reminder_places`

```sql
ALTER TABLE reminders ADD COLUMN place_name TEXT;
CREATE INDEX IF NOT EXISTS idx_reminders_location ON reminders(trigger_type) WHERE trigger_type = 'location';
```

### Migration 4 — `ordering_and_delivery`

```sql
ALTER TABLE reminders ADD COLUMN last_sent_at INTEGER;
ALTER TABLE lists ADD COLUMN task_order TEXT NOT NULL DEFAULT 'smart' CHECK (task_order IN ('smart', 'manual'));
CREATE INDEX IF NOT EXISTS idx_tasks_manual_order ON tasks(list_id, parent_id, status, sort_order) WHERE deleted_at IS NULL;
```

### Migration 5 — `sync_outbox_triggers`

```sql
CREATE INDEX IF NOT EXISTS idx_outbox_entity ON sync_outbox(entity_type, entity_id) WHERE synced_at IS NULL;
-- For each table in SYNCED_TABLES (shown for tasks; task_tags uses NEW.task_id || ':' || NEW.tag_id):
CREATE TRIGGER IF NOT EXISTS sync_tasks_ai AFTER INSERT ON tasks BEGIN
  DELETE FROM sync_outbox WHERE synced_at IS NULL AND entity_type = 'tasks' AND entity_id = NEW.id;
  INSERT INTO sync_outbox (entity_type, entity_id, op, created_at)
  VALUES ('tasks', NEW.id, 'upsert', CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
-- …_au (AFTER UPDATE, 'upsert') and …_ad (AFTER DELETE, OLD.id, 'delete') follow the same shape.
```

### Migration 6 — `perf_indexes`

```sql
CREATE INDEX IF NOT EXISTS idx_tasks_children ON tasks(parent_id, deleted_at, status) WHERE parent_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_checklist_task_done ON checklist_items(task_id, is_done);
CREATE INDEX IF NOT EXISTS idx_tasks_start ON tasks(start_at) WHERE start_at IS NOT NULL AND deleted_at IS NULL;
```
