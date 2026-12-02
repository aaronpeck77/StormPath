# StormPath Android Port — Session Handoff

You are picking up the **Android port** of StormPath. This document is your complete briefing. Bill Peck is the owner — a non-coder solo founder; communicate in plain language, be honest about tradeoffs, and never push or deploy without his explicit say-so.

## Repository/workspace layout — 2026-12-01: read this first

StormPath is back to **one GitHub repository**: `aaronpeck77/StormPath`. Platform sessions are separated by local working trees, not by repository. Android work happens in `C:\Users\ACCESS\Documents\TestDrive\StormPath-Android` on branch `android/scaffold`; iOS/master work happens in `C:\Users\ACCESS\Documents\TestDrive\StormPath-iOS` on `master`. The temporary mirror repository `aaronpeck77/StormPath-Android` is deprecated and should not be used. This Android branch still contains the full tree: most product behavior is the shared web bundle in `web/`, so shared web changes can affect iOS. Sync, merge, or cherry-pick shared code deliberately and only when Bill asks.

## Current status — 2026-11-30: read this before the original plan

**Do not restart at step zero.** The Android shell, native navigation bridge, small native bridges, monetization plumbing, CI debug workflow, and release-signing plumbing are already implemented and emulator-verified on branch `android/scaffold`. The branch is the Android working branch in the single StormPath repository and has **not** been merged toward the iOS `master` track.

Local commits so far, oldest to newest:

- `d785f36` — Capacitor Android shell in `web/android` with permissions, branding, package `com.aaronpeck.stormpath`, and debug-safe sample AdMob id.
- `78b6bd5` — Ubuntu-only `.github/workflows/android-build.yml` for debug APK validation on `android/**` or manual runs.
- `ec1ab98` — Kotlin Mapbox Navigation Core bridge (`startActiveGuidance`, route geometry/progress events, reroute, horizon, pose/follow-cam helpers, replay simulation) plus Android engagement in `useNativeNavSession`.
- `6417856` — CI debug ABI trim.
- `23130af` — Kotlin speech, device-motion, and Play store-review bridges.
- `736895c` — platform-aware RevenueCat and AdMob Android key plumbing.
- `6ab1c28` — notification-permission request for guidance; Mapbox supplies the merged location foreground service.
- `5e0b034` — Android `versionName`/`versionCode` sync script wired into CI.
- The commit containing this handoff update — secure release-signing plumbing. It reads either `web/android/keystore.properties` (`storeFile`, `storePassword`, `keyAlias`, `keyPassword`; use forward slashes in Windows paths) or the `STORMPATH_UPLOAD_KEYSTORE`, `STORMPATH_UPLOAD_STORE_PASSWORD`, `STORMPATH_UPLOAD_KEY_ALIAS`, and `STORMPATH_UPLOAD_KEY_PASSWORD` environment variables. Real keystores/passwords stay out of git; unsigned release builds still work when no signing config exists.

Verified state on 2026-11-30:

- Web suite: 240/240 files, 1,566/1,566 tests passed with `--testTimeout 60000`; the live-NWS integration test remains intentionally excluded. A 20s run hit the known image-render timeout under load, so use the larger timeout on Forge.
- `npm run build:testflight` passed.
- `npx cap sync android` sees all 10 Android plugins, including the four custom StormPath Android bridges.
- `./gradlew assembleDebug bundleRelease` passed with Java 21.
- Release-signing plumbing was proven with a throwaway temporary keystore: the test AAB gained the expected `META-INF` signature entries, then the temporary key was deleted. No real upload key exists yet.
- Emulator direct native-guidance simulation returned `ok:true`, one `routeChanged`, repeated `progress` events, `onRoute:true`, `horizonReady:true`, live speed/heading/position, and clean stop.
- Emulator plugin smoke: TTS `speak` returned `spoke:true` and uses navigation-guidance audio focus; `stop`/`isSpeaking` work; one-shot speech recognition returned safely with an empty transcript in the emulator; device motion returned `unknown` or `still` depending on emulator sensor state; Play review returned `ok:false`, expected before a real Play listing.
- The merged manifest contains Mapbox's `NavigationNotificationService` with `foregroundServiceType="location"`, plus `POST_NOTIFICATIONS`, location, activity-recognition, microphone, and AdMob-related permissions. Emulator notification permission is granted.

Android hardening update later on 2026-11-30:

- Hardware/gesture Back is now handled with `@capacitor/app`: open sheets/search close first; at the planning root the app exits; during active navigation it minimizes instead of destroying the WebView session.
- The invisible empty search-suggestion list was consuming Escape/Back forever at the root. `SearchBar` now only marks the list open when actual rows or a loading row exist, with regression coverage.
- Emulator audit passed: About sheet closed on Back while staying in-app; root Back reached the launcher; rotation resized the map correctly in landscape and portrait; background/resume preserved the live WebView; active UI navigation continued native progress in the background and resumed the same activity after Back-minimize/relaunch.
- Full verification after the change: 241/241 test files and 1,574/1,574 tests passed with the same live-NWS exclusion; `npm run build:testflight`, `npx cap sync android` (11 plugins), and `./gradlew assembleDebug` passed.
- `docs/ANDROID_PLAY_CONSOLE_WORKSHEET.md` now gives Bill a no-account-access setup worksheet for Play, signing custody, AdMob, RevenueCat, store copy, and data-safety answers. `web/public/privacy.html` was made Android-aware and now reflects the current Android non-personalized-ad behavior.

Small-phone Android UI pass later on 2026-11-30:

- The host-GPU low-resolution emulator (`StormPath_Pixel_LP`) rendered the first home screen but then produced white frames and ADB/CDP stalls after sheet interactions. Treat it as experimental only. A more stable low-resolution software-rendered emulator named `StormPath_Pixel_SW` was created instead; use `web/RUN_ANDROID_EMULATOR_SW.bat`. It is slow to cold-boot (around 100 seconds on Forge) but remained usable for screenshots and CDP audit at 360x708 CSS px.
- First-run safety notice was badly compressed on a narrow phone: text wrapped into a tall sliver and the OK button was clipped. The banner now uses the available width and wraps actions cleanly.
- Android WebView reported no bottom safe-area inset, so the Mapbox logo/attribution strip printed through the bottom toolbar and collided with the Drive speed readout. Android native builds now restore the small attribution strip on narrow screens; emulator screenshots show the logo below the toolbar and Drive speed readable.
- Expanded Advisory did not consume Escape, so Android Back minimized the whole app instead of closing the panel. Advisory now closes on Escape; verified on emulator that Back closes the expanded advisory, keeps StormPath foregrounded, and leaves the active drive running.
- Very short Android landscape (about 308 CSS px tall on the software Pixel after system bars) clipped the Drive "Then" instruction and overflowed the bottom chrome. Android-only compact landscape rules now keep the full turn card, control row, and bottom toolbar inside the viewport; emulator verification showed `scrollHeight === clientHeight` for the guidance slot and outer landscape stack, with the complete next instruction visible.
- `docs/ANDROID_SIDELOAD.md` plus `web/PREPARE_ANDROID_PHONE_APK.bat` prepare Bill's simple USB-file-transfer install path for a Wi-Fi-only Android phone. An arm64 debug APK was copied to `C:\Users\ACCESS\Downloads\StormPath-android-debug.apk` and verified to contain only `arm64-v8a` native libraries.

Known gaps, limits, and CI status — do not overclaim:

- Android offline trip packs are not implemented; `startTripPack` rejects. Assessment on 2026-11-30: this is not a small Kotlin copy. Android needs (1) a Maps SDK tileset descriptor or another supported source for TileStore descriptors, (2) TileStore trip/home region load-estimate-cancel-remove-status methods, (3) Navigation predictive-cache/offline-routing configuration, and (4) a clear separation from the WebView map tile cache because native TileStore tiles do not automatically feed Mapbox GL JS. Do not rush this into the first internal build without a real-device offline test plan.
- Android Auto / car-session is intentionally out of scope.
- The first Android CI run passed on GitHub in 3m55s after the branch push (`Android Build` run `46493423819`) and uploaded the debug APK artifact.
- Emulator testing cannot prove real GPS, battery, backgrounding, audio ducking in a car, or Play review behavior. Bill eventually needs a real Android phone.
- Full all-ABI release AAB was about 81 MB locally; Play serves device-specific splits from it. An earlier arm64-only verification build was about 34 MB.

Bill-only gates before Play or public testing:

1. Decide whether/when `android/scaffold` should merge toward `master`. Do not decide this for him; merging to `master` can trigger the expensive iOS pipeline.
2. Create/verify a Google Play Console account ($25 one-time) and complete Google's identity requirements.
3. Create the Android upload signing key, choose custody/password storage, and back it up safely. Play App Signing reduces the catastrophic-loss risk, but the upload key still matters. After it exists, put local credentials in ignored `web/android/keystore.properties` or CI secrets.
4. Create the Android app in AdMob, then one banner unit; set `ADMOB_APPLICATION_ID_ANDROID` and `VITE_ADMOB_BANNER_UNIT_ID_ANDROID` in local/CI environments.
5. Configure the Android app in RevenueCat, create/import Play subscription products, attach them to entitlement `plus` and a current offering, then set `VITE_REVENUECAT_API_KEY_ANDROID`.
6. Complete Play Console policy/data-safety/content forms. The merged permission list includes precise location, foreground location service, notifications, microphone, and activity recognition, so the declarations must be answered honestly.
7. Provide or borrow a real Android phone for drive testing before any store launch.

The sections below are the original handoff/plan and remain useful background, but the status above supersedes stale setup statements.

## The mission

Build the Android version of StormPath, **phone-only** (Android Auto is a separate future project, explicitly out of scope). Target: as far as possible within roughly one week of intensive work — ideally a running emulator build with the navigation experience working. Bill has **no Android phone yet**; all testing happens on the Android emulator on his Windows PC ("Forge"). The emulator can replay GPX/KML routes as simulated GPS drives — use that for drive testing.

## What StormPath is

Driving-first navigation app: multi-route compare, traffic-aware ETAs, fused weather/radar/DOT-hazard intelligence along the route, voice copilot, offline corridors. iOS version is live on the App Store; see `docs/BRAIN.md` for the competitive analysis (niche: Weather on the Way, Drive Weather — all competitors have Android, StormPath doesn't; that's the motivation).

## Architecture — read this first

- **~95% of the app is the shared web bundle** in `web/` (Vite + React + TypeScript + Mapbox GL). All UI, routing, weather fusion, hazards, offline logic is TypeScript running in a WebView.
- **iOS is a Capacitor wrapper** (`web/ios/`) plus 5 custom local plugins in `web/plugins/`.
- Capacitor config: `web/capacitor.config.ts` — appId `com.aaronpeck.stormpath` (reuse for Android), webDir `dist`.
- Repo root: `C:\Users\ACCESS\Documents\TestDrive\StormPath` — note this is NOT the `C:\My Apps` path mentioned in AGENTS.md; that file is stale on paths. Trust this document.

## The port inventory (established Nov 29 2026 — verified facts, don't re-litigate)

**Already cross-platform, zero work:** `@capacitor/geolocation`, `network`, `preferences`, `keep-awake`, AdMob, **RevenueCat subscriptions** (`@revenuecat/purchases-capacitor`).

**Five custom plugins, ALL iOS-only** (Package.swift + ios/ dirs, no android/ dirs):

| Plugin | Used in | What it does | Android plan |
|---|---|---|---|
| `@stormpath/mapbox-navigation` | 6 src files | THE critical one. Bridges Mapbox Navigation Core native: snap-to-road, progress, off-route, reroute events, native follow-cam, pose hold. README in plugin folder documents the small API surface (startActiveGuidance/progress events/stop). | Kotlin port using Mapbox Nav Core for Android — same concepts, a port not an invention. THE long pole of this project. Android additionally REQUIRES a foreground service for navigation. |
| `@stormpath/speech` + `src/services/stormpathSpeech` | 6+3 files | Voice guidance TTS | Small Kotlin plugin over Android TTS, or degrade to WebView speechSynthesis initially |
| `@stormpath/device-motion` | 1 file | Drive detection | Small Kotlin plugin (activity recognition) or degrade |
| `@stormpath/store-review` | 1 file | SKStoreReviewController prompt | Trivial: Play in-app review API, or skip initially |
| `@stormpath/car-session` | 1 file | CarPlay | N/A — Android Auto out of scope |

**Key escape hatch, verified in code:** `web/src/nav/useNativeNavSession.ts` line ~110 — the native nav session only engages when `Capacitor.getPlatform() === "ios"`. Everywhere else (browser dev, and Android by default) the app already runs a **JS geolocation drive mode**. This means the Android app will RUN immediately after scaffolding, in degraded-drive mode. The Kotlin nav bridge is what makes it shippable — the native bridge exists on iOS precisely because the JS fallback isn't good enough for real driving.

## The plan (sequenced)

1. **Scaffolding (target: day 1-2):** `npx cap add android` in `web/`, AndroidManifest permissions (location fine/coarse, foreground service, POST_NOTIFICATIONS), app icon/splash, `npx cap sync`. Install Android Studio + emulator on Forge. Get the app running in the emulator in JS-drive mode. Verify: map renders, route planning works, advisory/forecast surfaces work.
2. **CI workflow:** copy `.github/workflows/ios-build.yml` pattern into an Android workflow on **Linux runners** (ubuntu-latest — 1x minutes vs macOS 10x, much cheaper). Builds APK first, AAB later for Play.
3. **Kotlin nav bridge (the long pole):** port `@stormpath/mapbox-navigation` to Android. Same event contract so ZERO web-side changes — the JS already consumes `progress`/`routeChanged`/`arrived` events; make Android emit the identical shapes. Requires Mapbox secret token handling in Gradle (`MAPBOX_DOWNLOADS_TOKEN` already exists as a GitHub secret). Foreground service with notification during active guidance — Android hard requirement.
4. **Small plugins:** speech, device-motion, store-review — in priority order speech first.
5. **Play pipeline:** Google Play Console account is $25 one-time (Bill handles). Internal testing track is easier than TestFlight. Generate signing key — BACK IT UP, losing it is catastrophic.

## Repo rules — non-negotiable

From AGENTS.md, still in force:

- **Never push without Bill's explicit say-so.** Batch local commits; he decides when to push.
- **CRITICAL for this project: every push to `master` fires a macOS iOS TestFlight build** (~21 min of 10x-rated minutes). Android work MUST happen on a feature branch (suggest `android/scaffold` or similar) and only merge to master when Bill decides. Never casually merge.
- Use `[skip ci]` in docs-only commits.
- Netlify deploys are credit-conserved — don't trigger them.
- **Gold standard tags** (`gold/current`) are sealed known-good — never move them.
- Never commit secrets, `.env`, or signing keys. `web/.env` has `VITE_MAPBOX_TOKEN` (exists locally, not in repo).
- The iOS app is mid-test-cycle: a speed-limit feature is awaiting Bill's drive test, and letter-style advisory headers await his review. Do not expect fast merges to master; don't entangle Android work with iOS fixes.

## Verification commands (run from `web/`)

```bash
npx tsc --noEmit
npm test -- --exclude "src/weatherAlerts/__tests__/nwsUsProvider.integration.test.ts" --testTimeout 20000
npm run build:testflight   # production web bundle build
```

The excluded test needs live NWS alerts — report its exclusion, that's expected. Image-render tests can exceed default 5s timeout under parallel load.

## Environment facts

- Windows PC, bash shell available. Node LTS installed. Dev server: `cd web && npm run dev` → http://localhost:5173
- GitHub CLI (`gh`) is authenticated. Repo: `aaronpeck77/StormPath`.
- Apple signing keys live OUTSIDE the repo in `C:\My Apps\` — irrelevant for Android but don't touch.
- Android Studio, Java 21, the Android SDK, and the `StormPath_Pixel` x86_64 emulator are installed on Forge. SDK root: `%LOCALAPPDATA%\Android\Sdk`.
- Experimental emulator `StormPath_Pixel_LP` also exists: 720x1600 @ 320dpi, 2 GB RAM, hardware GPU (`host`). It is separate so the original `StormPath_Pixel` remains untouched. Shortcut: `web/RUN_ANDROID_EMULATOR_LP.bat`. First smoke test rendered StormPath correctly, but host-GPU emulator sessions can stall briefly during rotation/ADB resets; treat it as experimental until it survives longer use.
- Mapbox account already exists with tokens; the secret downloads token is in GitHub secrets (`MAPBOX_DOWNLOADS_TOKEN`). The Navigation Core Maven artifacts used by the Android bridge are currently publicly resolvable, but keep the token available in case Mapbox changes that.

## Working style Bill expects

- Honest, direct, plain language. Disagree when warranted.
- Small verified steps: tsc + tests green before every commit.
- Don't refactor untouched subsystems.
- One standing rule from AGENTS.md: when touching a subsystem inside the large `web/src/App.tsx`, extract one cluster per task into its own hook/component — but never refactor for its own sake.
- Bill test-drives changes on real roads before big feature merges — respect the drive-test gate.

## First message back to Bill

Confirm you've read this, then start step zero: check whether Android Studio/SDK is installed, and report what the install situation is before downloading anything large.
