# CanDo — Architecture & Delivery Plan

> Offline-first, open-source Android productivity app. Everything lives in local SQLite,
> with no account and no artificial caps.
> Stack: **Expo SDK 58 · React Native 0.88 · React 19.3 · TypeScript 6 (strict) · Expo Router · expo-sqlite**

---

## 1. Product principles

1. **Local first, zero caps.** Every entity is a SQLite row. Nothing is counted, metered or paywalled. Limits come only from device storage.
2. **Capture in one line.** Natural-language quick add everywhere (home, lists, subtasks, `cando://add`).
3. **Nothing is lost silently.** Deletes are soft (Trash) with an Undo toast. Every change is written to `activity_log`.
4. **Compile clean at every phase.** Each phase ships with `tsc --noEmit`, `expo lint`, `expo-doctor` and the DB/NLP checks green.
5. **Expo Go first.** Native-only features are listed explicitly (§6) and isolated behind a service interface, so the app degrades gracefully.

## 2. Brand

| Asset | Source (vector) | Exported PNG |
|---|---|---|
| App icon / splash | `assets/brand/logo.svg` (512) | `assets/icon.png`, `assets/splash-icon.png` (1024) |
| Header mark (≤32px) | `assets/brand/logo-small.svg` (24) | `assets/logo-24.png`, `assets/logo-24@3x.png` |
| Android adaptive icon | `adaptive-foreground.svg`, `adaptive-background.svg`, `adaptive-monochrome.svg` | `android-icon-*.png` (1024) |
| In-app | `src/components/Logo.tsx` (react-native-svg, same geometry) | n/a |
| Logo with name | `assets/brand/source/cando-logo-reference.png` (original) | `assets/brand/cando-logo-full.png` (README) |

Mark: a slate-charcoal `#2C3E50` two-stroke swoosh “C” with a checkmark on off-white `#F8FAFC`. `scripts/trace-logo.mjs` traces it from the original logo (potrace) into `assets/brand/source/mark.json`; `scripts/generate-brand.mjs` turns that into the SVGs and `src/theme/brandMark.ts` (used by `<Logo/>`). `npm run icons` regenerates SVGs and every PNG (icon, adaptive layers, splash light/dark, shortcut icons, widget preview). The default **CanDo** theme uses the same palette; the original indigo look is kept as the **Electric** preset.

## 3. Folder structure

```
index.ts                entry: registers background tasks + widget handler, then expo-router/entry
assets/                 icons, splash, brand SVG sources (logo, kova.svg), shortcuts/, widget-preview, sounds/
scripts/                generate-brand · export-icons · generate-sounds · nlp-check · db-check · features-check · kova-check · perf-check · node-db
docs/                   FDROID.md
src/
  app/                  Expo Router routes (screens only)
    _layout.tsx         Providers + root Stack + AppServices + LockOverlay + UndoToast
    (tabs)/             Bottom tabs: index (Today) · lists (Tasks) · calendar · focus · kova
    list/[id].tsx       User list: List / Board (Kanban) / Timeline (Gantt)
    smart/[key].tsx     Built-in smart list (inbox|today|tomorrow|next7|high|completed|trash)
    task/[id].tsx       Task detail: nesting, checklist, reminders, attachments, focus
    matrix.tsx          Eisenhower Matrix with per-quadrant filter rules
    search.tsx          Global instant search
    habits/             index (list) · [id] (heatmap + history) — habit-form.tsx edits
    countdowns.tsx      Countdowns — countdown-form.tsx edits
    stats.tsx           Weekly stats, XP level, achievements
    settings/           index · appearance · ai (Kova) · general · calendars · security · backup
    custom/[id].tsx     Custom smart list — smart-list-form.tsx edits its rules
    add.tsx · list-form.tsx · templates.tsx
  components/           ui/ kit (Card, ListItem, Button, IconButton, SegmentedControl, Sheet, Slider, ProgressRing,
                        TextField, ThemedSwitch, SectionHeader, HeaderActions, FloatingActions), calendar/, kova/,
                        habits/, task/, BoardView, TimelineView, TaskListView, TaskRow, AppServices, LockOverlay…
  db/                   database · schema · preferences (kv-store) · activity
  features/
    tasks/ lists/ templates/          Phase 1 engine
    board/ matrix/ filters/ calendar/ Phase 2 (ics parser, timezone, entries layout)
    reminders/ habits/ countdowns/ focus/ stats/   Phase 3
    search/ attachments/ security/ ai/             Phase 4 (Kova)
    backup/ smartlists/ voice/ shortcuts/ audio/ sync/   Phase 5 + finishing items
  background/           tasks.ts (notification actions, geofences, periodic webhooks) · db.ts (connection outside React)
  widget/               Android home-screen widget (APK only)
  hooks/                useDbQuery · useMutation · usePreference · useNow
  stores/               zustand: dataStore, undoStore, themeStore
  theme/                tokens · presets (44) · color · useTheme
```

## 4. Runtime architecture

```
Screen ──useDbQuery(fn, deps)──▶ repository fn(db) ──▶ expo-sqlite (WAL, FK on)
   │                                   ▲
   └──useMutation(action)──────────────┘
          │ finally → dataStore.invalidate()  → every mounted useDbQuery re-runs
          └ on success → showUndo(message, revertFn) → UndoToast
```

- **Repositories** are plain async functions taking `SQLiteDatabase`. There is no ORM, the SQL is explicit and parameterised, and the functions can be unit-tested against Node's SQLite (`npm run check:db`).
- **Transactions:** every multi-statement write runs in `withTransactionAsync`. Transactions are never nested. Helpers that run inside a caller's transaction are named `…InTransaction` or documented.
- **Invalidation:** one global counter is enough for a single-user local DB. Queries also re-run on screen focus, so "Today" stays correct after midnight.
- **IDs:** UUID v4 (`expo-crypto`), sync-ready. **Time:** epoch ms. All-day dates are stored as local midnight.
- **Recurrence:** RRULE strings, with the next occurrence computed in local time by `recurrence.ts` (DST-safe). Completing a repeating task spawns the next instance, copies its tags and checklist, and links it through `recurrence_parent_id`. Undo removes the spawned task and restores the rule.
- **Soft delete:** `deleted_at` is stamped on the whole subtree with one timestamp. Restore reverts exactly that stamp. Trash shows only the top-most deleted rows.
- **Preferences:** `expo-sqlite/kv-store` (sync API), JSON-encoded and typed in `preferences.ts`.
- **App services** (`components/AppServices.tsx`, renders nothing): configures notification channels, re-schedules reminders 1.5 s after any data change, routes notification taps, drives the focus timer, refreshes stale calendar feeds, sweeps orphaned attachment files and handles app-lock on background/foreground.
- **Theme:** `buildTheme(preset, mode)` derives every colour token from a preset's primary/accent + a neutral family, enforcing WCAG contrast; selections live in `themeStore` (kv-store backed).
- **Kova:** `features/ai/client.ts` speaks each provider's REST API directly with `fetch` (90 s timeout, cancellable). Replies may contain a fenced ```` ```cando-actions ```` JSON block, parsed by `actions.ts` into Action Cards; tasks are referenced by the first 8 hex chars of their UUID. Keys are read from SecureStore only at send time.

### NLP quick-add grammar (`features/tasks/nlp/parseTaskInput.ts`)

| Token | Examples | Result |
|---|---|---|
| Date/time (chrono-node) | `tomorrow 5pm`, `next tue`, `dec 22 2pm to 4pm`, `in 3 days`, `on the 1st` | `due_at` / `start_at`, `is_all_day` |
| Tag | `#school`, `#work/clients` | tags (auto-created, coloured) |
| Priority | `!high !med !low !none`, `!3 … !0`, `!!!`, `!!` | 3/2/1/0 |
| Repeat | `daily`, `every week`, `every 2 months`, `every other day`, `every weekday`, `every mon, wed and fri` | RRULE |
| List | `~home` | target list (name match, spaces ignored) |
| Duration | `for 30 min`, `for 1.5h` | `duration_min` |
| Pomodoros | `3 pomodoros`, `🍅3` | `estimated_pomodoros` |

## 5. Delivery roadmap

### Phase 1: Foundation & Core Task Engine ✅
- [x] Brand: SVG logo set + PNG export pipeline (`npm run icons`) + `<Logo/>` component
- [x] `PLAN.md`, `DATABASE.md`
- [x] Expo SDK 58 project, strict TS, `@/*` path alias, typed routes, `cando://` scheme
- [x] `expo-sqlite` provider with WAL + foreign keys, versioned migrations (`PRAGMA user_version`)
- [x] Full schema for **all** phases (migration 1) + FTS5 search index (migration 2, optional)
- [x] kv-store preferences
- [x] Folders (create / rename / collapse / delete) and Lists (create / edit / colour / folder / delete + undo)
- [x] Smart lists: Inbox, Today (incl. overdue), Tomorrow, Next 7 Days, High Priority, Completed, Trash
- [x] Task CRUD with NLP parsing + live parse preview chips
- [x] 4 priority levels, colour-coded checkboxes
- [x] Tags (inline `#tag`, add/remove in detail)
- [x] Infinite nested subtasks (breadcrumbs, subtree move/trash/restore, cycle guard)
- [x] Checklist items per task
- [x] Markdown notes (edit / preview, dependency-free renderer)
- [x] Comments + activity history per task
- [x] Recurring tasks (RRULE presets + NLP), next-instance spawning
- [x] Pomodoro estimate & duration fields
- [x] Task templates (save task tree → instantiate into any list)
- [x] Undo toast for complete / delete / list delete
- [x] Quality gates: `tsc`, `expo lint`, `expo-doctor`, `npm run check:db`, `npm run check:nlp`, Android Metro export

### Phase 2: Views & Scheduling ✅
- [x] Per-list view switcher (`lists.view_mode`): List / Board / Timeline
- [x] Kanban board: swipeable (snap-paged) columns by **section**, **priority** or **status**; move with ◀ ▶ arrows or a long-press "Move to…" sheet; add / rename / reorder / delete sections; inline add-card per column
- [x] Eisenhower Matrix: 4 customisable quadrants (title, colour, rules: priorities, due window, tags, lists); first matching quadrant wins
- [x] Filter-rule engine (`features/filters`) shared by the matrix (JS evaluation over indexed queries)
- [x] Calendar tab: Agenda (30 days), Day / **3-Day** and Week (hour grid, overlap lanes, now-line, tap a slot to add), **Multi-Week** (2 / 3 / 4 / 6 weeks), Month (dots), **Year** (12 mini months shaded by load, read with a lightweight per-day count query), Gantt
- [x] Timeline / Gantt: start → due bars over six weeks, weekend shading, today line, unscheduled list
- [x] Completed-tasks calendar (month heat by `completed_at` + per-day list)
- [x] `.ics` / `webcal://` subscriptions: RFC 5545 parser (folding, escaping, TZID incl. Windows zone names, UTC, floating, all-day, DURATION, RRULE DAILY/WEEKLY/MONTHLY/YEARLY with BYDAY/BYMONTHDAY/COUNT/UNTIL, EXDATE, RECURRENCE-ID overrides, CANCELLED), ETag-aware refresh on launch/foreground
- [x] Custom smart lists (`smart_lists`): create / edit / delete with rules for status, priority, lists, tags, due window and sort order; live preview; shown in the Tasks tab (`/custom/[id]`, `/smart-list-form`)
- [x] Native date & time picker (`@react-native-community/datetimepicker`) beside natural-language input: task due date, quick add, countdowns, exact-time reminders
- [x] Custom repeat editor: every N days / weeks / months / years, weekdays, ends never / on a date (`UNTIL`) / after N times (`COUNT`, carried down the series and restored on undo), live “next dates” preview
- [x] Kanban drag-and-drop between columns (`react-native-gesture-handler` v3 + `react-native-reanimated`): long-press lifts a card, edge-drag pages columns, drop moves it; arrows + “Move to…” sheet kept as the accessible path
- [x] Manual ordering (migration 4 adds `lists.task_order`): drag a card within a board column (drop line shows the slot), or long-press a task in list view → Move to top / up / down / bottom; **Smart / Manual** order toggle per list; midpoint `sort_order` inserts with automatic renumbering

### Phase 3: Reminders, Habits & Focus ✅
- [x] `expo-notifications`: multiple reminders per task (before-due presets or exact time), checklist-item reminders, optional default reminder for timed tasks; Android channels; tap opens the task (`cando://task/{id}`)
- [x] Scheduler re-syncs the next 40 notifications after every data change (debounced) and on launch
- [x] Habits: daily / specific weekdays, goal per day with counters, done / partial / skipped / missed, current + best streak (skips are neutral), 30-day rate, 26-week heatmap (tap to correct), daily reminders, archive
- [x] Countdowns (one-off or yearly), pin to Today
- [x] Pomodoro (custom lengths, long break cycle, auto-start breaks) + stopwatch; timestamp-based so it survives backgrounding; end-of-phase notification; linked task gets `actual_pomodoros` / `actual_focus_sec`
- [x] Ambient mixer: 6 original generated loops (rain, waves, fan, brown/pink/white noise), per-layer + master volume (`expo-audio`)
- [x] Weekly statistics: completed, on-time rate, focus hours, habits, daily bars, by list / tag
- [x] XP levels (`xp_events`) + 8 achievements
- [x] Snoozable reminders: notification buttons **Snooze 10m · Snooze 1h · Mark done** (`expo-notifications` category); handled in the foreground listener and, on Android, by a background task when the app is closed (APK)
- [x] Persistent reminders: “Keep reminding” every 2 / 5 / 15 / 30 min (up to 6 re-fires) until the notification is opened, snoozed or done (`reminders.is_persistent`, `repeat_every_sec`, `acknowledged_at`)
- [x] Webhook reminders (`reminders.channel = 'webhook'`): the phone POSTs JSON to an https URL (ntfy, Home Assistant, Discord, Slack, IFTTT / Zapier / Make), with a test button; sent once (`last_sent_at`, migration 4), failures retried. Sent every minute while the app is open; **APK:** also by a periodic background task (`expo-background-task`, ~15 min). **Email** works through a webhook relay (IFTTT / Zapier / Make → email). CanDo has no server, so it can't send mail directly.
- [x] Place reminders (`expo-location`): current location or address search, arrive / leave, 100 m–1 km radius (migration 3 adds `reminders.place_name`). **APK:** OS geofencing in the background. **Expo Go:** checked each time the app opens

### Phase 4: Personalisation, Search, Kova AI, Security ✅
- [x] Theme engine: 44 presets (default **CanDo** slate matches the logo) × Light / Dark / AMOLED (+ System), contrast-checked colours, live preview, persisted in kv-store
- [x] Navigation: 5 tabs (Today · Tasks · Calendar · Focus · Kova), header Search / Habits / Settings, Quick-Add + Kova floating buttons
- [x] Global instant search: FTS5 (bm25, prefix) over titles + notes with highlighted snippets, comments, tags, lists, habits; LIKE fallback
- [x] **Kova** BYOK assistant: Gemini / OpenAI / Anthropic (Messages API, `anthropic-version: 2026-10-21`, no sampling params); keys only in `expo-secure-store`; model presets + custom id; Test Connection
- [x] Kova chat with toggleable context (tasks / lists / habits + calendar events, work hours), saved conversations, quick prompts
- [x] Action cards: *Add to CanDo* (project breakdown → nested subtasks + checklists), *Reschedule* / time blocks (auto-scheduler), *Apply all*
- [x] Graceful offline / no-key mode: local NLP quick-add fallback, clear error states with retry
- [x] App lock: PIN (salted SHA-256 in SecureStore) + biometrics, grace period, lock overlay
- [x] Attachments: document picker → copied into app storage, open via share sheet, orphan sweep
- [x] Voice capture (`expo-speech-recognition`): mic in Quick Add and Kova, live transcript, permission handling. **APK only** — Expo Go explains the fallback (keyboard dictation)
- [x] Voice notes on tasks (`expo-audio` recorder, `audio_recordings`): record up to 10 min, play back with progress, delete; files copied into app storage, orphans swept at launch. Works in Expo Go and the APK

### Phase 5: Data portability & release ✅
- [x] JSON backup (all 27 tables, versioned envelope) via share sheet; restore with preview + confirmation, transactional, FTS rebuilt; keys/PIN never included
- [x] Raw database export (`.db` via `VACUUM INTO`: consistent copy while WAL is live) for DB Browser / scripts; restore stays JSON-only
- [x] Sync outbox wired (migration 5): SQLite triggers on 17 user tables record one pending `upsert` / `delete` per changed record (coalesced); `features/sync/outbox.ts` reads batches with current row snapshots and marks them synced. No server yet. The pending count shows in Settings → Backup
- [x] `eas.json`: `preview` → installable `.apk`, `production` → `.aab`
- [x] README: Expo Go, Kova key setup, building the APK
- [x] App shortcuts (`expo-quick-actions`): long-press the icon → New task · Today · Ask Kova (**APK only**)
- [x] Android home-screen widget “CanDo · Today” (`react-native-android-widget`): today’s tasks, tap to open, + to quick add; refreshed after every change (**APK only**, never loaded in Expo Go)
- [x] 50k-task performance pass (`npm run check:perf`): every screen's queries timed with and without planner statistics. It found the subtask-count subquery scanning the whole table once statistics existed (Today: 12.8 s → 45 ms); fixed with partial indexes (migration 6), a UNION-based calendar range, a count-only Year query, and `PRAGMA optimize` 5 s after launch
- [x] OTA updates: `expo-updates`, `runtimeVersion` = app version, `preview` / `production` channels in `eas.json`. **Activation needs your Expo account:** `npx eas-cli@latest update:configure` adds the project URL; until then the app safely runs its bundled JS
- [x] F-Droid notes ([docs/FDROID.md](docs/FDROID.md)): what's already compatible and the blockers for an `fdroid` flavour (Firebase in expo-notifications, Play Services location, OTA)
- [x] [CONTRIBUTING.md](CONTRIBUTING.md)

#### Not built (deliberately out of scope for an offline, server-less app)
- [ ] Direct email delivery of reminders (needs a mail server; use a webhook relay)
- [ ] Actual sync / sharing backend (the outbox, `collaborators` and `share_id` are ready for it; see §7.1)
- [ ] F-Droid flavour build (steps in docs/FDROID.md)

## 6. Native modules: Expo Go vs development build / APK

| Feature | Package | Expo Go (Android) | APK / dev build |
|---|---|---|---|
| DB, kv-store, FTS5 | expo-sqlite | ✅ | ✅ |
| Navigation, icons, SVG, haptics, crypto | expo-router, @expo/vector-icons, react-native-svg, expo-haptics, expo-crypto | ✅ | ✅ |
| Local reminders (tasks, checklist, habits, focus) | expo-notifications | ✅ scheduled locally; may be delayed by battery optimisation | ✅ reliable, own channels & icon |
| Remote push | expo-notifications | ❌ (removed from Expo Go) | ✅ (not used yet) |
| Kova API keys, app-lock PIN | expo-secure-store | ✅ | ✅ |
| Biometric unlock | expo-local-authentication | ✅ fingerprint / face on Android · ❌ Face ID on iOS Expo Go (PIN fallback) | ✅ |
| Ambient sounds | expo-audio | ✅ foreground | ✅ |
| Attachments, backup import | expo-document-picker, expo-file-system | ✅ | ✅ |
| Open / share files, backup export | expo-sharing | ✅ | ✅ |
| Offline detection | expo-network | ✅ | ✅ |
| Date & time picker | @react-native-community/datetimepicker | ✅ | ✅ |
| Kanban drag-and-drop | react-native-gesture-handler, react-native-reanimated | ✅ | ✅ |
| Snooze / Mark done buttons, persistent re-fires | expo-notifications categories + expo-task-manager | ✅ while the app is running | ✅ also when the app is closed (Android background task) |
| Webhook reminders | fetch + expo-background-task | ✅ while the app is open (checked every minute) | ✅ also in the background, about every 15 min (WorkManager) |
| Voice notes | expo-audio recorder | ✅ | ✅ |
| OTA updates | expo-updates | n/a (Expo Go loads from your dev server) | ✅ once `eas update:configure` has run |
| Place reminders | expo-location, expo-task-manager | ⚠️ checked when you open the app | ✅ background geofencing (“Allow all the time”) |
| Voice capture | expo-speech-recognition | ❌ explains fallback (keyboard dictation) | ✅ |
| App-icon shortcuts | expo-quick-actions | ❌ silently skipped | ✅ |
| Home-screen widget | react-native-android-widget | ❌ never loaded | ✅ |

Every screen runs in Expo Go without crashing: native modules Expo Go lacks are loaded only when present (`requireOptionalNativeModule`, or guarded by `isExpoGo`). The APK adds voice capture, app shortcuts, the home-screen widget, background geofencing, background webhook delivery and snooze-from-a-closed-app, plus reliable notification timing.

## 7. Future extensibility

### 7.1 Sync hooks
- `sync_outbox` gets one pending `{entity_type, entity_id, op}` row per changed record, written by SQLite triggers (migration 5) in the same transaction as the change. A newer change replaces the older pending row, and `readOutboxBatch` attaches the current row as the payload.
- A `SyncAdapter` interface: `push(batch) / pull(since) / resolve(conflict)`. First adapter: Supabase (Postgres mirror of this schema, row-level security per `collaborators`).
- Conflict policy: last-writer-wins per column using `updated_at`. Deletes win over edits. UUID keys avoid id collisions.
- Shared lists: `lists.share_id` + `collaborators` (owner/editor/viewer). Offline edits queue in the outbox.

### 7.2 Email-to-task forwarding (spec)
- Each user gets an inbox address `u_<token>@in.cando.app` (hosted, opt-in).
- Subject → NLP parser (`#tags`, `!priority`, dates). Body → `notes` (HTML → Markdown). Attachments → `attachments`.
- The hosted relay writes to the sync backend. The device pulls the change like any other remote change. No server ever holds the local DB.

### 7.3 Browser extension API contract
`POST /v1/tasks` (sync backend, bearer token scoped to `tasks:write`)
```json
{ "text": "Read article tomorrow #reading", "url": "https://…", "title": "Page title", "listId": "optional-uuid" }
```
Response `201 { "id": "uuid", "parsed": { "title": "…", "dueAt": 0, "tags": ["reading"] } }`. Parsing happens on the device when the change syncs, so all clients share one grammar. The extension may send `parsed` hints.

### 7.4 Automation & assistants
- **Deep links** (available now): `cando://add?text=<urlencoded>` creates a task immediately. These work from Tasker, Shortcuts, NFC tags and QR codes.
- **Android App Actions / Google Assistant:** `shortcuts.xml` capability `actions.intent.CREATE_THING` → `cando://add?text={thing.name}`.
- **Siri / Apple Shortcuts:** App Intents (dev build) mapping to the same deep link.
- **Alexa / IFTTT / Zapier:** via sync backend webhooks (`task.created`, `task.completed`) and the REST contract above.
- **MCP server:** a small Node MCP server exposing `list_tasks`, `create_task`, `complete_task` and `search` over the sync API (or over an exported `.db` file for fully local use).

## 8. Quality gates (run before closing any phase)

```bash
npm run typecheck      # tsc --noEmit, strict
npm run lint           # expo lint (React Compiler rules on)
npx expo-doctor        # dependency + config sanity
npm run check:db       # migrations 1–6 + repositories against Node SQLite + Kova request shapes
npm run check:nlp      # parser & recurrence fixtures
npm run check:perf     # 50k tasks: query budgets + index plans, with and without ANALYZE stats
npx expo export --platform android   # Metro bundles every route
```
