# StormPath Android Port — Session Handoff

You are picking up a **brand-new Android port** of StormPath. This document is your complete briefing. Bill Peck is the owner — a non-coder solo founder; communicate in plain language, be honest about tradeoffs, and never push or deploy without his explicit say-so.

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
- Android Studio is NOT yet installed as of this writing — installing it is step zero.
- Mapbox account already exists with tokens; the secret downloads token is in GitHub secrets (`MAPBOX_DOWNLOADS_TOKEN`).

## Working style Bill expects

- Honest, direct, plain language. Disagree when warranted.
- Small verified steps: tsc + tests green before every commit.
- Don't refactor untouched subsystems.
- One standing rule from AGENTS.md: when touching a subsystem inside the large `web/src/App.tsx`, extract one cluster per task into its own hook/component — but never refactor for its own sake.
- Bill test-drives changes on real roads before big feature merges — respect the drive-test gate.

## First message back to Bill

Confirm you've read this, then start step zero: check whether Android Studio/SDK is installed, and report what the install situation is before downloading anything large.
