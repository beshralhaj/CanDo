<p align="center">
  <img src="assets/brand/cando-logo-full.png" alt="CanDo" width="260">
</p>

<p align="center">
  <a href="https://github.com/beshralhaj/CanDo/releases/latest"><b>Download the latest APK</b></a>
  ·
  <a href="PLAN.md">Roadmap</a>
  ·
  <a href="CONTRIBUTING.md">Contributing</a>
</p>

CanDo is an open-source, offline-first Android productivity app built with React Native (Expo) and SQLite. It features unlimited folders, nested subtasks, Pomodoro timers, habit tracking, calendar views, and local-first privacy with zero artificial paywalls. **Kova**, the built-in AI planning assistant, uses your own API key.

- **Architecture & roadmap:** [PLAN.md](PLAN.md)
- **Database schema:** [DATABASE.md](DATABASE.md)

## What's inside

| Tab | What it does |
|---|---|
| **Today** | Progress ring, overdue + today's tasks, one-tap habit check-ins, pinned countdowns, focus minutes |
| **Tasks** | Smart lists plus your own **custom smart lists** (rules for status, priority, lists, tags, due date, sort), folders & lists, each list as **List / Board (drag-and-drop Kanban) / Timeline (Gantt)**, Eisenhower Matrix, Countdowns, Stats, Templates |
| **Calendar** | Agenda · Day · Week · Month · Timeline (Gantt), Google Calendar and `.ics` subscriptions, completed-tasks calendar |
| **Focus** | Pomodoro & stopwatch linked to tasks, ambient sound mixer |
| **Kova** | AI chat with your task context, one-tap Action Cards, project breakdown, auto-scheduling |

Tags can carry notes (e.g. *studying*, *extracurriculars*) and open their own page. Home-screen widgets: Today, Focus timer, Progress (7-day chart) and Habits. On tablets the tabs move to a side rail and the app rotates.

**Bring your data:** Settings → Import reads exports from **Todoist, TickTick and Notion** (CSV or the zip they give you) and Markdown checklists. **Share → CanDo** from Gmail, Chrome or any app turns the shared text or link into a task.

**Sync (optional):** Settings → Google signs in with your Google account to show Google Calendar events and sync across your phones and tablets through a hidden CanDo folder in *your own* Google Drive. There is no CanDo server.

Tasks also get a custom repeat editor (every N days/weeks/months/years, weekdays, end date or count), voice notes, and manual drag ordering. Calendar adds 3-Day, Multi-Week and Year views. Settings → Backup exports JSON or the raw `.db` file.

Search, Habits and Settings are always in the header; the **+** button (quick add with natural language, a native date/time picker and a dictation button) is on every main screen. Reminders can be timed or tied to a place, come with **Snooze 10m · Snooze 1h · Mark done** buttons, can keep re-firing until you respond, or can go to a webhook (ntfy, Home Assistant, Discord, Slack, or IFTTT/Zapier for email).

## Install on your phone

1. On your Android phone, open the [latest release](https://github.com/beshralhaj/CanDo/releases/latest) and download **`CanDo-v….apk`**.
2. Open the file. If Android asks, allow your browser or file manager to **install unknown apps**.
3. Tap **Install**. Updates to the app's code arrive automatically over the air; new releases with native changes come as a new APK you install over the old one (your data stays).

Requires Android 7.0 or newer. CanDo has no ads, no CanDo accounts and no tracking; your data stays on the phone unless you turn on Google sync, which stores it only in your own Google Drive.

## Run it in Expo Go

```bash
npm install
```

```bash
npx expo start
```

Then scan the QR code with **Expo Go** on your Android phone (or press `a` for an emulator). Every screen works in Expo Go. A few features need the installed APK because Expo Go doesn't ship their native code; in Expo Go they explain themselves instead of crashing:

| Only in the APK | In Expo Go |
|---|---|
| Voice capture | Explains it and suggests keyboard dictation |
| App-icon shortcuts (New task · Today · Ask Kova) | Not shown |
| Home-screen widget “CanDo · Today” | Not available |
| Place reminders in the background | Checked each time you open the app |
| Snooze / Mark done from a closed app | Work while the app is running |
| Webhook reminders in the background (~15 min) | Sent while the app is open |

See [PLAN.md §6](PLAN.md) for the full table.

**Add the widget (APK):** long-press your home screen → Widgets → CanDo → drag **CanDo · Today** out.

Deep link quick add:

```bash
adb shell am start -a android.intent.action.VIEW -d "cando://add?text=Call%20Sam%20tomorrow%203pm"
```

## Set up Kova (bring your own key)

1. Open **Settings → Kova AI** (or tap *Add API key* on the Kova tab).
2. Pick a provider: **Google Gemini**, **OpenAI** or **Anthropic Claude**.
3. Tap **Get a key** to open the provider's key page, create a key, and paste it in. Tap **Save key**.
4. Choose a model (defaults: `gemini-4-hydrogen`, `gpt-6.2-sol`, `claude-sonnet-5-5`) or type any **custom model ID** your key can use.
5. Tap **Test connection**. A green line means you're ready.

Keys are stored only in the device keystore via `expo-secure-store`: never in SQLite, backups or logs, and never displayed in full. Kova sends requests straight from your phone to the provider. Choose what it can see (tasks, lists, habits) with the *Share* toggles. Without a key, or when offline, anything you type on the Kova tab is parsed locally and offered as a task.

Anthropic requests use the Messages API with `anthropic-version: 2026-10-21` and send no `temperature` / `top_p` / `top_k`.

## Set up Google sign-in (for builders)

Google Calendar and sync need an OAuth client that matches the app's signing key. Do this once per build setup:

1. In [Google Cloud Console](https://console.cloud.google.com/), create a project and enable the **Google Calendar API** and **Google Drive API**.
2. Configure the OAuth consent screen (External) with the scopes `calendar.readonly` and `drive.appdata`. While the app is in Testing, add the accounts that will sign in as test users.
3. Create an **Android** OAuth client: package `app.cando.mobile`, SHA-1 from `npx eas-cli@latest credentials -p android`.
4. Create a **Web application** OAuth client and put its client ID in `app.json` → `expo.extra.googleWebClientId`, then build again.

Without it, Settings → Google shows these steps instead of a sign-in button; everything else works.

## Build an installable APK

```bash
npm install -g eas-cli
```

```bash
eas login
```

```bash
eas build -p android --profile preview
```

The `preview` profile in [eas.json](eas.json) produces an `.apk` you can install directly (download it from the link EAS prints). Use `--profile production` for a Play Store `.aab`. The first build asks to create an EAS project and an Android keystore; accept both.

## Checks

```bash
npm run typecheck && npm run lint && npm run check:db && npm run check:nlp && npm run check:perf && npx expo-doctor
```

`check:db` runs the real migrations and repositories for all phases against Node's SQLite, plus a mocked-network check of the exact requests Kova sends to each provider. `check:perf` seeds 50,000 tasks and checks every screen's queries against a time budget. See [CONTRIBUTING.md](CONTRIBUTING.md).

```bash
npx expo export --platform android
```

## Over-the-air updates

`expo-updates` is installed with `runtimeVersion` tied to the app version, and `eas.json` has `preview` / `production` channels. To turn OTA on, link your Expo account once:

```bash
npx eas-cli@latest update:configure
```

Then publish JS-only fixes with `npx eas-cli@latest update --channel preview`. Until it's configured, builds simply run their bundled code. For F-Droid, see [docs/FDROID.md](docs/FDROID.md).

## Brand, icons & sounds

The mark (slate `#2C3E50` two-stroke swoosh “C” with a checkmark on `#F8FAFC`) is traced from the original logo, `assets/brand/source/cando-logo-reference.png`, by `scripts/trace-logo.mjs` (needs `potrace`). Run `npm run icons` to regenerate the SVGs in `assets/brand/`, the in-app `<Logo/>` paths and every PNG that `app.json` references. The default **CanDo** theme uses the same palette; 43 other presets live in Settings → Appearance. Ambient loops in `assets/sounds/` are generated by `node scripts/generate-sounds.mjs`.

## License

MIT
