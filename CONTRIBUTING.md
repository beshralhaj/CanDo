# Contributing to CanDo

Thanks for helping! CanDo is an offline-first Android productivity app built with Expo (SDK 58), React Native and SQLite. Everything runs on the device; there is no server.

## Setup

```bash
npm install
```

```bash
npx expo start
```

Scan the QR code with **Expo Go**, or use a development build for the native-only features (voice capture, widget, app shortcuts, background geofencing, background reminder actions). See [README.md](README.md) and [PLAN.md §6](PLAN.md).

## Before you open a pull request

All of these must pass:

```bash
npx tsc --noEmit
```

```bash
npm run lint
```

```bash
npm run check:db
```

```bash
npm run check:nlp
```

```bash
npm run check:perf
```

```bash
npx expo-doctor
```

`check:db` runs the real migrations and repositories against Node's built-in SQLite, `check:perf` seeds 50,000 tasks and times every screen's queries (with and without planner statistics), and `check:nlp` covers the quick-add parser.

## House rules

- **Packages:** add them with `npx expo install <package>` so versions match the SDK. Prefer Expo modules. A package with native code must not crash Expo Go: load it with `requireOptionalNativeModule` or a guarded dynamic `import()`, and explain the APK requirement in the UI (see `src/features/voice/useVoiceCapture.ts`).
- **Native config:** `android/` and `ios/` are generated. Configure native behaviour in `app.json` and config plugins only.
- **Database changes:** never edit an existing migration. Add a new one to `MIGRATIONS` in `src/db/schema.ts`, document it in [DATABASE.md](DATABASE.md), and extend `scripts/db-check.ts` (the v2 → latest upgrade test must keep passing). New user tables that should sync go in `SYNCED_TABLES`.
- **Writes:** go through the repositories (`src/features/**/…Repository.ts`) inside a transaction, and call `logActivity` for user-visible changes. Screens use `useDbQuery` for reads and `useMutation` for writes, so notifications, widgets and lists refresh automatically.
- **Secrets:** API keys live only in `expo-secure-store` (`src/features/ai/keyStore.ts`). Never write a key to SQLite, kv-store, logs, backups or error messages. `scripts/kova-check.ts` asserts this.
- **Style:** TypeScript strict, single quotes, 160-column lines (`npx prettier --single-quote --print-width 160`). Routes live in `src/app/` (Expo Router); keep components, hooks and logic outside it.
- **Accessibility:** every pressable needs an `accessibilityRole` and label; drag-and-drop always has a non-drag alternative (the board's arrows and "Move to…" sheet, the list's Move up/down).

## Project map

| Path | What lives there |
|---|---|
| `src/app/` | Screens (Expo Router) |
| `src/components/` | Shared UI (`ui/` primitives, `task/`, `calendar/`) |
| `src/features/` | Domain logic and SQLite repositories, one folder per feature |
| `src/db/` | Schema, migrations, preferences, activity log |
| `src/background/` | Task-manager tasks (notification actions, geofences, periodic webhooks) |
| `src/widget/` | Android home-screen widget |
| `scripts/` | Node checks, icon and sound generators |

## Reporting bugs

Open an issue with your Android version, whether you use Expo Go or the APK, and the steps to reproduce. Never paste an API key into an issue.
