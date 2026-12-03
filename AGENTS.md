# StormPath Android — agent handoff

This is the **Android local checkout** of the single StormPath repository. The one-repo/two-folder arrangement exists so iOS and Android sessions do not share a working tree or overwrite each other's uncommitted work.

## Platform workflow — read first

StormPath is one product with two platform shells. Read `docs/PLATFORM_WORKFLOW.md` before touching shared code. It defines the ownership boundaries, shared-code rules, sync checkpoints, and the reason Bill should not have to keep iOS and Android chats manually synchronized.

## Repository and workspace facts

- GitHub repository: `aaronpeck77/StormPath`
- This checkout's branch: `android/scaffold`
- Android local Forge path: `C:\Users\ACCESS\Documents\TestDrive\StormPath-Android`
- iOS local Forge path: `C:\Users\ACCESS\Documents\TestDrive\StormPath-iOS` — do not edit it from Android sessions
- Old transition/backup folder: `C:\Users\ACCESS\Documents\TestDrive\StormPath` — leave alone unless Bill explicitly asks
- Temporary mirror repository `aaronpeck77/StormPath-Android` is deprecated. Do not use it as a remote unless Bill explicitly revives that plan.

## Critical architecture warning

This branch contains the full StormPath tree, not a truly independent Android-only codebase. Roughly 95% of the product is the shared web bundle in `web/`; Android adds the Capacitor shell and native bridges. Shared web changes can affect iOS behavior even when made from the Android checkout. Sync or merge shared code deliberately and only when Bill asks. If this branch is ever merged toward `master`, reconcile this Android-specific `AGENTS.md` rather than blindly overwriting the iOS/master guidance.

## Rules of engagement

- Do **not** push unless Bill explicitly asks.
- Work on `android/scaffold` in this checkout unless Bill says otherwise.
- Do not checkout or edit `master` in this Android folder.
- Do not touch the iOS checkout from Android sessions.
- Do not merge toward `master` or delete/rename branches unless Bill explicitly asks.
- Do not trigger Netlify, TestFlight, App Store, or production deploys.
- Never commit `.env`, keystores, passwords, service-account JSON, or signing secrets.
- `web/.env` is expected locally for Mapbox/weather keys and must remain untracked.
- Use `[skip ci]` for documentation-only commits when appropriate.
- TestFlight CI is for `master`; Android debug CI is `.github/workflows/android-build.yml` on `android/**` branches.

## Current Android state

Read `docs/ANDROID_HANDOFF.md` first. Current state:

- Android Capacitor shell and Kotlin bridges are implemented.
- Emulator guidance, speech, device-motion, back/lifecycle handling, narrow-phone portrait fixes, and very-short-landscape Drive fixes are implemented.
- Debug CI exists in `.github/workflows/android-build.yml`.
- Offline trip packs are not implemented.
- Real Play signing key, Play/AdMob/RevenueCat console setup, and real-phone testing remain Bill/account gates.

Useful local paths:

- Stable low-resolution emulator launcher: `web/RUN_ANDROID_EMULATOR_SW.bat`
- Experimental host-GPU emulator launcher: `web/RUN_ANDROID_EMULATOR_LP.bat` — use cautiously; it has produced white frames/CDP stalls.
- Bill's sideload APK is currently copied to `C:\Users\ACCESS\Downloads\StormPath-android-debug.apk` on Forge, but that file is outside git and can become stale.

## Verification commands

From `web/`:

```bash
npm test -- --exclude "src/weatherAlerts/__tests__/nwsUsProvider.integration.test.ts" --testTimeout 60000
npm run build:testflight
npx cap sync android
```

From `web/android/` with Java 21 available:

```bash
./gradlew assembleDebug
./gradlew assembleDebug -PstormpathDebugAbi=arm64-v8a
./gradlew bundleRelease
```

The excluded NWS integration test requires live NWS alert data; report that exclusion. Image-render tests can exceed shorter timeouts under load.

## Console/account boundaries

Bill handles Google Play Console, AdMob, RevenueCat, identity verification, public store forms, and final legal/data-safety answers. Use `docs/ANDROID_PLAY_CONSOLE_WORKSHEET.md` as the worksheet. Do not type or store real passwords in chat, git, screenshots, or documentation.
