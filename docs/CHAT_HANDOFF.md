# StormPath — chat handoff (paste into a new agent)

**For Bill:** open `C:\My Apps\StormPath` (not `StormPath - v3` — that path is gone). Point the new chat at this file: `docs/CHAT_HANDOFF.md`. Read `AGENTS.md` + this file before coding.

**Date of this handoff:** 2026-11-23

---

## One-line product

Driving-first multi-route nav (“route command center”): Mapbox map, traffic ETAs, fused weather/radar/DOT hazards. Web = Vite/React; iOS = Capacitor under `web/ios/` + Mapbox Navigation Core. Live store track is **`master`**.

---

## Machine / repo

| Item | Value |
|------|--------|
| Path | `C:\My Apps\StormPath` |
| Remote | `https://github.com/aaronpeck77/StormPath.git` |
| Branch | `master` |
| Local tip (as of handoff) | `ddc585c` — Snap DOT hazard triangles to the drawn guidance line |
| Remote tip | `67f691d` (2026-11-22) — Clarify empty NWS/Road rails as checked-clear, not broken |
| Divergence | **ahead 1, behind 20** vs `origin/master` — do **not** force-push; rebase/merge only if Bill asks |
| App version (package) | **4.22.1** (CarPlay) |
| Gold tips | `gold/2026-10-07-drive-solid`, `gold/2026-09-04-nav-solid` — do not move unless Bill seals |

**First action for a new agent:** `git fetch` then confirm divergence before editing. Prefer working on a short-lived feature branch → PR → `master`.

---

## Standing rules (do not re-litigate)

1. **No push** until Bill says so (batch pushes; save GitHub Actions minutes).
2. **No Netlify / TestFlight / App Store** unless Bill asks. Docs-only commits: `[skip ci]`. Netlify skip: `[skip netlify]` when he asks to avoid a rebuild.
3. **Drive-test gate:** after a TestFlight with real behavior changes, stop stacking features until Bill drive-tests.
4. **Do not build Brain P2** (offline trip download) or **P3** (interstate jam bypass). Do not flip `TRAFFIC_BYPASS_ENABLED`. Jot thinking in `docs/BRAIN_THINKING.md` only.
5. **Never commit** `.env`, Apple certs/keys, Mapbox download tokens.
6. **Shrink `web/src/App.tsx`:** when a task touches a subsystem still living there, extract one hook/component cluster as part of the fix (already extracted: settings/tripPlan stores, `useComputeRoutes`, status banners, map stage, chrome sheets).
7. **Cheap network:** reuse `dedupeRequest` + `routeCache`; don’t re-add dead utils (syncQueue, etc.).
8. **Verify (web):** from `web/`  
   `npm test -- --exclude "src/weatherAlerts/__tests__/nwsUsProvider.integration.test.ts" --testTimeout 20000`  
   then `npm run build:testflight`. Report the excluded NWS integration test.

---

## Recent GitHub progress (caught up 2026-11-23)

Themes already on **`origin/master`** (local may still be missing the last 20):

- **Versions / store:** ladder through 4.20.7–4.20.8 → 4.21.x → **4.22.1** (CarPlay).
- **Drive / Jeff:** Sep-4 gold camera restore; Core owns reroute; yard-line in ground space; Jeff snap on 30-yard line; less dead-zone yank; remount-safe drive.
- **Off-route:** adopt the driver’s road; deviation-as-consent (offer return only when it costs).
- **CarPlay:** fullscreen, route z-order, phone strip, chips, saved-route fit.
- **Wx corridor:** `RouteWxLanes` (SVG → canvas), Open-Meteo backstop, temp/precip hardening; empty NWS/Road rails = *checked clear*, not broken.
- **DOT hazards:** marker pipeline rebuilt — project onto the *painted* focus route / guidance line; construction as Mapbox symbols; leg pick by data fit; quantize projection to stop per-tick thrash.

Local-only commit not on origin: `ddc585c` (DOT snap to guidance line) — remote continued that theme further; reconcile carefully when syncing.

---

## Work from prior Forge chats (context — confirm on tip before assuming it’s in tree)

These were built/discussed around the **4.20.5** era and may already be superseded by later master commits; **grep before redoing**:

| Topic | Intent / files to search |
|-------|---------------------------|
| Jeff camera heal after multi off-route | `mapDriveCamera.ts`, `DriveMap.tsx`, `useDriveCameraHealth.ts` — keep `lastTravel` on resync; preferTravel window; hard snap; no route-alone on temp guidance |
| Jeff puck yard-line drift | `drivePuckHealth.ts` |
| Jeff UI = flash only (no message spam) | `JeffBadge.tsx`, `App.css` |
| Preferred blue route flipping to interstate at GO | `preferBackroads` / `lockedRouteShouldAvoidMotorway`; Core adopt gated by corridor agreement; DIY rejoin must pass avoid-motorway |
| Home cold-start zoom flip | `homeMapFraming.ts`, `useActivityTrailMap.ts` — wait/latch breadcrumb area; don’t force my_location while Plus settles |
| Version bump + push with Netlify skip | pattern: bump + `[skip netlify]` when Bill asks |

**Jeff scope (Bill’s call):** watchdog heal + flash is enough; don’t turn Jeff into a chatty status feed.

---

## Product / ops reminders

- **Winter / ice:** NWS alerts + corridor forecast yes; live pavement / 511 / black-ice **no** — don’t pretend.
- **Radar scale:** Netlify `rainviewer-tile` is launch path. Heavy scale → Cloudflare Worker (`cloudflare/rainviewer-tiles`, `docs/CLOUDFLARE_TILES.md`). Remind only; don’t auto-deploy.
- **Brain:** `docs/BRAIN.md` — P1 graduated; P2 offline / P3 jam bypass parked. Stormy trip-copilot = fence only, not store UI yet.
- **`gh` CLI:** may be missing on Forge PATH; use `git` + GitHub web, or locate `gh.exe` under Program Files.

---

## Docs to prefer

- `AGENTS.md` — Forge continuity / engagement rules  
- `START_HERE.md`, `README.md` — run locally  
- `docs/BRAIN.md`, `docs/BRAIN_THINKING.md`  
- `docs/GOLD_STANDARD.md`, `docs/NATIVE_TRACK.md`  
- `docs/NETLIFY_HOSTING.md`, `docs/BETA_READINESS.md`  
- `web/docs/IOS_APP_STORE.md` — Capacitor / store path  

Run web: `cd web` → `npm install` → `npm run dev` (or `web/RUN_APP.bat`). Need `web/.env` with `VITE_MAPBOX_TOKEN`.

---

## Suggested first question for the new chat

> Read `docs/CHAT_HANDOFF.md` and `AGENTS.md`. Confirm git divergence, then tell me you’re caught up in ≤5 bullets. Do not pull/rebase or push unless I ask.

Then Bill states the actual task.
