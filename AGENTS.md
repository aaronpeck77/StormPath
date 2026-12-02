# StormPath Android — agent handoff

This repository is the **Android-only workspace** for StormPath. It was split from the iOS StormPath GitHub repository on 2026-12-01 so iOS sessions do not confuse Android branches, workflows, or commits with the live iOS track.

## Repository facts

- GitHub: `aaronpeck77/StormPath-Android`
- Default/working branch: `android/scaffold`
- Local Forge path: `C:\Users\ACCESS\Documents\TestDrive\StormPath-Android`
- Original iOS repository: `aaronpeck77/StormPath`
- The Android branch was deleted from the original iOS GitHub repository only after this repository was verified at the same commit.

## Critical architecture warning

This is a mirror/fork of the full StormPath tree, not a truly independent Android-only codebase. Roughly 95% of the product is the shared web bundle in `web/`; Android adds the Capacitor shell and native bridges. Shared web fixes made in the iOS repository do **not** automatically appear here. Sync shared code deliberately and only when Bill asks; do not casually merge or cherry-pick without understanding which iOS behaviors are mid-test.

## Rules of engagement

- Do **not** push unless Bill explicitly asks.
- Work on `android/scaffold` in this repository unless Bill says otherwise.
- Do not merge toward `master` or touch the iOS repository from Android sessions.
- Do not trigger Netlify, TestFlight, App Store, or production deploys.
- Never commit `.env`, keystores, passwords, service-account JSON, or signing secrets.
- `web/.env` is expected locally for Mapbox/weather keys and must remain untracked.
- Use `[skip ci]` for documentation-only commits when appropriate.

## Current Android state

Read `docs/ANDROID_HANDOFF.md` first. As of the split:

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
