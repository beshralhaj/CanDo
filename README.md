<div align="center">

<img src="assets/icon.png" alt="CanDo app icon" width="120">

# CanDo

**Tasks, habits, focus and an AI planner — offline-first, open source, no paywalls.**

v0.5.1 · Android · iPhone · Windows · macOS · Linux · MIT

<a href="https://github.com/beshralhaj/CanDo/releases/latest"><img src="https://img.shields.io/badge/DOWNLOAD-2C3E50?style=for-the-badge" alt="Download"></a>
<a href="https://github.com/beshralhaj/CanDo/releases"><img src="https://img.shields.io/badge/ALL_RELEASES-34495E?style=for-the-badge" alt="All releases"></a>
<a href="#install-on-android"><img src="https://img.shields.io/badge/INSTALL_ON_ANDROID-3DDC84?style=for-the-badge&logo=android&logoColor=white" alt="Install on Android"></a>
<a href="#install-on-iphone-or-ipad"><img src="https://img.shields.io/badge/INSTALL_ON_IPHONE-000000?style=for-the-badge&logo=apple&logoColor=white" alt="Install on iPhone or iPad"></a>
<a href="#install-on-windows-macos-or-linux"><img src="https://img.shields.io/badge/WINDOWS_·_MAC_·_LINUX-0078D4?style=for-the-badge" alt="Install on Windows, macOS or Linux"></a>
<a href="https://www.instagram.com/can.do.app/"><img src="https://img.shields.io/badge/@CAN.DO.APP-E4405F?style=for-the-badge&logo=instagram&logoColor=white" alt="Follow CanDo on Instagram"></a>
<a href="#build-an-installable-apk"><img src="https://img.shields.io/badge/BUILD_FROM_SOURCE-5D6D7E?style=for-the-badge" alt="Build from source"></a>

<a href="PLAN.md">Roadmap</a> · <a href="CONTRIBUTING.md">Contributing</a>

</div>

CanDo is an open-source, offline-first productivity app for Android, iPhone/iPad, Windows, macOS and Linux, built with React Native (Expo) and SQLite. It features unlimited folders, nested subtasks, Pomodoro timers, habit tracking, calendar views, and local-first privacy with zero artificial paywalls. **Kova**, the built-in AI planning assistant, uses your own API key.

> [!NOTE]
> **Kova's AI doesn't work out of the box.** CanDo has no AI server of its own, so Kova needs an API key from Google Gemini, OpenAI or Anthropic that you add yourself ([setup steps](#set-up-kova-bring-your-own-key)). Gemini has a free tier. Everything else in CanDo works fully without a key, and without one Kova still turns what you type into tasks.

- **Architecture & roadmap:** [PLAN.md](PLAN.md)
- **Database schema:** [DATABASE.md](DATABASE.md)

## Screenshots

**Phone** (Android and iPhone)

<p align="center">
  <img src="docs/screenshots/phone/today.jpg" alt="Today" width="180">&nbsp;
  <img src="docs/screenshots/phone/tasks.jpg" alt="Tasks" width="180">&nbsp;
  <img src="docs/screenshots/phone/calendar.jpg" alt="Calendar agenda" width="180">&nbsp;
  <img src="docs/screenshots/phone/focus.jpg" alt="Focus timer" width="180">&nbsp;
  <img src="docs/screenshots/phone/kova.jpg" alt="Kova" width="180">&nbsp;
  <img src="docs/screenshots/phone/habits.jpg" alt="Habits" width="180">
</p>

**Desktop** (macOS, Windows and Linux)

<p align="center">
  <img src="docs/screenshots/desktop/today.jpg" alt="CanDo on macOS: Today" width="860">
</p>

<table>
  <tr>
    <td align="center" width="33%"><b>Calendar</b><br><img src="docs/screenshots/desktop/calendar.jpg" alt="Calendar week view on macOS" width="280"></td>
    <td align="center" width="33%"><b>Focus</b><br><img src="docs/screenshots/desktop/focus.jpg" alt="Focus timer on macOS" width="280"></td>
    <td align="center" width="33%"><b>Kova</b><br><img src="docs/screenshots/desktop/kova.jpg" alt="Kova on macOS" width="280"></td>
  </tr>
</table>

More in [docs/screenshots](docs/screenshots).

## What's inside

| Tab          | What it does                                                                                                                                                                                                                                          |
| ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Today**    | Progress ring, overdue + today's tasks, one-tap habit check-ins, pinned countdowns, focus minutes                                                                                                                                                     |
| **Tasks**    | Smart lists plus your own **custom smart lists** (rules for status, priority, lists, tags, due date, sort), folders & lists, each list as **List / Board (drag-and-drop Kanban) / Timeline (Gantt)**, Eisenhower Matrix, Countdowns, Stats, Templates |
| **Calendar** | Agenda · Day · Week · Month · Timeline (Gantt), Google Calendar and `.ics` subscriptions, completed-tasks calendar                                                                                                                                    |
| **Focus**    | Pomodoro & stopwatch linked to tasks, ambient sound mixer                                                                                                                                                                                             |
| **Kova**     | AI chat with your task context, one-tap Action Cards, project breakdown, auto-scheduling                                                                                                                                                              |

Tags can carry notes (e.g. _studying_, _extracurriculars_) and open their own page. Home-screen widgets: Today, Focus timer, Progress (7-day chart) and Habits. On tablets the tabs move to a side rail and the app rotates.

**Bring your data:** Settings → Import reads exports from **Todoist, TickTick and Notion** (CSV or the zip they give you) and Markdown checklists. **Share → CanDo** from Gmail, Chrome or any app turns the shared text or link into a task.

**Sync (optional):** Settings → Account & sync creates a CanDo account (email + password) and keeps your phones and tablets in step. Everything is **encrypted on the phone** with your password before upload, so the server only ever stores scrambled data. Settings → Google Calendar can also show your Google calendars (read-only); for a no-sign-in option, paste a calendar's secret iCal link into Settings → Calendar subscriptions.

Tasks also get a custom repeat editor (every N days/weeks/months/years, weekdays, end date or count), voice notes, and manual drag ordering. Calendar adds 3-Day, Multi-Week and Year views. Settings → Backup exports JSON or the raw `.db` file.

Search, Habits and Settings are always in the header; the **+** button (quick add with natural language, a native date/time picker and a dictation button) is on every main screen. Reminders can be timed or tied to a place, come with **Snooze 10m · Snooze 1h · Mark done** buttons, can keep re-firing until you respond, or can go to a webhook (ntfy, Home Assistant, Discord, Slack, or IFTTT/Zapier for email).

## Install on Android

1. On your Android phone, open the [latest release](https://github.com/beshralhaj/CanDo/releases/latest) and download **`CanDo-v….apk`**.
2. Open the file. If Android asks, allow your browser or file manager to **install unknown apps**.
3. Tap **Install**. Updates to the app's code arrive automatically over the air; new releases with native changes come as a new APK you install over the old one (your data stays).

Requires Android 7.0 or newer. CanDo has no ads and no tracking, and an account is optional; your data stays on the phone unless you sign in to sync, and then it leaves the phone only end-to-end encrypted.

## Install on iPhone or iPad

CanDo isn't on the App Store, so the iPhone version is installed by _sideloading_ with your own free Apple ID, the same way many open-source iOS apps are.

1. On a computer, install [AltStore](https://altstore.io) (Mac or Windows) or set up [SideStore](https://sidestore.io), and install it on your iPhone or iPad following its guide.
2. On your iPhone, open the [latest release](https://github.com/beshralhaj/CanDo/releases/latest) and download **`CanDo-v….ipa`**.
3. Open it with AltStore or SideStore (Share → AltStore / SideStore, or **+** in the My Apps tab) and sign in with your Apple ID when asked.
4. On iOS 16 or newer, turn on **Settings → Privacy & Security → Developer Mode** if iOS asks, then restart.

With a free Apple ID the app must be refreshed every **7 days** (AltStore/SideStore do it automatically over Wi-Fi), and at most 3 sideloaded apps can be active. Your tasks stay when it refreshes. Requires iOS 16.4 or newer.

On iPhone everything works except the Android-only parts: home-screen widgets and Google Calendar sign-in (use a calendar's secret iCal link under Settings → Calendar subscriptions instead). Account sync works between iPhone and Android.

The `.ipa` is built by the **iOS build** workflow in GitHub Actions (Actions → iOS build → Run workflow) on a free GitHub-hosted Mac, unsigned.

## Install on Windows, macOS or Linux

Download the file for your computer from the [latest release](https://github.com/beshralhaj/CanDo/releases/latest):

| System | File | How to install |
| --- | --- | --- |
| **Windows** 10/11 | `CanDo-v…-windows-setup.exe` | Run it. Windows may show **"Windows protected your PC"** because the app isn't code-signed: click **More info → Run anyway**. |
| **macOS** 11+ (Apple Silicon & Intel) | `CanDo-v…-macos.dmg` | Open it and drag CanDo to Applications. The first time, macOS blocks it because it isn't notarized: open **System Settings → Privacy & Security** and click **Open Anyway**. |
| **Linux** | `CanDo-v…-linux.AppImage` or `.deb` | AppImage: `chmod +x` it and run it. Debian/Ubuntu: `sudo apt install ./CanDo-v…-linux.deb`. |

The desktop app is the same CanDo in a native window ([Tauri](https://tauri.app)), with its own local database. API keys, your sync session and the app-lock PIN are kept in the system keychain (Keychain, Windows Credential Manager, or the Secret Service on Linux). Sign in to the same account to sync with your phone. Phone-only parts aren't there: widgets, place reminders, Google Calendar sign-in (use a calendar's iCal link instead), fingerprint / Face ID unlock and haptics.

The desktop files are built by the **Desktop build** workflow in GitHub Actions on free GitHub-hosted Windows, Mac and Linux machines. To build one yourself you need [Rust](https://rustup.rs) and Node; then run `npm run desktop:build`.

## Run it in Expo Go

```bash
npm install
```

```bash
npx expo start
```

Then scan the QR code with **Expo Go** on your Android phone (or press `a` for an emulator). Every screen works in Expo Go. A few features need the installed APK because Expo Go doesn't ship their native code; in Expo Go they explain themselves instead of crashing:

| Only in the APK                                  | In Expo Go                                  |
| ------------------------------------------------ | ------------------------------------------- |
| Voice capture                                    | Explains it and suggests keyboard dictation |
| App-icon shortcuts (New task · Today · Ask Kova) | Not shown                                   |
| Home-screen widget “CanDo · Today”               | Not available                               |
| Place reminders in the background                | Checked each time you open the app          |
| Snooze / Mark done from a closed app             | Work while the app is running               |
| Webhook reminders in the background (~15 min)    | Sent while the app is open                  |

See [PLAN.md §6](PLAN.md) for the full table.

**Add the widget (APK):** long-press your home screen → Widgets → CanDo → drag **CanDo · Today** out.

Deep link quick add:

```bash
adb shell am start -a android.intent.action.VIEW -d "cando://add?text=Call%20Sam%20tomorrow%203pm"
```

## Set up Kova (bring your own key)

Kova is off until you add a key. Any usage costs are billed by the provider to your own account; CanDo never sees or charges for it.

1. Open **Settings → Kova AI** (or tap _Add API key_ on the Kova tab).
2. Pick a provider: **Google Gemini**, **OpenAI** or **Anthropic Claude**.
3. Tap **Get a key** to open the provider's key page, create a key, and paste it in. Tap **Save key**.
4. Choose a model (defaults: `gemini-4-hydrogen`, `gpt-6.2-sol`, `claude-sonnet-5-5`) or type any **custom model ID** your key can use.
5. Tap **Test connection**. A green line means you're ready.

Keys are stored only in the device keystore via `expo-secure-store`: never in SQLite, backups or logs, and never displayed in full. Kova sends requests straight from your phone to the provider. Choose what it can see (tasks, lists, habits) with the _Share_ toggles. Without a key, or when offline, anything you type on the Kova tab is parsed locally and offered as a task.

Anthropic requests use the Messages API with `anthropic-version: 2026-10-21` and send no `temperature` / `top_p` / `top_k`.

## Set up accounts and sync (for builders)

Accounts use a free [Supabase](https://supabase.com) project as a dumb, encrypted mailbox. Do this once:

1. Create a free Supabase project.
2. In its **SQL editor**, run [`supabase/setup.sql`](supabase/setup.sql). It creates two tables with row-level security and a `delete_account()` function.
3. **Authentication → URL configuration:** add `cando://account` to the redirect URLs (used by the confirmation and password-reset emails).
4. **Email:** Supabase's built-in email sender only delivers a few emails an hour, and only to your own team's addresses. Either turn off **Confirm email** (Authentication → Sign in / Providers → Email) so sign-up is instant, or add a free SMTP sender such as Brevo or Resend so confirmation and reset emails reach everyone.
5. Put the **Project URL** and the **anon / publishable key** (Project settings → API) in `app.json` → `expo.extra.supabaseUrl` and `expo.extra.supabaseAnonKey`. Both are public by design; row-level security protects the data. Never put the `service_role` key in the app.
6. Build again.

How the encryption works: the password is stretched on the phone (PBKDF2-SHA256, 200,000 rounds, salted with the email) into two keys. One is sent to Supabase as the account password, so Supabase never sees the real one. The other unlocks a random data key that encrypts every sync copy with XChaCha20-Poly1305. Because nobody else holds that key, a forgotten password can't recover the synced copy: the reset deletes it and each device uploads its tasks again. Free Supabase projects pause after a week with no activity; resume them from the dashboard.

## Set up Google Calendar (for builders, optional)

Google Calendar needs an OAuth client that matches the app's signing key. Do this once per build setup:

1. In [Google Cloud Console](https://console.cloud.google.com/), create a project and enable the **Google Calendar API**.
2. Configure the OAuth consent screen (External) with the scope `calendar.readonly`. While the app is in Testing, add the accounts that will sign in as test users.
3. Create an **Android** OAuth client: package `app.cando.mobile`, SHA-1 from `npx eas-cli@latest credentials -p android`.
4. Create a **Web application** OAuth client and put its client ID in `app.json` → `expo.extra.googleWebClientId`, then build again.

Without it, Settings → Google Calendar shows these steps instead of a sign-in button; everything else works.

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
