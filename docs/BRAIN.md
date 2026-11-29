# StormPath Brain (Forge)

**What this is:** A living notebook on Forge for Bill + AI coding agents. It holds ideas, research, and connections so we can improve StormPath over time.

**Oct 24, 2026 update (Bill):** The working agent is now **Devin** (Devin Desktop), not Cursor. Same rules apply — read this file, append short thinking notes to `docs/BRAIN_THINKING.md`, build Brain ideas only when Bill asks.

**What this is not:** Not a feature inside the app. Not a runtime service. Nothing here is “plugged into” TestFlight or the App Store unless Bill later asks to *build* a specific idea into product code.

**How we use it**

- Capture ideas (even half-formed) so they don’t get lost between chats
- Link related thoughts (weather UX ↔ route advisory ↔ tiers ↔ map behavior)
- When Bill is ready to ship a change, pick an idea out of Brain and implement it in `web/` / docs as usual
- Active ship / bugfix work stays in chat and code — Brain is for *later* and *thinking*
- **Keep thinking** the way people do: while other work is open, jot connections in `docs/BRAIN_THINKING.md`. Do not wait for Bill to say “work on Brain.” Do not install P2/P3 from those notes.

**Current product focus (Oct 24, 2026):** **`master` is the single live track.** `native/drive` was merged into `master` on Oct 24, 2026 at Bill’s request so the latest native work + Devin’s perf utilities could go to TestFlight together. The old dual-track rule below no longer applies — the native experiment succeeded and graduated. TestFlight builds trigger on push to `master` (and manual workflow_dispatch). **Priority 2** (revisit later): Download this trip for offline. **Priority 3** (revisit later, keep — this one sells): interstate / freeway jam bypass. See `docs/NATIVE_TRACK.md` for history.

### Former dual track (resolved Oct 24, 2026)

| Track | Branch | What happened |
|-------|--------|---------------|
| Live App Store / gold-restore web Drive | `master` | Now carries everything — master is the live line. |
| Native Drive (P1) | `native/drive` | Soak succeeded → merged into `master` Oct 24, 2026. Branch kept on remote for history; daily work is on `master` or short-lived feature branches (e.g. `devin/…`). |

*Why the rule existed (archive):* When `native/drive` started, Bill didn’t know if the native nav experiment would beat the web Drive, so master was protected from it. The experiment won — native following is now the product.

### Stability gate (store path — leave alone for now)

Store binary accepted ~Sep 11, 2026 (4.20.8). Soak testers. Do not bump / resubmit unless Bill asks.

- [x] App Store path clear — **4.20.8** accepted ~Sep 11, 2026
- [ ] Testers like the store build (people, not more weather)
- [ ] Alternate route at Go stays locked in Drive (store / `master`)
- [ ] No show-stopper crashes on a real drive (store)

---

## Priority 1 — Native-feel navigation (GRADUATED Oct 24, 2026)

**Resolved:** The native Drive soak succeeded. `native/drive` was merged into `master` Oct 24, 2026 and is what TestFlight ships now. Daily Drive work happens on `master` or short-lived feature branches.

*Original notes (archive):*

**Bill’s call (Sep 11, 2026):** Store version is good enough to leave alone. What’s missing is **following** — puck on screen, cam that does not freeze or fly to Canada — vs Apple / Google / Waze. Thicken the **native shell**; keep web for weather, Route info, About.

**Do not:** throw away the Capacitor/web app. Do not rewrite About/weather in SwiftUI. ~~Do not merge this into `master` or ship store from this branch until Bill says the soak is better than gold.~~ *(resolved — merged Oct 24)*

### Build order

1. **Native last-good pose** — done (`DrivePoseHold` + `nativeDrivePoseHold.ts`).
2. **Native follow-cam owner** — done (`DriveFollowCam` + DriveMap slave apply).
3. **Native puck overlay** — done (`DrivePuckOverlay`, heading-up, 30-yard line).
4. **Native map under chrome** — in TestFlight soak (`DriveNativeMap` / `NavigationMapView`). Core prepares the locked corridor before Go, owns the Drive line / puck / reroute, predictive-caches tiles along the trip. Not a SwiftUI rewrite of About/weather.

**Bill (Sep 12, 2026):** TestFlight this branch to soak. Do **not** send this train to the App Store until 4.20.8 is actually live on the store and he decides the native soak is better.

Existing plugin: `web/plugins/stormpath-mapbox-navigation/` (`StormpathMapboxNavigationPlugin.swift`).

### How to work this idea

```bash
git fetch origin
git switch native/drive
```

Cue phrases: *“open Brain P1”* (already open), *“TestFlight this native branch”* (only when Bill asks), *“offline trip download”* (P2 — do not build until he asks), *“interstate jam bypass”* (P3 — do not build until he asks).

---

## Priority 2 — Download this trip for offline (OPEN Oct 24, 2026)

**Bill’s call (Oct 24, 2026):** OPEN — build it. Real-world failures Oct 24: could not plan or see puck starting a trip in a park dead zone; WiFi→cell handoff in driveway caused goofy map (43 camera write fails). User mental model: GPS keeps working, last map+route should keep working too. Correct — GPS is satellite, not cellular.

**The spec (agreed Oct 24):**

| Layer | What | Size |
|-------|------|------|
| Route skeleton | Polyline, turn list, ETA, distance — the WHOLE trip even 3-day | Tiny (~KB), always kept |
| Tile corridor | Map + nav tiles, **lead window ~100-200mi ahead** — NOT the whole corridor on long trips | Bounded, slides forward as data returns |
| Overview tiles | Low-zoom tiles covering the whole route so zoom-out shows it | A handful of tiles, cheap |
| Home region | ~50mi around home, always-on, auto-refresh on WiFi ~weekly | User-toggled in About, shows MB estimate |

**Dead-zone cold start (the park scenario):** boot must restore cached map region + saved trip (`tripCache.ts`/`useActiveTripCache`) + puck FIRST, before network. Show "Offline — saved trip ready" + "Return home" (`returnTripLeg.ts` already exists — reverse saved geometry, zero API calls). Nav-tile packs let Core compute NEW routes offline inside cached regions.

**Idle shutdown is compatible:** TileStore + IndexedDB trip cache are both on-disk — survive hard kill, phone off, restart. Battery fix (exit when backgrounded + no active route) does not break this model; locked route keeps app alive.

**Stops are refresh points:** gas/food/hotel = natural moments data returns; sliding window refreshes then, not continuously.

**What it is not:** "Download the US." Not full StormPath-offline — weather/radar/NWS/live traffic still need network. Planning a brand-new route still needs either data OR nav tiles covering both endpoints.

**Phone safety:** bounded working set — don't decode/hold far-ahead geometry; bounded tiles = bounded memory = cool phone.

**What it is:** After a route is planned (on Wi‑Fi), a StormPath control: **Download this trip**. Native `TileStore` saves a **corridor tube** around the locked A/B (plus a bit around start/end) — map tiles + navigation tiles — so Core can follow and reroute with no cell. When the trip ends, offer **Remove downloaded trip**.

**What it is not:** “Download the United States.” That blows Mapbox’s ~750 tile-pack cap and fills the phone. Not a full StormPath-offline mode — weather, radar, NWS, live traffic, and search still need the network.

**Why it waits:** P1 has to own the Drive line first. A download button in front of the old thinned web polyline would not retain anyone. Needs a real UI (size estimate, progress, cancel, storage warning) and native iOS work the web map cannot do.

**Build notes (when Bill opens this):**

- Corridor geometry, not a state/country bbox. Highway zoom in the middle, street zoom near start/end if size is huge.
- Wi‑Fi preferred. Show “about X MB / ~N minutes.”
- Use the same Mapbox Navigation `TileStore` already created by Core (`tilestoreConfig.navigatorLocation.tileStore`).
- Predictive cache (already on after Go) stays; this is the *before you leave driveway* pack.
- **Already shipped, do not rebuild:** the in-drive **Drive-zoom warm** (`web/src/map/driveZoomTileWarm.ts`, Sep 19 2026) keeps the next ~8 mi warm at z15–16 while driving. That is the cheap half of offline and it is done. P2 is the *pre-trip pack with UI* — size estimate, progress, cancel, remove — not a bigger sliding window.
- Web / Netlify: no-op. Phone only.

Cue phrases: *“open Brain P2”*, *“offline trip download”*, *“download this trip.”*

---

## Priority 3 — Interstate / freeway jam bypass (KEEP — revisit later)

**Bill’s call (Sep 12, 2026):** Shelf it for now. **Do not install** on the current native Drive soak. He **really wants this in the app eventually**. A smooth detour around a line of traffic you could sit in for hours is what sells StormPath to people who live on interstates and freeways.

**What it is:** While driving the locked highway, detect a backup / blockage **ahead in time to act**, then offer (and later optionally auto-take) a **surgical hop**: off before the jam, around on surface streets, **back on the same highway past the cause**. Not “recalculate the whole trip to dest.” Not off-route recovery after you already left the road.

**What it is not:** Everyday rush-hour red segments. Weather-cell chasing. Waze-style crowd reports (we do not have that feed). Auto-yanking at 70 mph onto an exit you cannot make.

**Why it waits:** P1 has to own the Drive line first (Core after Go). The last web bypass fight was real: `TRAFFIC_BYPASS_ENABLED` is **false** because A/B compare + locked-corridor swaps fought off-route reroute. Doing the same from web while Core owns snap / line / reroute will fight again. Build this **into Core’s corridor**, or as a Core-approved alternate, not a second web polyline.

**Why it matters (keep this):** Interstate travelers will forgive a lot if you get them **off a two-hour standstill**. That is retention, not a nice-to-have weather graph.

### Already in the repo (do not rewrite from zero)

- Detect: Mapbox live traffic / incidents / closures on the locked line (`useTrafficOverlayFetch`, ~90 s poll; slower on long trip / data saver).
- Offer window: ~5 mi ahead, ~6 min / up to 8 mi at interstate speed (`earlyApproachMaxMetersForSpeed`). Refuse if you have under ~30 s to the jam.
- Surgical math: `computeSurgicalBypassWindow` — plenty = exit ~2 mi before, rejoin ~3 mi past; tighter as you close in.
- Side-road call: `fetchMapboxSurgicalBypass` (`exclude=motorway` from exit point to rejoin point).
- Old UI: traffic bypass compare + About **Auto detour** (today Auto detour = *left the route, find a way back* — different problem).

### Build notes (when Bill opens this)

1. **Warn first** — banner / voice: “Backup ~6 mi — wreck / blockage.” Must be earlier than the last exit that still works.
2. **Plus option:** “Offer interstate bypass” — one side-road hop, driver taps to take it.
3. **Auto-take** only after the hop is trustworthy (right exit, not a farm loop, clean on-ramp past the cause).
4. Owner is **Core** (or Core-accepted alternate), not a web geometry swap that Core then “corrects.”
5. Skip when there is no usable frontage / next exit (rural interstate with nothing beside the fence).
6. High-confidence incidents / closures / stopped traffic only — not every delay pip.

Cue phrases: *“open Brain P3”*, *“interstate jam bypass”*, *“freeway detour”*, *“shelf the traffic bypass.”*

---

## Dark Sky–inspired route nowcast (shelved Sep 10, 2026)

**Bill’s call:** We may never go this direction. StormPath **already surpasses** what Dark Sky did (radar, corridor, NWS, advisory, graphs). What’s missing is **following**, not another weather product. Native-feel Drive (Priority 1) is the survival problem.

**Status:** Shelved. Do not pull forward, do not implement, do not treat as next Brain item. Keep the notes below as archive only.

**Context (Aug 2026):** Dark Sky was loved for hyperlocal clarity (“rain in 12 minutes *here*”), minute-level curves, glanceable UI, and context that changed emphasis (rain vs wind vs temp). Apple Weather has much of the data but buries the answer. StormPath’s lane is **not** a weather app clone — it’s **Dark Sky clarity for the corridor you’re driving**.

### Not proposing

- Rebuild Dark Sky’s app or copy its visuals
- Swap core weather stack to Pirate Weather / Dark Sky API (Tomorrow.io, WeatherKit, NWS, radar stay primary)
- Big pivot away from navigation
- Paid speed-limit or weather vendors for this
- Shipping Brain as part of the app

### Possible StormPath angles (when we choose to build)

| Dark Sky habit | StormPath equivalent |
|----------------|----------------------|
| “Rain in 12 min here” | “Rain on **your route** in ~X min / at mile Y” |
| Next-hour precip curve | Along-route strip on **progress rail** (distance ahead, not clock at home) |
| One glance | Drive advisory banner + compact strip: what matters **on the road ahead** |
| Hyperlocal | Tie to **GPS along locked route**, not destination city only |
| Plain language | e.g. “Light rain ahead for 6 mi” — not a wall of metrics |

### Directions to decide before any build

1. **Nowcast-first advisory (Basic?)** — Lead with next weather event on route; hourly/7-day stay Plus if desired.
2. **Minute-style strip on progress rail** — Precip/radar bands aligned to miles ahead.
3. **Context switching** — Dry now + rain in 20 min on route → banner/voice; NWS polygon on route beats generic “30%.”
4. **Reduce tap depth** — Answer in 1–2 seconds like Dark Sky; avoid Apple-Weather layering.
5. **Optional experiment only:** Pirate Weather as dev backup forecast — not required for the *feel*.

### Open questions

- Hero message: rain timing vs hazard miles vs both?
- Tier: nowcast Basic, long-range Plus (align with `docs/PAY_TIERS.md`)?
- Surface: Drive banner only, progress rail, map overlay, or one shared headline?
- Scope: polish existing advisory pipeline vs dedicated “Route nowcast” panel?

### References (public, not code)

- [Nightingale — Dark Sky eulogy / data viz](https://nightingaledvs.com/dark-sky-weather-data-viz/)
- [Pirate Weather](https://pirateweather.net/) — open Dark-Sky-shaped API (optional later)

---

## Background thinking (how humans do it)

Bill (Sep 12, 2026): Think about Brain items **while we work on other things**, and while he is at work or asleep. People don’t only think when they sit down to “do the feature.”

**During other StormPath work (every chat):** If a fix, TestFlight report, or Core/map change touches following, tiles, traffic, or a locked corridor, add a short dated note under the matching priority in `docs/BRAIN_THINKING.md` (one tight paragraph is enough). Still ship only what Bill asked for that turn.

**Credits:** Notes sitting in these files cost nothing. A nightly / looping agent **does** burn monthly Cursor credits every time it wakes. Do **not** start that job unless Bill asks. Thinking during a normal chat (a short note while fixing something else) uses that same chat’s credits — not a second meter.

**While he is away:** A nightly Cursor Automation on Forge can append thinking-only notes. Do not start that job until he says to set it up. A loop in an open chat only runs while Cursor is awake.

**Never from thinking notes:** commit, push, TestFlight, App Store, flip `TRAFFIC_BYPASS_ENABLED`, or build P2/P3.

Cue phrases: *“think in the Brain”*, *“Brain notes”*, *“set up nightly Brain think”*.

---

## Radar tile scale (parked ops — remind when customers grow)

**Bill (Sep 14, 2026):** Keep animated radar. Launch uses Netlify `rainviewer-tile` so phones share a cache instead of each hammering RainViewer. If radar rate limits / “lots of users” come back:

1. Deploy Cloudflare Worker `cloudflare/rainviewer-tiles` (`npm run deploy` in that folder)
2. Set GitHub / build secret `VITE_RAINVIEWER_TILE_PROXY_URL` to  
   `https://stormpath-rainviewer-tiles.<subdomain>.workers.dev/rainviewer-tile`
3. New TestFlight / store build so the IPA picks up the Worker URL

Full steps: `docs/CLOUDFLARE_TILES.md` (RainViewer section). Same pattern as Tomorrow.io tiles. Do not deploy until Bill asks — just remind him.

---

## Stormy — trip copilot (building the fence; not in the store UI yet)

**Bill (Oct 10, 2026):** A passenger named Stormy, wrapped around weather, hazards, and StormPath controls. She can explain and offer options. She does not change the route until he says yes, and she does not talk over a turn. Dinner, mail, and general chat stay outside.

**Attach:** Anthropic **Claude Haiku** (small model) behind one StormPath server key. Drivers do not get their own AI accounts. Plus is the natural place to cover the bill.

**Ears and mouth stay on the phone.** Apple speech recognition in; existing `stormpathSpeech` out (already refuses to interrupt a turn). Do not stream the mic. Each request is a small packet of facts the app already computed, plus a hard list of actions. If it is not in the packet, she says she doesn’t know.

**Local alternate:** Apple’s on-device Foundation Model if trip facts must stay on the phone and the API bill must be zero. Weaker copilot. Needs a small native bridge. iPhone 15 Pro, 15 Pro Max, or 16 and later only. Do not build either path until Bill asks.

**Tradeoff Bill asked (Oct 10, 2026):** On the phone, she still answers in a dead zone and the trip packet never leaves the device. Haiku is sharper at “avoid that” and at saying the real options in one sentence, and she goes quiet when the radio is gone. A short Haiku question is well under a cent against Plus at $4.99. Ears and mouth stay on the phone either way.

**Bill (Oct 10, 2026) — price, no meter:** Keep her as sharp and person-like as possible. A road-trip buddy is welcome inside the trip (weather, hazards, the route, this drive). Open “ask anything” stays out. No daily cap and no slow free fallback. **Plus $5/month. Plus with Stormy $10/month.** Haiku 5.5 is ~$0.10 / $0.50 per million tokens under 100k. Short spoken replies plus a short memory keep a heavy month in the $1–4 range. After Apple’s cut the extra $5 still covers that. The only guard is technical: answers stay speakable, and old chat is not resent in full. A huge request gets refused so a bug cannot run the bill. Comps that day: Google/Waze Gemini free; WeatherNavigator’s Skye (Claude, same job) listed free; Drive Weather Pro $5.99/mo or $19.99/yr; CARROT Ultra $9.99/mo or $39.99/yr.

**Bill (Oct 11, 2026) — included in Plus:** No extra charge for now. Plus stays $4.99 a month. Small increases later, when she has earned them. Her cost is cents on top of the Mapbox bill. The button stays available in this TestFlight so the week of driving can try her and the navigation changes together.

**Bill (Oct 11, 2026) — optional:** Info has a Stormy switch. It starts on. Off hides her button and puts the compass, Info, miles, route, and My location back where they were before she was added.

**Marketing (save for later):**

> Google’s voice is free because it is part of Google. Clara Sky is free because the driver brings their own Claude key and pays Anthropic. Yours is the one where the whole trip, including her, is a single StormPath subscription.

**Build started (Oct 10, 2026):** Fence and Netlify function only (`web/src/stormy/`, `web/netlify/functions/stormy.ts`). Not on a button. Not deployed. Key `ANTHROPIC_API_KEY` stays on the server. She does not change a route; `offer_alternate` only asks.

**CarPlay goal:** Navigation entitlement `com.apple.developer.carplay-maps`. Bill requests it. See `docs/CARPLAY.md`. Do not turn the key on in the store build until Apple’s email.

**Voice options (Oct 10, 2026):** Stormy on/off, separate from turn prompts. Language uses the About choice already there (phone language or English). Her voice is one of the Apple voices already on the phone, a short list. Volume is the phone’s volume. “Quiet” hushes her for the trip. No speed slider and no personality pack. Today `StormpathSpeech` is locked to one en-US voice.

**How you call her (Oct 11, 2026):** One Stormy button on the map at every stage — home, planning, and drive. Tap, talk, she answers. She stays quiet while a turn is being spoken. No “Hey Stormy” wake word in this setup. That would leave the microphone open for the whole trip. The button is on the bottom chrome next to the i. The function accepts a trip question only when the app sends the same `STORMY_CLIENT_TOKEN` that TestFlight bakes in as `VITE_STORMY_CLIENT_TOKEN`.

**She works the app (Oct 11, 2026):** A person in the passenger seat for this trip. She uses the best English voice already on the phone. Settings, and Stormy if he asks, point him to the free Ava or Zoe download. She can talk through the destination, the time left, the weather, and the traffic. On an active route, coffee, food, or gas becomes a stop on that route. A new place puts the closest matches on the map and in a list, framed tight the way a route is framed, and she does not read them off. One place per tap. Set the destination and say go, then tap her again to add a stop. The Info page lists the commands. She starts the drive only after he picks and says go. When she says an address, she leaves off the home city, the home state, and the ZIP. She can ask one short question, then she acts. Nearest means the closest business to the driver. Mail and jokes stay outside. Moving the route around a backup or a wreck is later.

---

## Company / entities (Bill, Oct 2026)

- **PeckTech LLC** — legally registered LLC, has D-U-N-S and EIN. Apple Developer Program account is **Organization** type, so the App Store seller name is PeckTech LLC, not Bill's personal name.
- Products under PeckTech LLC: **StormPath** (live on the App Store), **SiteBible** (sitebible.com, in development but usable).
- Bill also owns **stormpath.us**.
- Contact emails: `pecktech1@yahoo.com` = PeckTech business/legal, `sitebible@yahoo.com` = SiteBible, `stormpath@yahoo.com` = StormPath product support.
- Store-facing identity work (Oct 2026): legal pages (`web/public/privacy.html`, `terms.html`, `support.html`) now name PeckTech LLC; About sheet shows "A PeckTech LLC product". Legal contact = pecktech1@yahoo.com; product support stays stormpath@yahoo.com.
- Bundle ID stays `com.aaronpeck.stormpath` — it is immutable without creating a new App Store app, and it is not shown on the public store page. Do not change it casually.
- GitHub account `aaronpeck77` is private repo hosting only — not store-facing.
- **Check next time:** confirm the live App Store page Seller field reads PeckTech LLC (org account should already do this). Bill set the App Store Connect Copyright to PeckTech LLC himself (Oct 2026). Also confirm `stormpath2.netlify.app/privacy.html` / `terms.html` / `support.html` show PeckTech LLC — `public/` changes can be skipped by `netlify-ignore.sh`; if they did not deploy, publish `web/public` manually.

---

## "Your Route" — breadcrumbs as a route option (idea, Oct 2026)

Bill's proposal: when a requested route comes close to a corridor the driver uses a lot (commute, regular trips), offer a third route option — "Your Route." Maybe the only time a third option ever appears. And when enough breadcrumbs accumulate on a corridor, the app suggests "You drive this route a lot — save it as a Favorite?" then offers it or lets him pick it.

**Bill's refinement (same day): skip geometry matching entirely — predict the destination from habits.** "We are recording habits and using them to predict behavior." Pattern: every morning ~6:30–6:45 near home he plans a route to one of several destinations (usually north to the office, via a personal mix of back-country/interstate/county roads no router will choose). If the app knows "at this time, at this location, you usually plan a trip to this place," it can offer it proactively — no "is this route close enough to the saved geometry" problem at all. This predicts **where he's going**; the earlier corridor-matching idea still covers **which path** once he accepts.

Feasibility notes (thinking only, no code): the corridor-overlap machinery built for Route B admission can be reused to detect "close." Generating the option does NOT need Mapbox to cooperate — refetch Directions with via points snapped along the learned trace (vias used only to generate, stripped from the result so they are not stops), giving fresh geometry/steps/ETA that still respects closures. The open parked question — whether `trailRoutePersonalization` actually influences which alternates Mapbox returns — is sidestepped entirely by this approach.

**What exists vs what's needed:** `frequentRoutes/` already clusters *presence* (activity samples — where the device has been, ~90 s cadence, clustered). The prediction key needs *intent*: a small on-device log of planning events `{t, originCell, destCell/placeId, destLabel}` written on each successful route plan (~90-day window). Then the pattern is a lookup: (origin cell, day-of-week, hour bucket) → ranked candidate destinations. Day-of-week matters (weekday-AM office vs Saturday-AM hardware store at the same spot); direction is handled by the time key (AM-to-work vs PM-from-work). Confidence gate: only suggest after N repeats in the same cell (commute qualifies in ~2–3 weeks). UX: suggestion chips on the planning/home screen only — never mid-drive — dismissable, once-per-pattern-per-day cap, "don't suggest this" escape, labeled as a suggestion not a command. All on-device, fits the privacy story. See `docs/BRAIN_THINKING.md` for the dated analysis.

## How agents should treat Brain

- Read this file when Bill mentions Brain, post-launch ideas, or Dark Sky direction
- Read and append `docs/BRAIN_THINKING.md` when current work sheds light on a parked priority
- Add new sections below as ideas appear; connect them when related
- **Never** treat Brain content as something to auto-ship into the IPA / App Store
- **Branch map (Oct 24, 2026):** `master` is the live track — native Drive P1 graduated and is merged. `native/drive` remains on the remote for history. New work goes on short-lived feature branches → PR → `master`. TestFlight fires on every push to `master`; App Store workflow only when Bill explicitly asks.
- **Priority 2** is offline trip download — revisit later, do not build until Bill asks. **Priority 3** is interstate / freeway jam bypass — **keep**, revisit later, do not build until Bill asks. Dark Sky is archive-only — do not pull it forward.
- Implement other Brain ideas only when Bill explicitly asks

## Competitive position — driving-weather niche (researched Nov 29, 2026)

Category-by-category comparison vs the only three real niche players
(Weather on the Way — leader, 20K ratings; Drive Weather; Highway Weather).
Full reasoning in session; the durable facts:

- **All three are planning companions, not navigators.** WotW says it in their
  own marketing: "we are not a navigation app — keep your navigation app."
  StormPath is the only product that IS both navigator and route-weather brain.
  That is the moat. Navigation is brutally hard — that's why they all punt it.
- **StormPath wins:** navigation integration, live traffic fusion, DOT hazard
  awareness (42-state pipeline), offline corridors, voice copilot, no
  two-app juggling.
- **StormPath loses (today):** price ($49.99/yr vs WotW $20/yr — defensible
  only because we're also the navigation app), trip-planning depth (their
  7-day departure slider, unlimited stops/overnights, GPX import, 70+ countries),
  live DOT traffic cameras (WotW has them, we don't — real gap, drivers love
  cameras), ratings/trust (zero vs 20K), Android.
- **Forecast accuracy is not a category.** Every app's reviews scream about
  wrong forecasts — weather is hard, users blame the app. Noise, not signal.
- **Their reviews hand us the pitch.** Real WotW complaints: "crashed 3 times
  re-entering my destination driving in the rain" · "zoom in and you lose the
  weather overlay, which is the entire point" · "when weather is quiet I just
  use Apple Maps." Positioning sentence: **the weather app you never have to
  leave when you start driving — because it's the one doing the driving.**
- Growth sequencing (agreed): organic + review prompt first, capped ~$140
  Apple Search Ads experiment only after ratings accumulate, agencies are
  fantasy math at this stage ($2-5k/mo retainers need ~60 incremental
  subscribers/month just to break even).
